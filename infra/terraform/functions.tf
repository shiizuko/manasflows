data "archive_file" "code" {
  type        = "zip"
  source_dir  = local.dist
  output_path = "${path.module}/.build/code.zip"
}

locals {
  st_secrets = { Effect = "Allow", Action = "ssm:GetParameter", Resource = local.secrets }
  st_read    = { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:Scan"], Resource = aws_dynamodb_table.cases.arn }
  st_write   = { Effect = "Allow", Action = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Query", "dynamodb:Scan"], Resource = aws_dynamodb_table.cases.arn }
  # A task token is not tied to a resource ARN, so this cannot be narrowed.
  st_resume = { Effect = "Allow", Action = "states:SendTaskSuccess", Resource = "*" }
  st_start  = { Effect = "Allow", Action = "states:StartExecution", Resource = local.flow_arn }
  st_model  = { Effect = "Allow", Action = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"], Resource = "*" }
  # A JWT for the role itself, which Anthropic exchanges for an API token. It has no resource ARN.
  st_identity = { Effect = "Allow", Action = "sts:GetWebIdentityToken", Resource = "*" }
  st_vm = [for s in [
    { Effect = "Allow", Action = ["sqs:SendMessage", "sqs:GetQueueAttributes"], Resource = one(aws_sqs_queue.fix[*].arn) },
    { Effect = "Allow", Action = ["ec2:StartInstances"], Resource = one(aws_instance.fix[*].arn) },
  ] : s if local.use_vm]
  vm_env = {
    FIX_RUNNER      = var.fix_runner
    FIX_QUEUE_URL   = local.use_vm ? aws_sqs_queue.fix[0].url : ""
    FIX_INSTANCE_ID = local.use_vm ? aws_instance.fix[0].id : ""
  }

  all_functions = {
    authorizer = { env = { GOOGLE_CLIENT_ID = var.google_client_id, ALLOWED_DOMAIN = var.allowed_domain }, statements = [] }
    panel      = { env = { GOOGLE_CLIENT_ID = var.google_client_id, ALLOWED_DOMAIN = var.allowed_domain }, statements = [] }
    cases      = { statements = [local.st_read] }
    decide     = { statements = [local.st_write, local.st_resume] }
    slack      = { env = { STATE_MACHINE_ARN = local.flow_arn }, statements = [local.st_secrets, local.st_write, local.st_start, local.st_resume] }
    concierge  = { env = { STATE_MACHINE_ARN = local.flow_arn }, statements = [local.st_secrets, local.st_write, local.st_start, local.st_resume] }
    fix-result = { statements = [local.st_secrets, local.st_write, local.st_resume] }
    wait-human = { statements = [local.st_write] }
    notify     = { env = { CONCIERGE_REPLY_URL = var.concierge_reply_url }, statements = [local.st_secrets, local.st_write] }
    triage = {
      timeout = 120
      memory  = 512
      env = {
        MODEL_FAST     = var.model_fast
        MODEL_MID      = var.model_mid
        MODEL_STRONG   = var.model_strong
        MODEL_REGION   = var.region
        MODEL_PROVIDER = var.model_provider
        # Read by the Anthropic SDK; the function keeps the token file fresh (src/lib/identity.ts).
        ANTHROPIC_FEDERATION_RULE_ID  = var.anthropic_federation_rule_id
        ANTHROPIC_ORGANIZATION_ID     = var.anthropic_organization_id
        ANTHROPIC_SERVICE_ACCOUNT_ID  = var.anthropic_service_account_id
        ANTHROPIC_WORKSPACE_ID        = var.anthropic_workspace_id
        ANTHROPIC_IDENTITY_TOKEN_FILE = "/tmp/anthropic-identity-token"
        FIX_ENABLED                   = tostring(var.fix_enabled)
        KNOWLEDGE_BUCKET              = local.bucket
        CONCIERGE_REPLY_URL           = var.concierge_reply_url
        POSTHOG_HOST                  = var.posthog_host
        POSTHOG_PROJECT_ID            = var.posthog_project_id
      }
      statements = [local.st_secrets, local.st_write, local.st_model, local.st_identity, { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.artifacts.arn}/knowledge/*" }]
    }
    dispatch-fix = {
      env        = merge(local.vm_env, { FIX_REPO = var.product_repo, FIX_CALLBACK_URL = "${local.api_base}/fix/result" })
      statements = concat([local.st_secrets, local.st_write], local.st_vm)
    }
    wake-worker = { env = local.vm_env, statements = local.st_vm }
  }
  functions = { for k, v in local.all_functions : k => v if k != "wake-worker" || local.use_vm }
}

resource "aws_iam_role" "fn" {
  for_each = local.functions
  name     = "${var.name}-fn-${each.key}"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy" "fn" {
  for_each = local.functions
  role     = aws_iam_role.fn[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [{ Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.logs.arn}:*" }],
      each.value.statements,
    )
  })
}

resource "aws_lambda_function" "fn" {
  for_each         = local.functions
  function_name    = "${var.name}-${each.key}"
  role             = aws_iam_role.fn[each.key].arn
  runtime          = "nodejs22.x"
  architectures    = ["arm64"]
  handler          = "${each.key}.handler"
  filename         = data.archive_file.code.output_path
  source_code_hash = data.archive_file.code.output_base64sha256
  timeout          = try(each.value.timeout, 30)
  memory_size      = try(each.value.memory, 256)
  logging_config {
    log_format = "Text"
    log_group  = aws_cloudwatch_log_group.logs.name
  }
  environment {
    variables = merge({ CASES_TABLE = aws_dynamodb_table.cases.name }, try(each.value.env, {}))
  }
}

# ---- HTTP API ----
resource "aws_apigatewayv2_api" "api" {
  name          = var.name
  protocol_type = "HTTP"
}

resource "aws_apigatewayv2_stage" "default" {
  api_id      = aws_apigatewayv2_api.api.id
  name        = "$default"
  auto_deploy = true
}

resource "aws_apigatewayv2_authorizer" "panel" {
  api_id                            = aws_apigatewayv2_api.api.id
  name                              = "panel"
  authorizer_type                   = "REQUEST"
  authorizer_uri                    = aws_lambda_function.fn["authorizer"].invoke_arn
  authorizer_payload_format_version = "2.0"
  enable_simple_responses           = true
  identity_sources                  = ["$request.header.Authorization"]
  authorizer_result_ttl_in_seconds  = 0
}

resource "aws_lambda_permission" "authorizer" {
  statement_id  = "api-authorizer"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn["authorizer"].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/authorizers/${aws_apigatewayv2_authorizer.panel.id}"
}

locals {
  routes = {
    "GET /"                     = { fn = "panel" }
    "GET /cases"                = { fn = "cases", auth = true }
    "POST /cases/{id}/decision" = { fn = "decide", auth = true }
    "POST /slack/events"        = { fn = "slack" }
    "POST /concierge/events"    = { fn = "concierge" }
    "POST /fix/result"          = { fn = "fix-result" }
  }
  route_fns = toset([for r in local.routes : r.fn])
}

resource "aws_apigatewayv2_integration" "fn" {
  for_each               = local.route_fns
  api_id                 = aws_apigatewayv2_api.api.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.fn[each.key].invoke_arn
  payload_format_version = "2.0"
}

resource "aws_apigatewayv2_route" "route" {
  for_each           = local.routes
  api_id             = aws_apigatewayv2_api.api.id
  route_key          = each.key
  target             = "integrations/${aws_apigatewayv2_integration.fn[each.value.fn].id}"
  authorization_type = try(each.value.auth, false) ? "CUSTOM" : "NONE"
  authorizer_id      = try(each.value.auth, false) ? aws_apigatewayv2_authorizer.panel.id : null
}

resource "aws_lambda_permission" "api" {
  for_each      = local.route_fns
  statement_id  = "api"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.fn[each.key].function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.api.execution_arn}/*/*"
}
