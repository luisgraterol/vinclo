variable "vercel_team_slug" {
  description = "Slug del team de Vercel (modo issuer \"Team\" habilitado en el proyecto)."
  type        = string
}

variable "project_name" {
  description = "Nombre del proyecto de Vercel que asume el rol."
  type        = string
}

variable "environments" {
  description = "Entornos de Vercel autorizados a asumir el rol."
  type        = list(string)
  default     = ["production"]
}

variable "role_name" {
  description = "Nombre del rol IAM."
  type        = string
  default     = "vinclo-vercel-web"
}

variable "policy_json" {
  description = "Política IAM inline del rol (p. ej. states:StartExecution)."
  type        = string
}

variable "extra_policy_jsons" {
  description = "Políticas IAM adicionales que se unen a policy_json (p. ej. lectura del admin Monitor)."
  type        = list(string)
  default     = []
}
