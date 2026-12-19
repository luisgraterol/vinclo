variable "name" {
  description = "Nombre de la máquina de estados y del schedule."
  type        = string
}

variable "interval_days" {
  description = "Cada cuántos días arranca el pipeline, contados desde start_date."
  type        = number

  validation {
    condition     = var.interval_days >= 2 && floor(var.interval_days) == var.interval_days
    error_message = "interval_days debe ser un entero de 2 o más."
  }
}

variable "start_date" {
  description = <<-EOT
    Primera corrida, en UTC (RFC 3339). Las siguientes se cuentan desde aquí. AWS no acepta una fecha
    pasada: al modificar el schedule, poner la próxima corrida.
  EOT
  type        = string
}

variable "stages" {
  description = <<-EOT
    Etapas en orden. Los pasos de una etapa corren en paralelo; la etapa siguiente arranca solo
    cuando todos terminan bien. Si un paso falla (tras un reintento), el pipeline se detiene,
    salvo que el paso tenga allow_failure = true: entonces se sigue con la última extracción
    buena de ese job (la tarea fallida igual avisa por correo).
  EOT
  type = list(object({
    name = string
    steps = map(object({
      task          = string                # clave de task_definition_arns
      command       = list(string)          # comando del contenedor
      allow_failure = optional(bool, false) # true: si falla, el pipeline sigue
    }))
  }))

  validation {
    # Step Functions exige nombres de estado únicos en toda la máquina.
    condition = length(distinct(concat(
      [for stage in var.stages : stage.name],
      flatten([for stage in var.stages : keys(stage.steps)]),
    ))) == length(var.stages) + length(flatten([for stage in var.stages : keys(stage.steps)]))
    error_message = "Los nombres de etapas y pasos deben ser únicos en todo el pipeline."
  }
}

variable "task_definition_arns" {
  description = "Task definitions por nombre de task (web-extractor, normalize, ...)."
  type        = map(string)
}

variable "pass_role_arns" {
  description = "Roles (task y execution) que la máquina de estados puede pasar a ECS."
  type        = list(string)
}

variable "cluster_arn" {
  description = "ARN del cluster ECS donde se lanzan las tareas."
  type        = string
}

variable "subnet_ids" {
  description = "Subredes para las tareas."
  type        = list(string)
}

variable "security_group_ids" {
  description = "Security groups para las tareas."
  type        = list(string)
}

variable "alerts_topic_arn" {
  description = "Topic SNS que recibe un aviso cuando una ejecución del pipeline no termina bien."
  type        = string
}

variable "timeout_hours" {
  description = "Una ejecución que tarde más que esto se corta y avisa."
  type        = number
  default     = 8
}
