include "root" {
  path = find_in_parent_folders("root.hcl")
}

terraform {
  source = "${get_repo_root()}/infra/modules//srv-tasks"
}

locals {
  account = read_terragrunt_config(find_in_parent_folders("account.hcl")).locals
}

dependency "github_oidc" {
  config_path = "../github-oidc"

  mock_outputs = {
    oidc_provider_arn = "arn:aws:iam::000000000000:oidc-provider/token.actions.githubusercontent.com"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

dependency "network" {
  config_path = "../network"

  mock_outputs = {
    vpc_id                  = "vpc-00000000"
    public_subnet_ids       = ["subnet-00000001", "subnet-00000002"]
    tasks_security_group_id = "sg-00000000"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

dependency "upstream_bucket" {
  config_path = "../upstream-bucket"

  mock_outputs = {
    bucket_name = "vinclo-upstream"
    bucket_arn  = "arn:aws:s3:::vinclo-upstream"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

dependency "downstream_bucket" {
  config_path = "../downstream-bucket"

  mock_outputs = {
    bucket_name = "vinclo-downstream"
    bucket_arn  = "arn:aws:s3:::vinclo-downstream"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

dependency "ecr" {
  config_path = "../ecr"

  mock_outputs = {
    repository_url  = "000000000000.dkr.ecr.us-east-1.amazonaws.com/vinclo-tasks"
    repository_arn  = "arn:aws:ecr:us-east-1:000000000000:repository/vinclo-tasks"
    repository_name = "vinclo-tasks"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

dependency "ecs_cluster" {
  config_path = "../ecs-cluster"

  mock_outputs = {
    cluster_arn      = "arn:aws:ecs:us-east-1:000000000000:cluster/vinclo-cluster"
    cluster_name     = "vinclo-cluster"
    log_group_name   = "/ecs/vinclo-cluster"
    alerts_topic_arn = "arn:aws:sns:us-east-1:000000000000:vinclo-cluster-alerts"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

inputs = {
  region                 = "us-east-1"
  github_oidc_sub_prefix = local.account.github_oidc_sub_prefix
  image                  = "${dependency.ecr.outputs.repository_url}:prod"
  ecr_repository_arn     = dependency.ecr.outputs.repository_arn
  upstream_bucket        = dependency.upstream_bucket.outputs.bucket_name
  downstream_bucket      = dependency.downstream_bucket.outputs.bucket_name
  cluster_arn            = dependency.ecs_cluster.outputs.cluster_arn
  cluster_name           = dependency.ecs_cluster.outputs.cluster_name
  log_group_name         = dependency.ecs_cluster.outputs.log_group_name
  subnet_ids             = dependency.network.outputs.public_subnet_ids
  security_group_id      = dependency.network.outputs.tasks_security_group_id
  oidc_provider_arn      = dependency.github_oidc.outputs.oidc_provider_arn

  # Rafael Graterol: dueño de los contactos que crea crm-sync.
  hubspot_default_owner_id = "166705723"

  alerts_topic_arn = dependency.ecs_cluster.outputs.alerts_topic_arn

  # Pipeline de leads (Step Functions). Etapas en orden; los pasos de una etapa corren en
  # paralelo y la siguiente etapa arranca solo si todos terminaron bien. Si algo falla, se
  # detiene todo y llega un correo. Para agregar un job: un paso en la etapa que corresponda.
  # Los nombres de etapas y pasos deben ser únicos en todo el pipeline.
  pipeline = {
    # Cada 3 días a las 11:00 UTC (7:00 en Venezuela todo el año), desde el lunes 21 de diciembre de
    # 2026. Si se cambia, actualizar también lib/admin/time.ts, que calcula "Next run" en el admin.
    interval_days = 3
    start_date    = "2026-12-21T11:00:00Z"
    stages = [
      {
        name = "Extract"
        steps = {
          # allow_failure: DBPR puso un desafío de Cloudflare a la descarga (403 desde 2026-11-28).
          # Mientras se resuelve, su falla no detiene el pipeline: parcelas y normalize usan la
          # última extracción buena. La tarea fallida igual avisa por correo.
          dbpr-fl-lodging       = { task = "web-extractor", command = ["web-extractor", "--job", "dbpr-fl-lodging"], allow_failure = true }
          nashville-str-permits = { task = "web-extractor", command = ["web-extractor", "--job", "nashville-str-permits"] }
        }
      },
      {
        name = "Enrich-Parcels"
        steps = {
          # Lee las direcciones de DBPR.
          miami-dade-parcels = { task = "web-extractor", command = ["web-extractor", "--job", "miami-dade-parcels"] }
          # Lee las parcelas de los permisos de Nashville. allow_failure: consulta una página web,
          # no una API, y solo agrega los baños; si falla, normalize usa la última extracción buena.
          nashville-assessor = { task = "web-extractor", command = ["web-extractor", "--job", "nashville-assessor"], allow_failure = true }
        }
      },
      {
        # Lee los nombres de DBPR y de las parcelas. allow_failure: solo agrega la persona detrás de
        # cada LLC y el archivo es trimestral; si falla, normalize usa la última extracción buena.
        name  = "Enrich-Officers"
        steps = { sunbiz-fl = { task = "web-extractor", command = ["web-extractor", "--job", "sunbiz-fl"], allow_failure = true } }
      },
      {
        name = "Normalize"
        steps = {
          normalize-leads      = { task = "normalize", command = ["normalize", "--dataset", "leads"] }
          normalize-lead-units = { task = "normalize", command = ["normalize", "--dataset", "lead_units"] }
        }
      },
      {
        # Verifica los teléfonos (DNC, sin repetidos), busca los que faltan en Tracerfy, deja el
        # resultado en el export de leads (que lee CRM-Sync) y arma la hoja de llamadas de Rafael.
        # Sin allow_failure a propósito: si falla, nada llega a HubSpot, para que HubSpot, la hoja
        # y AWS nunca queden con teléfonos distintos (ni con números sin verificar).
        name  = "Enrich-Phones"
        steps = { phone-enrich-leads = { task = "phone-enrich", command = ["phone-enrich", "--dataset", "leads"] } }
      },
      {
        name  = "CRM-Sync"
        steps = { crm-sync-leads = { task = "crm-sync", command = ["crm-sync", "--dataset", "leads"] } }
      },
    ]
  }
}
