variable "lambda_source_dir" {
  description = "Ruta a srv/src/tasks/monitor (contiene __init__.py, alerts.py y handler.py)."
  type        = string
}

variable "alerts_topic_arn" {
  description = "Topic SNS de alertas (output alerts_topic_arn de ecs-cluster). La Lambda de ingesta se suscribe."
  type        = string
}

variable "pipeline_state_machine_arn" {
  description = "ARN de la máquina de estados del pipeline semanal; el admin lee sus corridas."
  type        = string
}

variable "downstream_bucket_arn" {
  description = "ARN del bucket downstream; el admin lee los conteos de la hoja de llamadas."
  type        = string
}

variable "ecs_log_group_name" {
  description = "Log group de las tareas ECS, para armar los enlaces a CloudWatch."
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
  description = "Remitente del correo de respaldo."
  type        = string
  default     = "Vinclo Ops <leads@vinclorealestate.com>"
}

variable "escalation_email" {
  description = "Recibe un correo si una alerta crítica sigue abierta más de 1 hora."
  type        = string
}

variable "admin_url" {
  description = "URL del admin, para el enlace del correo de respaldo (puede ir vacío)."
  type        = string
  default     = ""
}

variable "log_retention_days" {
  description = "Retención de los logs de las Lambdas."
  type        = number
  default     = 30
}
