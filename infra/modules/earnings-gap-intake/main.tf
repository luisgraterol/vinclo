data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

locals {
  name       = "vinclo-earnings-gap"
  region     = data.aws_region.current.region
  account_id = data.aws_caller_identity.current.account_id

  # Se referencia por nombre: el parámetro lo crea el módulo srv-tasks (crm-sync)
  token_parameter_arn = "arn:aws:ssm:${local.region}:${local.account_id}:parameter${var.hubspot_token_parameter_name}"

  hubspot_link_html = var.hubspot_portal_id == "" ? "" : " · <a href=\"https://app.hubspot.com/contacts/${var.hubspot_portal_id}/record/0-1/{{ref}}\">Abrir en HubSpot</a>"
  hubspot_link_text = var.hubspot_portal_id == "" ? "" : " - https://app.hubspot.com/contacts/${var.hubspot_portal_id}/record/0-1/{{ref}}"

  new_listing_template = "${local.name}-new-listing"
  failed_template      = "${local.name}-hubspot-failed"

  template_arns = [
    "arn:aws:ses:${local.region}:${local.account_id}:template/${local.new_listing_template}",
    "arn:aws:ses:${local.region}:${local.account_id}:template/${local.failed_template}",
  ]
}

# --- Lambda ---

data "archive_file" "lambda" {
  type        = "zip"
  output_path = "${path.module}/.build/earnings_gap.zip"

  source {
    content  = file("${var.lambda_source_dir}/__init__.py")
    filename = "earnings_gap/__init__.py"
  }

  source {
    content  = file("${var.lambda_source_dir}/handler.py")
    filename = "earnings_gap/handler.py"
  }

  source {
    content  = file("${var.lambda_source_dir}/hubspot.py")
    filename = "earnings_gap/hubspot.py"
  }
}

