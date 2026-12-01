data "aws_caller_identity" "me" {}

locals {
  account = data.aws_caller_identity.me.account_id
  bucket  = "${var.name}-artifacts-${local.account}"
  # Built by name so the functions that start the flow do not depend on the flow resource
  # (the flow itself depends on the functions).
  flow_arn = "arn:aws:states:${var.region}:${local.account}:stateMachine:${var.name}"
  secrets  = "arn:aws:ssm:${var.region}:${local.account}:parameter/workflow-auto/*"
  use_vm   = var.fix_runner == "vm"
  api_base = aws_apigatewayv2_api.api.api_endpoint
  dist     = "${path.module}/../../dist"
  worker   = "${path.module}/../../worker"
}

# ---- Storage ----
resource "aws_dynamodb_table" "cases" {
  name         = "${var.name}-cases"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"
  attribute {
    name = "pk"
    type = "S"
  }
  point_in_time_recovery { enabled = true }
}

resource "aws_s3_bucket" "artifacts" {
  bucket = local.bucket
}

resource "aws_s3_bucket_public_access_block" "artifacts" {
  bucket                  = aws_s3_bucket.artifacts.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_object" "worker" {
  for_each = local.use_vm ? toset(["worker.sh", "bootstrap.sh"]) : toset([])
  bucket   = aws_s3_bucket.artifacts.id
  key      = "worker/${each.key}"
  source   = "${local.worker}/${each.key}"
  etag     = filemd5("${local.worker}/${each.key}")
}

resource "aws_cloudwatch_log_group" "logs" {
  name              = "/${var.name}/functions"
  retention_in_days = 14
}

# ---- Knowledge sync from the product repository (GitHub OIDC, no stored secret) ----
resource "aws_iam_openid_connect_provider" "github" {
  count          = var.create_github_oidc_provider ? 1 : 0
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

locals {
  github_oidc_arn = var.create_github_oidc_provider ? aws_iam_openid_connect_provider.github[0].arn : "arn:aws:iam::${local.account}:oidc-provider/token.actions.githubusercontent.com"
}

resource "aws_iam_role" "knowledge_sync" {
  name                 = "${var.name}-knowledge-sync"
  max_session_duration = 3600
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = local.github_oidc_arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = { StringEquals = {
        "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        # Only the main branch of the product repository may refresh the bundle.
        "token.actions.githubusercontent.com:sub" = "repo:${var.product_repo}:ref:refs/heads/main"
      } }
    }]
  })
}

resource "aws_iam_role_policy" "knowledge_sync" {
  role = aws_iam_role.knowledge_sync.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "s3:PutObject", Resource = "${aws_s3_bucket.artifacts.arn}/knowledge/knowledge.json" }]
  })
}
