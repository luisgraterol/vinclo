output "role_arn" {
  description = "ARN del rol que asume Vercel (variable AWS_ROLE_ARN)."
  value       = aws_iam_role.this.arn
}

output "role_name" {
  description = "Nombre del rol."
  value       = aws_iam_role.this.name
}

output "provider_arn" {
  description = "ARN del proveedor OIDC de Vercel."
  value       = aws_iam_openid_connect_provider.vercel.arn
}
