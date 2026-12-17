output "user_pool_id" {
  description = "ID del user pool (variable COGNITO_USER_POOL_ID en Vercel)."
  value       = aws_cognito_user_pool.this.id
}

output "client_id" {
  description = "ID del cliente web (variable COGNITO_CLIENT_ID en Vercel)."
  value       = aws_cognito_user_pool_client.web.id
}

output "login_domain" {
  description = "Dominio de la pantalla de login (variable COGNITO_DOMAIN en Vercel)."
  value       = "${aws_cognito_user_pool_domain.this.domain}.auth.${data.aws_region.current.region}.amazoncognito.com"
}
