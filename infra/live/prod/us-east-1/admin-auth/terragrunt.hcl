include "root" {
  path = find_in_parent_folders("root.hcl")
}

terraform {
  source = "${get_repo_root()}/infra/modules//admin-auth"
}

inputs = {
  # Production plus local development. Preview deployments are not registered.
  callback_urls = [
    "https://www.vinclorealestate.com/admin/callback",
    "http://localhost:3000/admin/callback",
  ]
  logout_urls = [
    "https://www.vinclorealestate.com/admin/login",
    "http://localhost:3000/admin/login",
  ]
}
