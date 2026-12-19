locals {
  upstream_arn   = "arn:aws:s3:::${var.upstream_bucket}"
  downstream_arn = "arn:aws:s3:::${var.downstream_bucket}"
}

data "aws_iam_policy_document" "web_extractor" {
  statement {
    actions   = ["s3:PutObject"]
    resources = ["${local.upstream_arn}/raw/*"]
  }

  # Some jobs read another job's latest raw output (miami-dade-parcels reads dbpr-fl-lodging).
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${local.upstream_arn}/raw/*"]
  }

  statement {
    actions   = ["s3:ListBucket"]
    resources = [local.upstream_arn]
  }
}

data "aws_iam_policy_document" "normalize" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${local.upstream_arn}/raw/*"]
  }

  statement {
    actions   = ["s3:ListBucket"]
    resources = [local.upstream_arn, local.downstream_arn]
  }

  statement {
    actions   = ["s3:PutObject"]
    resources = ["${local.downstream_arn}/curated/*", "${local.downstream_arn}/exports/*"]
  }
}

data "aws_iam_policy_document" "crm_sync" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${local.downstream_arn}/exports/*"]
  }

  # Lee la hoja de llamadas para compararla con HubSpot (ListBucket: saber si existe).
  statement {
    actions   = ["s3:ListBucket"]
    resources = [local.downstream_arn]
  }

  # Conteos de lo publicado en el Google Sheet, para el admin Monitor.
  statement {
    actions = ["s3:PutObject"]
    resources = [
      "${local.downstream_arn}/exports/callsheet/published-stats.json",
      "${local.downstream_arn}/exports/callsheet/manual-columns.json",
    ]
  }
}

# Lee los exports de leads, consulta Tracerfy y escribe: el teléfono en el export de leads,
# la caché de teléfonos y la hoja de llamadas (call sheet) de Rafael.
data "aws_iam_policy_document" "phone_enrich" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${local.downstream_arn}/exports/*", "${local.downstream_arn}/enrichment/*"]
  }

  statement {
    actions   = ["s3:ListBucket"]
    resources = [local.downstream_arn]
  }

  statement {
    actions = ["s3:PutObject"]
    resources = [
      "${local.downstream_arn}/exports/leads/*",
      "${local.downstream_arn}/exports/callsheet/*",
      "${local.downstream_arn}/enrichment/*",
    ]
  }
}

# Service Key de HubSpot (Development > Keys > Service keys). Terraform crea el parámetro con un
# valor de relleno y nunca lo vuelve a tocar: la key real se carga a mano con
#   aws ssm put-parameter --name /vinclo/crm-sync/hubspot-token --type SecureString --overwrite --value ...
# Parameter Store estándar es gratis (Secrets Manager cobra por secreto).
# El parámetro se creó a mano antes del primer apply: el import lo adopta sin tocar su valor.
import {
  to = aws_ssm_parameter.hubspot_token
  id = "/vinclo/crm-sync/hubspot-token"
}

resource "aws_ssm_parameter" "hubspot_token" {
  name  = "/vinclo/crm-sync/hubspot-token"
  type  = "SecureString"
  value = "set-me"

  lifecycle {
    ignore_changes = [value]
  }
}

# Token de la API de Tracerfy (dashboard > API). Mismo esquema que el de HubSpot: Terraform crea
# el parámetro con un valor de relleno y la key real se carga a mano:
#   aws ssm put-parameter --name /vinclo/phone-enrich/tracerfy-token --type SecureString --overwrite --value ...
resource "aws_ssm_parameter" "tracerfy_token" {
  name  = "/vinclo/phone-enrich/tracerfy-token"
  type  = "SecureString"
  value = "set-me"

  lifecycle {
    ignore_changes = [value]
  }
}

module "web_extractor" {
  source = "../ecs-task"

  family           = "web-extractor"
  image            = var.image
  cpu              = 1024
  memory           = 2048
  command          = ["web-extractor", "--list"]
  log_group_name   = var.log_group_name
  region           = var.region
  task_policy_json = data.aws_iam_policy_document.web_extractor.json

  environment = {
    UPSTREAM_URI = "s3://${var.upstream_bucket}"
  }
}

module "normalize" {
  source = "../ecs-task"

  family           = "normalize"
  image            = var.image
  cpu              = 512
  memory           = 1024
  command          = ["normalize", "--list"]
  log_group_name   = var.log_group_name
  region           = var.region
  task_policy_json = data.aws_iam_policy_document.normalize.json

  environment = {
    UPSTREAM_URI   = "s3://${var.upstream_bucket}"
    DOWNSTREAM_URI = "s3://${var.downstream_bucket}"
  }
}

# Solo espera red (API de HubSpot): el tamaño mínimo de Fargate alcanza.
module "crm_sync" {
  source = "../ecs-task"

  family           = "crm-sync"
  image            = var.image
  cpu              = 256
  memory           = 512
  command          = ["crm-sync", "--list"]
  log_group_name   = var.log_group_name
  region           = var.region
  task_policy_json = data.aws_iam_policy_document.crm_sync.json

  environment = {
    DOWNSTREAM_URI           = "s3://${var.downstream_bucket}"
    HUBSPOT_DEFAULT_OWNER_ID = var.hubspot_default_owner_id
    # Publicación del call sheet en Google Sheets (federación desde AWS, sin llave).
    SHEET_ID               = var.call_sheet_id
    GOOGLE_AUDIENCE        = var.google_wif_audience
    GOOGLE_SERVICE_ACCOUNT = var.google_service_account
  }

  secrets = {
    HUBSPOT_TOKEN = aws_ssm_parameter.hubspot_token.arn
  }
}

# Solo espera red (API de Tracerfy) y procesa CSVs chicos.
module "phone_enrich" {
  source = "../ecs-task"

  family           = "phone-enrich"
  image            = var.image
  cpu              = 256
  memory           = 512
  command          = ["phone-enrich", "--help"]
  log_group_name   = var.log_group_name
  region           = var.region
  task_policy_json = data.aws_iam_policy_document.phone_enrich.json

  environment = {
    DOWNSTREAM_URI = "s3://${var.downstream_bucket}"
  }

  secrets = {
    TRACERFY_TOKEN = aws_ssm_parameter.tracerfy_token.arn
  }
}

locals {
  task_definition_arns = {
    "web-extractor" = module.web_extractor.task_definition_arn
    "normalize"     = module.normalize.task_definition_arn
    "crm-sync"      = module.crm_sync.task_definition_arn
    "phone-enrich"  = module.phone_enrich.task_definition_arn
  }

  task_role_arns = [
    module.web_extractor.task_role_arn,
    module.web_extractor.execution_role_arn,
    module.normalize.task_role_arn,
    module.normalize.execution_role_arn,
    module.crm_sync.task_role_arn,
    module.crm_sync.execution_role_arn,
    module.phone_enrich.task_role_arn,
    module.phone_enrich.execution_role_arn,
  ]
}

module "pipeline" {
  source = "../pipeline"

  name                 = "vinclo-weekly" # nombre histórico: cambiarlo recrea la máquina y pierde el historial
  interval_days        = var.pipeline.interval_days
  start_date           = var.pipeline.start_date
  stages               = var.pipeline.stages
  task_definition_arns = local.task_definition_arns
  pass_role_arns       = local.task_role_arns
  cluster_arn          = var.cluster_arn
  subnet_ids           = var.subnet_ids
  security_group_ids   = [var.security_group_id]
  alerts_topic_arn     = var.alerts_topic_arn
}

# El pipeline reemplazó a los schedules sueltos: el grupo y el rol del scheduler se mueven sin
# recrearse.
moved {
  from = module.schedules.aws_scheduler_schedule_group.srv
  to   = module.pipeline.aws_scheduler_schedule_group.this
}

moved {
  from = module.schedules.aws_iam_role.scheduler
  to   = module.pipeline.aws_iam_role.scheduler
}

moved {
  from = module.schedules.aws_iam_role_policy.scheduler
  to   = module.pipeline.aws_iam_role_policy.scheduler
}

# Parámetros para que CI lance tareas sueltas (aws ecs run-task) o el pipeline completo
resource "aws_ssm_parameter" "run_task" {
  name = "/vinclo/tasks/run-task"
  type = "String"
  value = jsonencode({
    cluster        = var.cluster_name
    subnets        = var.subnet_ids
    securityGroups = [var.security_group_id]
    pipeline       = module.pipeline.state_machine_arn
  })
}

# Rol de CI para construir/publicar la imagen y lanzar tareas (solo rama main)
data "aws_iam_policy_document" "gha_srv_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [var.oidc_provider_arn]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["${var.github_oidc_sub_prefix}:ref:refs/heads/main"]
    }
  }
}

data "aws_iam_policy_document" "gha_srv" {
  statement {
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }

  statement {
    actions = [
      "ecr:BatchCheckLayerAvailability",
      "ecr:CompleteLayerUpload",
      "ecr:InitiateLayerUpload",
      "ecr:PutImage",
      "ecr:UploadLayerPart",
      "ecr:BatchGetImage",
      "ecr:GetDownloadUrlForLayer",
    ]
    resources = [var.ecr_repository_arn]
  }

  statement {
    actions = ["ecs:RunTask"]
    resources = [
      "${module.web_extractor.task_definition_arn_without_revision}:*",
      "${module.normalize.task_definition_arn_without_revision}:*",
      "${module.crm_sync.task_definition_arn_without_revision}:*",
      "${module.phone_enrich.task_definition_arn_without_revision}:*",
    ]
  }

  statement {
    actions   = ["ecs:DescribeTasks"]
    resources = ["*"]
  }

  statement {
    actions   = ["states:StartExecution"]
    resources = [module.pipeline.state_machine_arn]
  }

  statement {
    actions   = ["iam:PassRole"]
    resources = local.task_role_arns
  }

  statement {
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.run_task.arn]
  }
}

resource "aws_iam_role" "gha_srv" {
  name               = "gha-vinclo-tasks"
  assume_role_policy = data.aws_iam_policy_document.gha_srv_trust.json
}

resource "aws_iam_role_policy" "gha_srv" {
  name   = "vinclo-tasks-ci"
  role   = aws_iam_role.gha_srv.id
  policy = data.aws_iam_policy_document.gha_srv.json
}
