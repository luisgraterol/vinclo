# AWS valida el certificado del emisor con su CA de confianza, así que no se pasa thumbprint
# (igual que en github-oidc).
resource "aws_iam_openid_connect_provider" "vercel" {
  url            = "https://oidc.vercel.com/${var.vercel_team_slug}"
  client_id_list = ["https://vercel.com/${var.vercel_team_slug}"]
}

data "aws_iam_policy_document" "trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]

    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.vercel.arn]
    }

    condition {
      test     = "StringEquals"
      variable = "oidc.vercel.com/${var.vercel_team_slug}:aud"
      values   = ["https://vercel.com/${var.vercel_team_slug}"]
    }

    condition {
      test     = "StringEquals"
      variable = "oidc.vercel.com/${var.vercel_team_slug}:sub"
      values = [
        for env in var.environments :
        "owner:${var.vercel_team_slug}:project:${var.project_name}:environment:${env}"
      ]
    }
  }
}

resource "aws_iam_role" "this" {
  name               = var.role_name
  assume_role_policy = data.aws_iam_policy_document.trust.json
}

data "aws_iam_policy_document" "web" {
  source_policy_documents = concat([var.policy_json], var.extra_policy_jsons)
}

resource "aws_iam_role_policy" "this" {
  name   = "vercel-web"
  role   = aws_iam_role.this.id
  policy = data.aws_iam_policy_document.web.json
}
