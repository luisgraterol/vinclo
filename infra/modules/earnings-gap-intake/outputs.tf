output "state_machine_arn" {
  description = "ARN de la máquina de estados (EARNINGS_GAP_STATE_MACHINE_ARN en Vercel)."
  value       = aws_sfn_state_machine.intake.arn
}

output "lambda_function_name" {
  description = "Nombre de la Lambda de HubSpot."
  value       = aws_lambda_function.hubspot.function_name
}

output "start_execution_policy_json" {
  description = "Política IAM que permite iniciar solo esta máquina de estados."
  value       = data.aws_iam_policy_document.start_execution.json
}
