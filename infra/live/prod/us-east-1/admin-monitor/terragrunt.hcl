include "root" {
  path = find_in_parent_folders("root.hcl")
}

terraform {
  source = "${get_repo_root()}/infra/modules//admin-monitor"
}

locals {
  account = read_terragrunt_config(find_in_parent_folders("account.hcl")).locals
}

dependency "ecs_cluster" {
  config_path = "../ecs-cluster"

  mock_outputs = {
    log_group_name   = "/ecs/vinclo-cluster"
    alerts_topic_arn = "arn:aws:sns:us-east-1:000000000000:vinclo-cluster-alerts"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

dependency "tasks" {
  config_path = "../tasks"

  mock_outputs = {
    pipeline_state_machine_arn = "arn:aws:states:us-east-1:000000000000:stateMachine:vinclo-weekly"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

dependency "downstream_bucket" {
  config_path = "../downstream-bucket"

  mock_outputs = {
    bucket_arn = "arn:aws:s3:::vinclo-downstream"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

dependency "ses_domain" {
  config_path = "../ses-domain"

  mock_outputs = {
    identity_arn            = "arn:aws:ses:us-east-1:000000000000:identity/vinclorealestate.com"
    recipient_identity_arns = []
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

inputs = {
  lambda_source_dir           = "${get_repo_root()}/srv/src/tasks/monitor"
  alerts_topic_arn            = dependency.ecs_cluster.outputs.alerts_topic_arn
  ecs_log_group_name          = dependency.ecs_cluster.outputs.log_group_name
  pipeline_state_machine_arn  = dependency.tasks.outputs.pipeline_state_machine_arn
  downstream_bucket_arn       = dependency.downstream_bucket.outputs.bucket_arn
  ses_identity_arn            = dependency.ses_domain.outputs.identity_arn
  ses_recipient_identity_arns = dependency.ses_domain.outputs.recipient_identity_arns

  # Backup email when a critical alert stays open for over 1 hour.
  escalation_email = local.account.alert_email
}