resource "aws_cloudwatch_log_group" "lambda" {
  name              = "/aws/lambda/${local.name}-hubspot"
  retention_in_days = var.log_retention_days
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

# El parámetro es SecureString con la clave aws/ssm: no hace falta kms:Decrypt
data "aws_iam_policy_document" "lambda" {
  statement {
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["${aws_cloudwatch_log_group.lambda.arn}:*"]
  }

  statement {
    actions   = ["ssm:GetParameter"]
    resources = [local.token_parameter_arn]
  }
}

resource "aws_iam_role" "lambda" {
  name               = "${local.name}-hubspot"
  assume_role_policy = data.aws_iam_policy_document.lambda_trust.json
}

resource "aws_iam_role_policy" "lambda" {
  name   = "hubspot-lambda"
  role   = aws_iam_role.lambda.id
  policy = data.aws_iam_policy_document.lambda.json
}

resource "aws_lambda_function" "hubspot" {
  function_name = "${local.name}-hubspot"
  role          = aws_iam_role.lambda.arn
  runtime       = "python3.12"
  architectures = ["arm64"]
  handler       = "earnings_gap.handler.handler"
  timeout       = 60
  memory_size   = 256

  filename         = data.archive_file.lambda.output_path
  source_code_hash = data.archive_file.lambda.output_base64sha256
  layers           = [var.parameters_secrets_layer_arn]

  environment {
    variables = {
      HUBSPOT_TOKEN_PARAMETER     = var.hubspot_token_parameter_name
      HUBSPOT_OWNER_ID            = var.hubspot_owner_id
      HUBSPOT_PORTAL_ID           = var.hubspot_portal_id
      HUBSPOT_ENGAGED_LEAD_STATUS = var.hubspot_engaged_lead_status
    }
  }

  depends_on = [aws_cloudwatch_log_group.lambda, aws_iam_role_policy.lambda]
}

# --- SES templates (internal emails, in Spanish) ---

resource "aws_ses_template" "new_listing" {
  name    = local.new_listing_template
  subject = "Nuevo listing para Earnings Gap · {{#if name}}{{name}}{{else}}{{phone}}{{/if}}"
  html = templatefile("${path.module}/templates/new-listing.html", {
    hubspot_link_html = local.hubspot_link_html
  })
  text = templatefile("${path.module}/templates/new-listing.txt", {
    hubspot_link_text = local.hubspot_link_text
  })
}

resource "aws_ses_template" "hubspot_failed" {
  name    = local.failed_template
  subject = "HubSpot falló · Earnings Gap {{requestId}}"
  html = templatefile("${path.module}/templates/hubspot-failed.html", {
    hubspot_link_html = local.hubspot_link_html
  })
  text = templatefile("${path.module}/templates/hubspot-failed.txt", {
    hubspot_link_text = local.hubspot_link_text
  })
}

# --- Step Functions ---

resource "aws_cloudwatch_log_group" "sfn" {
  # El prefijo vendedlogs evita que la política de recursos de CloudWatch Logs crezca sin límite
  name              = "/aws/vendedlogs/states/${local.name}-intake"
  retention_in_days = var.log_retention_days
}

data "aws_iam_policy_document" "sfn_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["states.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "sfn" {
  statement {
    actions = ["ses:SendEmail", "ses:SendTemplatedEmail"]
    resources = concat(
      [var.ses_identity_arn],
      var.ses_recipient_identity_arns,
      local.template_arns,
    )
  }

  statement {
    actions = ["lambda:InvokeFunction"]
    resources = [
      aws_lambda_function.hubspot.arn,
      "${aws_lambda_function.hubspot.arn}:*",
      var.monitor_ingest_lambda_arn,
      "${var.monitor_ingest_lambda_arn}:*",
    ]
  }

  # Entrega de logs de Step Functions (estas acciones no admiten recursos específicos)
  statement {
    actions = [
      "logs:CreateLogDelivery",
      "logs:GetLogDelivery",
      "logs:UpdateLogDelivery",
      "logs:DeleteLogDelivery",
      "logs:ListLogDeliveries",
      "logs:PutResourcePolicy",
      "logs:DescribeResourcePolicies",
      "logs:DescribeLogGroups",
    ]
    resources = ["*"]
  }
}

resource "aws_iam_role" "sfn" {
  name               = "${local.name}-intake-sfn"
  assume_role_policy = data.aws_iam_policy_document.sfn_trust.json
}

resource "aws_iam_role_policy" "sfn" {
  name   = "intake-sfn"
  role   = aws_iam_role.sfn.id
  policy = data.aws_iam_policy_document.sfn.json
}

resource "aws_sfn_state_machine" "intake" {
  name     = "${local.name}-intake"
  type     = "STANDARD"
  role_arn = aws_iam_role.sfn.arn

  definition = templatefile("${path.module}/earnings-gap-intake.asl.json.tftpl", {
    from_address         = var.from_address
    notify_to_json       = jsonencode(var.notify_to)
    new_listing_template = aws_ses_template.new_listing.name
    failed_template      = aws_ses_template.hubspot_failed.name
    lambda_arn           = aws_lambda_function.hubspot.arn
    monitor_lambda_arn   = var.monitor_ingest_lambda_arn
  })

  logging_configuration {
    log_destination        = "${aws_cloudwatch_log_group.sfn.arn}:*"
    include_execution_data = false # los datos llevan teléfono y nombre (PII)
    level                  = "ERROR"
  }

  depends_on = [aws_iam_role_policy.sfn]
}

resource "aws_cloudwatch_metric_alarm" "failed" {
  alarm_name          = "${local.name}-intake-failed"
  alarm_description   = "Ejecuciones fallidas del intake de Earnings Gap"
  namespace           = "AWS/States"
  metric_name         = "ExecutionsFailed"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions = {
    StateMachineArn = aws_sfn_state_machine.intake.arn
  }

  alarm_actions = [var.alerts_topic_arn]
}

data "aws_iam_policy_document" "start_execution" {
  statement {
    actions   = ["states:StartExecution"]
    resources = [aws_sfn_state_machine.intake.arn]
  }
}
