output "user_pool_id" {
  description = "ID del user pool (variable COGNITO_USER_POOL_ID en Vercel)."
  value       = aws_cognito_user_pool.this.id
}

output "client_id" {
  description = "ID del cliente web (variable COGNITO_CLIENT_ID en Vercel)."
  value       = aws_cognito_user_pool_client.web.id
}
