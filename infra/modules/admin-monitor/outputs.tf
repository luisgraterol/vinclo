output "table_name" {
  description = "Tabla DynamoDB de alertas."
  value       = aws_dynamodb_table.alerts.name
}

output "table_arn" {
  description = "ARN de la tabla de alertas."
  value       = aws_dynamodb_table.alerts.arn
}

output "web_read_policy_json" {
  description = "Política IAM para que el sitio (Vercel) lea alertas y corridas del pipeline."
  value       = data.aws_iam_policy_document.web_read.json
}

output "ingest_lambda_arn" {
  description = "ARN de la Lambda de ingesta; el intake de Earnings Gap la invoca para registrar leads."
  value       = aws_lambda_function.ingest.arn
}
