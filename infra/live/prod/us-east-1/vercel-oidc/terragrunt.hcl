include "root" {
  path = find_in_parent_folders("root.hcl")
}

terraform {
  source = "${get_repo_root()}/infra/modules//vercel-oidc"
}

locals {
  account = read_terragrunt_config(find_in_parent_folders("account.hcl")).locals
}

dependency "earnings_gap_intake" {
  config_path = "../earnings-gap-intake"

  mock_outputs = {
    start_execution_policy_json = "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":\"states:StartExecution\",\"Resource\":\"arn:aws:states:us-east-1:000000000000:stateMachine:vinclo-earnings-gap-intake\"}]}"
  }
  mock_outputs_allowed_terraform_commands = ["init", "validate", "plan"]
}

inputs = {
  vercel_team_slug = local.account.vercel_team_slug
  project_name     = local.account.vercel_project_name
  policy_json      = dependency.earnings_gap_intake.outputs.start_execution_policy_json
  # Preview deployments can submit too, so a PR can be tested end to end before merging.
  environments = ["production", "preview"]
}
