variable "image" {
  description = "Imagen completa (repository_url:prod)."
  type        = string
}

variable "ecr_repository_arn" {
  description = "ARN del repositorio ECR (permisos de push para CI)."
  type        = string
}

variable "upstream_bucket" {
  description = "Nombre del bucket upstream."
  type        = string
}

variable "downstream_bucket" {
  description = "Nombre del bucket downstream."
  type        = string
}

variable "cluster_arn" {
  description = "ARN del cluster ECS."
  type        = string
}

variable "cluster_name" {
  description = "Nombre del cluster ECS."
  type        = string
}

variable "log_group_name" {
  description = "Log group de CloudWatch para las tareas."
  type        = string
}

variable "subnet_ids" {
  description = "Subredes públicas donde corren las tareas."
  type        = list(string)
}

variable "security_group_id" {
  description = "Security group de las tareas."
  type        = string
}

variable "oidc_provider_arn" {
  description = "ARN del proveedor OIDC de GitHub."
  type        = string
}

variable "github_oidc_sub_prefix" {
  description = "Prefijo del claim sub de OIDC de GitHub, p. ej. repo:owner@id/repo@id."
  type        = string
}

variable "region" {
  description = "Región AWS."
  type        = string
}

variable "pipeline" {
  description = <<-EOT
    Pipeline: cada cuántos días corre, primera corrida (UTC) y etapas en orden. Los pasos de una etapa corren en
    paralelo; si uno falla, el pipeline se detiene. task: web-extractor | normalize | crm-sync | phone-enrich.
  EOT
  type = object({
    interval_days = number
    start_date    = string
    stages = list(object({
      name = string
      steps = map(object({
        task          = string
        command       = list(string)
        allow_failure = optional(bool, false)
      }))
    }))
  })

  validation {
    condition = alltrue(flatten([
      for stage in var.pipeline.stages : [
        for step in values(stage.steps) : contains(["web-extractor", "normalize", "crm-sync", "phone-enrich"], step.task)
      ]
    ]))
    error_message = "task debe ser 'web-extractor', 'normalize', 'crm-sync' o 'phone-enrich'."
  }
}

variable "alerts_topic_arn" {
  description = "Topic SNS de alertas (avisa si el pipeline no termina bien)."
  type        = string
}

variable "hubspot_default_owner_id" {
  description = "Owner de HubSpot asignado a los contactos que crea crm-sync."
  type        = string
}

variable "call_sheet_id" {
  description = "Google Sheet donde crm-sync publica el call sheet verificado (vacío: no publica)."
  type        = string
  default     = "1lfhvaaI2gG5wCp6iCthJhVVZwqFGKI7DVtjC21ZuZMk"
}

variable "google_wif_audience" {
  description = "Proveedor AWS del Workload Identity Pool de Google (proyecto vinclo-518022)."
  type        = string
  default     = "//iam.googleapis.com/projects/525801410347/locations/global/workloadIdentityPools/aws-vinclo/providers/aws-account"
}

variable "google_service_account" {
  description = "Cuenta de servicio de Google con acceso de editor al Sheet; la task role la suplanta."
  type        = string
  default     = "vinclo-sheet-sync@vinclo-518022.iam.gserviceaccount.com"
}
