include "root" {
  path = find_in_parent_folders("root.hcl")
}

terraform {
  source = "${get_repo_root()}/infra/modules//ses-domain"
}

inputs = {
  domain = "vinclorealestate.com"
  # Both notification recipients are on the verified domain, so no extra identities are needed.
  extra_recipient_emails = []
}
