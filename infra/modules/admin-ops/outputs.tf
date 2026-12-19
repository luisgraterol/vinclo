output "table_name" {
  description = "Tabla DynamoDB de operaciones del admin."
  value       = aws_dynamodb_table.ops.name
}

output "web_rw_policy_json" {
  description = "Política IAM para que el sitio (Vercel) lea y escriba la tabla de operaciones."
  value       = data.aws_iam_policy_document.web_rw.json
}

output "receipts_bucket" {
  description = "Bucket privado de las fotos de recibos."
  value       = module.receipts.bucket_name
}
