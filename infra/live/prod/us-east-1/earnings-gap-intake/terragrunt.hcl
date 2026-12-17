include "root" {
  path = find_in_parent_folders("root.hcl")
}

terraform {
  source = "${get_repo_root()}/infra/modules//earnings-gap-intake"
}

locals {
  account = read_terragrunt_config(find_in_parent_folders("account.hcl")).locals
}

dependency "ses_domain" {
  config_path = "../ses-domain"

  mock_outputs = {
    identity_arn            = "arn:aws:ses:us-east-1:000000000000:identity/vinclorealestate.com"
    recipient_identity_arns = []
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

dependency "ecs_cluster" {
  config_path = "../ecs-cluster"

  mock_outputs = {
    alerts_topic_arn = "arn:aws:sns:us-east-1:000000000000:vinclo-cluster-alerts"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

inputs = {
  lambda_source_dir           = "${get_repo_root()}/srv/src/tasks/earnings_gap"
  ses_identity_arn            = dependency.ses_domain.outputs.identity_arn
  ses_recipient_identity_arns = dependency.ses_domain.outputs.recipient_identity_arns
  alerts_topic_arn            = dependency.ecs_cluster.outputs.alerts_topic_arn
  notify_to                   = local.account.earnings_gap_notify_to

  # Rafael (same value as hubspot_default_owner_id in crm-sync)
  hubspot_owner_id = "166705723"
  # TODO: HubSpot portal id (for the contact link in the emails) and lead status value.
  hubspot_portal_id           = ""
  hubspot_engaged_lead_status = ""
}
