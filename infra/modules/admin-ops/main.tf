# --- Tabla de operaciones del admin (propiedades, onboarding, y las fases siguientes) ---
# Una sola tabla: pk = tipo ("PROPERTY"), sk = id. Son decenas de propiedades, así que un Query por
# partición basta y no hace falta índice. Son datos reales de clientes: sin TTL y con respaldo.

resource "aws_dynamodb_table" "ops" {
  name         = "vinclo-ops"
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "pk"
  range_key    = "sk"

  attribute {
    name = "pk"
    type = "S"
  }

  attribute {
    name = "sk"
    type = "S"
  }

  point_in_time_recovery {
    enabled = true
  }

  deletion_protection_enabled = true
}

# Permisos que Vercel asume por OIDC (se unen al rol de vercel-oidc). Sin Delete: nada se borra desde el admin.
data "aws_iam_policy_document" "web_rw" {
  statement {
    sid       = "ReadWriteOps"
    actions   = ["dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem"]
    resources = [aws_dynamodb_table.ops.arn]
  }

  statement {
    sid       = "ReadWriteReceipts"
    actions   = ["s3:PutObject", "s3:GetObject"]
    resources = ["${module.receipts.bucket_arn}/receipts/*"]
  }
}

# --- Fotos de recibos de gastos ---
# Bucket privado (cifrado, versionado, sin acceso público). El sitio solo sube y lee bajo receipts/: no puede borrar ni listar.
module "receipts" {
  source = "../s3-bucket"
  name   = "vinclo-ops-receipts"
}
