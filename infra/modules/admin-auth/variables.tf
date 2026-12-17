variable "name" {
  description = "Nombre del user pool."
  type        = string
  default     = "vinclo-admin"
}

variable "domain_prefix" {
  description = "Prefijo del dominio de la pantalla de login alojada (<prefijo>.auth.<región>.amazoncognito.com). Es global en AWS."
  type        = string
  default     = "vinclo-ops"
}

variable "callback_urls" {
  description = "URLs a las que Cognito puede devolver el código de autorización."
  type        = list(string)
}

variable "logout_urls" {
  description = "URLs a las que Cognito puede redirigir después de cerrar sesión."
  type        = list(string)
}

variable "session_hours" {
  description = "Vigencia del token de sesión (máximo 24)."
  type        = number
  default     = 12
}
