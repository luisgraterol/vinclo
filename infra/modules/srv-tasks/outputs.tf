output "web_extractor_task_definition_arn" {
  description = "ARN de la task definition web-extractor."
  value       = module.web_extractor.task_definition_arn
}

output "normalize_task_definition_arn" {
  description = "ARN de la task definition normalize."
  value       = module.normalize.task_definition_arn
}

output "crm_sync_task_definition_arn" {
  description = "ARN de la task definition crm-sync."
  value       = module.crm_sync.task_definition_arn
}

output "hubspot_token_parameter_name" {
  description = "Parámetro SSM donde va el token de HubSpot de crm-sync."
  value       = aws_ssm_parameter.hubspot_token.name
}

output "gha_srv_role_arn" {
  description = "ARN del rol de CI gha-vinclo-tasks."
  value       = aws_iam_role.gha_srv.arn
}

output "run_task_parameter_name" {
  description = "Nombre del parámetro SSM con la config para run-task."
  value       = aws_ssm_parameter.run_task.name
}

output "pipeline_state_machine_arn" {
  description = "ARN de la máquina de estados del pipeline semanal."
  value       = module.pipeline.state_machine_arn
}
