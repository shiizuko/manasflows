resource "aws_iam_role" "flow" {
  name = "${var.name}-flow"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "states.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role_policy" "flow" {
  role = aws_iam_role.flow.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "lambda:InvokeFunction"
      Resource = [for k in ["triage", "wait-human", "notify", "dispatch-fix"] : aws_lambda_function.fn[k].arn]
    }]
  })
}

locals {
  wait_for_token = "arn:aws:states:::lambda:invoke.waitForTaskToken"
  token_payload  = { "caseId.$" = "$.caseId", "taskToken.$" = "$$.Task.Token" }
  goto           = { for a, next in { nova_mensagem = "Settle", devolver = "Triage", reabrir = "Triage", perguntar = "Notify", enviar = "Notify", avisar = "Notify", autorizar_deploy = "WaitDecision" } : a => next }
}

resource "aws_sfn_state_machine" "flow" {
  name     = var.name
  role_arn = aws_iam_role.flow.arn
  type     = "STANDARD"
  definition = jsonencode({
    StartAt = "Settle"
    States = {
      # People often send one request over several messages: wait a little, then read them together.
      Settle = { Type = "Wait", Seconds = 45, Next = "Triage" }
      Triage = {
        Type     = "Task"
        Resource = aws_lambda_function.fn["triage"].arn
        Retry    = [{ ErrorEquals = ["States.TaskFailed"], IntervalSeconds = 5, MaxAttempts = 2, BackoffRate = 2 }]
        Next     = "CanFix"
      }
      CanFix = {
        Type = "Choice"
        Choices = [
          { Variable = "$.stale", BooleanEquals = true, Next = "Settle" },
          { Variable = "$.canFix", BooleanEquals = true, Next = "TryFix" },
        ]
        Default = "WaitDecision"
      }
      TryFix = {
        Type           = "Task"
        Resource       = local.wait_for_token
        Parameters     = { FunctionName = aws_lambda_function.fn["dispatch-fix"].function_name, Payload = local.token_payload }
        TimeoutSeconds = 5400
        ResultPath     = null
        Catch          = [{ ErrorEquals = ["States.ALL"], ResultPath = "$.fixError", Next = "WaitDecision" }]
        Next           = "WaitDecision"
      }
      WaitDecision = {
        Type           = "Task"
        Resource       = local.wait_for_token
        Parameters     = { FunctionName = aws_lambda_function.fn["wait-human"].function_name, Payload = local.token_payload }
        TimeoutSeconds = 2592000
        Next           = "Route"
      }
      Route = {
        Type    = "Choice"
        Choices = [for a in ["nova_mensagem", "devolver", "reabrir", "perguntar", "enviar", "avisar", "autorizar_deploy"] : { Variable = "$.action", StringEquals = a, Next = local.goto[a] }]
        Default = "Done"
      }
      Notify = {
        Type     = "Task"
        Resource = aws_lambda_function.fn["notify"].arn
        Catch    = [{ ErrorEquals = ["States.ALL"], ResultPath = "$.notifyError", Next = "WaitDecision" }]
        Next     = "AfterNotify"
      }
      AfterNotify = {
        Type    = "Choice"
        Choices = [{ Variable = "$.action", StringEquals = "perguntar", Next = "WaitDecision" }]
        Default = "Done"
      }
      Done = { Type = "Succeed" }
    }
  })
}
