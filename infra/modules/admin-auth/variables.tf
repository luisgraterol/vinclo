variable "name" {
  description = "Nombre del user pool."
  type        = string
  default     = "vinclo-admin"
}

variable "session_hours" {
  description = "Vigencia del token de sesión (máximo 24)."
  type        = number
  default     = 12
}
