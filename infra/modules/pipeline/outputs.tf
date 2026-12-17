output "state_machine_arn" {
  description = "ARN de la máquina de estados del pipeline."
  value       = aws_sfn_state_machine.this.arn
}

output "schedule_arn" {
  description = "ARN del schedule que arranca el pipeline."
  value       = aws_scheduler_schedule.this.arn
}
