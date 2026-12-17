variable "domain" {
  description = "Dominio que envía correo (identidad SES con Easy DKIM)."
  type        = string
}

variable "mail_from_subdomain" {
  description = "Subdominio para el MAIL FROM personalizado (queda <sub>.<domain>)."
  type        = string
  default     = "mail"
}

variable "extra_recipient_emails" {
  description = "Direcciones fuera del dominio que deben verificarse mientras SES esté en sandbox."
  type        = list(string)
  default     = []
}
