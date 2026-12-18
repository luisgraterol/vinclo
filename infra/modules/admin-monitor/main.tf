data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

locals {
  name   = "vinclo-monitor"
  region = data.aws_region.current.region
}

# --- Tabla de alertas ---
# Una sola partición (pk = "ALERT", sk = "<ISO ts>#<id>"): son decenas de alertas al mes, así que
# un Query ordenado por fecha basta y no hace falta índice. El TTL borra a los 90 días.

resource "aws_dynamodb_table" "alerts" {
  name         = "vinclo-alerts"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"
  range_key    = "sk"

  attribute {
    name = "pk"
    type = "S"
  }

  attribute {
    name = "sk"
    type = "S"
  }

  ttl {
    attribute_name = "expires_at"
    enabled        = true
  }

  point_in_time_recovery {
    enabled = false # las alertas son efímeras; no vale el costo
  }
}

# --- Lambdas (ingesta y correo de respaldo comparten el mismo código) ---

data "archive_file" "lambda" {
  type        = "zip"
  output_path = "${path.module}/.build/monitor.zip"

  source {
    content  = file("${var.lambda_source_dir}/__init__.py")
    filename = "monitor/__init__.py"
  }

  source {
    content  = file("${var.lambda_source_dir}/alerts.py")
    filename = "monitor/alerts.py"
  }

  source {
    content  = file("${var.lambda_source_dir}/handler.py")
    filename = "monitor/handler.py"
  }
}

data "aws_iam_policy_document" "lambda_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
  }
}

resource "aws_cloudwatch_log_group" "ingest" {
  name              = "/aws/lambda/${local.name}-ingest"
  retention_in_days = var.log_retention_days
}

resource "aws_cloudwatch_log_group" "escalate" {
  name              = "/aws/lambda/${local.name}-escalate"
  retention_in_days = var.log_retention_days
}

data "aws_iam_policy_document" "lambda" {
  statement {
    actions = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = [
      "${aws_cloudwatch_log_group.ingest.arn}:*",
      "${aws_cloudwatch_log_group.escalate.arn}:*",
    ]
  }

  statement {
    actions   = ["dynamodb:PutItem", "dynamodb:Query", "dynamodb:UpdateItem"]
    resources = [aws_dynamodb_table.alerts.arn]
  }

  statement {
    actions = ["ses:SendEmail"]
    resources = concat(
      [var.ses_identity_arn],
      var.ses_recipient_identity_arns,
    )
  }
}

resource "aws_iam_role" "lambda" {
  name               = local.name
  assume_role_policy = data.aws_iam_policy_document.lambda_trust.json
}

resource "aws_iam_role_policy" "lambda" {
  name   = "monitor-lambda"
  role   = aws_iam_role.lambda.id
  policy = data.aws_iam_policy_document.lambda.json
}

resource "aws_lambda_function" "ingest" {
  function_name = "${local.name}-ingest"
  role          = aws_iam_role.lambda.arn
  runtime       = "python3.12"
  architectures = ["arm64"]
  handler       = "monitor.handler.ingest"
  timeout       = 30
  memory_size   = 128

  filename         = data.archive_file.lambda.output_path
  source_code_hash = data.archive_file.lambda.output_base64sha256

  environment {
    variables = {
      TABLE_NAME    = aws_dynamodb_table.alerts.name
      REGION        = local.region
      ECS_LOG_GROUP = var.ecs_log_group_name
    }
  }

  depends_on = [aws_cloudwatch_log_group.ingest, aws_iam_role_policy.lambda]
}

resource "aws_lambda_function" "escalate" {
  function_name = "${local.name}-escalate"
  role          = aws_iam_role.lambda.arn
  runtime       = "python3.12"
  architectures = ["arm64"]
  handler       = "monitor.handler.escalate"
  timeout       = 30
  memory_size   = 128

  filename         = data.archive_file.lambda.output_path
  source_code_hash = data.archive_file.lambda.output_base64sha256

  environment {
    variables = {
      TABLE_NAME       = aws_dynamodb_table.alerts.name
      FROM_ADDRESS     = var.from_address
      ESCALATION_EMAIL = var.escalation_email
      ADMIN_URL        = var.admin_url
    }
  }

  depends_on = [aws_cloudwatch_log_group.escalate, aws_iam_role_policy.lambda]
}

# --- SNS -> ingesta (el topic y el correo actual no cambian) ---

resource "aws_lambda_permission" "sns" {
  statement_id  = "AllowSnsAlerts"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.ingest.function_name
  principal     = "sns.amazonaws.com"
  source_arn    = var.alerts_topic_arn
}

resource "aws_sns_topic_subscription" "ingest" {
  topic_arn = var.alerts_topic_arn
  protocol  = "lambda"
  endpoint  = aws_lambda_function.ingest.arn

  depends_on = [aws_lambda_permission.sns]
}

# --- Correo de respaldo: cada 15 minutos ---

resource "aws_cloudwatch_event_rule" "escalate" {
  name                = "${local.name}-escalate"
  description         = "Revisa alertas críticas abiertas por más de 1 hora"
  schedule_expression = "rate(15 minutes)"
}

resource "aws_cloudwatch_event_target" "escalate" {
  rule = aws_cloudwatch_event_rule.escalate.name
  arn  = aws_lambda_function.escalate.arn
}

resource "aws_lambda_permission" "events" {
  statement_id  = "AllowEventBridgeEscalate"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.escalate.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.escalate.arn
}

# --- Permisos que Vercel asume por OIDC para leer el monitor (se une al rol de vercel-oidc) ---

data "aws_iam_policy_document" "web_read" {
  statement {
    sid       = "ReadAndAcknowledgeAlerts"
    actions   = ["dynamodb:Query", "dynamodb:UpdateItem"]
    resources = [aws_dynamodb_table.alerts.arn]
  }

  statement {
    sid       = "ReadPipelineRuns"
    actions   = ["states:DescribeExecution", "states:GetExecutionHistory"]
    resources = ["${replace(var.pipeline_state_machine_arn, ":stateMachine:", ":execution:")}:*"]
  }

  statement {
    sid       = "ListPipelineRuns"
    actions   = ["states:ListExecutions", "states:DescribeStateMachine"]
    resources = [var.pipeline_state_machine_arn]
  }

  # Solo los conteos de la hoja de llamadas, nunca la hoja (tiene nombres y teléfonos).
  statement {
    sid       = "ReadCallSheetStats"
    actions   = ["s3:GetObject"]
    resources = ["${var.downstream_bucket_arn}/exports/callsheet/published-stats.json"]
  }

  # Sin ListBucket, S3 responde 403 en vez de 404 cuando el archivo aún no existe.
  statement {
    sid       = "DetectMissingCallSheetStats"
    actions   = ["s3:ListBucket"]
    resources = [var.downstream_bucket_arn]
  }
}
