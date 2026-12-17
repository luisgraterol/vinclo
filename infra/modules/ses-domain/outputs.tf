output "identity_arn" {
  description = "ARN de la identidad SES del dominio."
  value       = aws_sesv2_email_identity.domain.arn
}

output "recipient_identity_arns" {
  description = "ARNs de las identidades de destinatarios extra (sandbox)."
  value       = [for r in aws_sesv2_email_identity.recipient : r.arn]
}

output "dns_records" {
  description = "Registros DNS a crear a mano (no hay recursos de Route 53)."
  value = concat(
    [
      for t in aws_sesv2_email_identity.domain.dkim_signing_attributes[0].tokens : {
        type  = "CNAME"
        name  = "${t}._domainkey.${var.domain}"
        value = "${t}.dkim.amazonses.com"
      }
    ],
    [
      {
        type  = "MX"
        name  = local.mail_from_domain
        value = "10 feedback-smtp.${data.aws_region.current.region}.amazonses.com"
      },
      {
        type  = "TXT"
        name  = local.mail_from_domain
        value = "v=spf1 include:amazonses.com ~all"
      },
    ],
  )
}

data "aws_region" "current" {}
