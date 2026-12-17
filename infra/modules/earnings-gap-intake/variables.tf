variable "lambda_source_dir" {
  description = "Ruta a srv/src/tasks/earnings_gap (contiene __init__.py, handler.py y hubspot.py)."
  type        = string
}

variable "ses_identity_arn" {
  description = "ARN de la identidad SES del dominio remitente."
  type        = string
}

variable "ses_recipient_identity_arns" {
  description = "ARNs de las identidades SES de los destinatarios (necesarias en sandbox)."
  type        = list(string)
  default     = []
}

variable "from_address" {
  description = "Remitente de los correos internos."
  type        = string
  default     = "Vinclo Leads <leads@vinclorealestate.com>"
}

variable "notify_to" {
  description = "Destinatarios de los avisos internos."
  type        = list(string)
}

variable "alerts_topic_arn" {
  description = "Topic SNS que recibe la alarma de ejecuciones fallidas (output alerts_topic_arn de ecs-cluster)."
  type        = string
}

variable "hubspot_token_parameter_name" {
  description = "Nombre del parámetro SSM (SecureString) con el token de HubSpot; lo crea el módulo srv-tasks."
  type        = string
  default     = "/vinclo/crm-sync/hubspot-token"
}

variable "hubspot_owner_id" {
  description = "ID del owner de HubSpot al que se asignan los contactos (puede ir vacío)."
  type        = string
  default     = ""
}

variable "hubspot_portal_id" {
  description = "ID del portal de HubSpot, para armar el enlace al contacto en el correo (puede ir vacío)."
  type        = string
  default     = ""
}

variable "hubspot_engaged_lead_status" {
  description = "Valor de hs_lead_status al recibir el listing (puede ir vacío)."
  type        = string
  default     = ""
}

variable "parameters_secrets_layer_arn" {
  description = "Capa AWS Parameters and Secrets Lambda Extension (arm64, us-east-1); sirve SSM y Secrets Manager."
  type        = string
  # Versión vigente: https://docs.aws.amazon.com/secretsmanager/latest/userguide/retrieving-secrets_lambda.html
  default = "arn:aws:lambda:us-east-1:177933569100:layer:AWS-Parameters-and-Secrets-Lambda-Extension-Arm64:23"
}

variable "log_retention_days" {
  description = "Retención de los log groups."
  type        = number
  default     = 30
}

variable "monitor_ingest_lambda_arn" {
  description = "ARN de la Lambda monitor-ingest (admin-monitor); registra cada lead como alerta en el admin."
  type        = string
}
