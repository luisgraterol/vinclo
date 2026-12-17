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

  # Para agregar un job nuevo: una línea aquí. El módulo envuelve cron en cron(...).
  # Ordered by time so each job's inputs exist before it runs: raw sources first, then the
  # county enrichment that reads DBPR, then normalize. Sunbiz is heavy and only enriches names.
  schedules = {
    nashville-str-permits = { task = "web-extractor", cron = "0 6 ? * MON *", command = ["web-extractor", "--job", "nashville-str-permits"] }
    dbpr-fl-lodging       = { task = "web-extractor", cron = "0 6 ? * MON *", command = ["web-extractor", "--job", "dbpr-fl-lodging"] }
    sunbiz-fl             = { task = "web-extractor", cron = "0 5 ? * MON *", command = ["web-extractor", "--job", "sunbiz-fl"] }
    miami-dade-parcels    = { task = "web-extractor", cron = "0 7 ? * MON *", command = ["web-extractor", "--job", "miami-dade-parcels"] }
    leads                 = { task = "normalize", cron = "0 10 ? * MON *", command = ["normalize", "--dataset", "leads"] }
    # In --dry-run until the first loads are reviewed; drop the flag to start writing.
    crm-sync-leads = { task = "crm-sync", cron = "0 11 ? * MON *", command = ["crm-sync", "--dataset", "leads", "--dry-run"] }
  }
}
