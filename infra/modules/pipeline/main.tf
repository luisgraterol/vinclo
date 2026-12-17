# Pipeline semanal: un schedule de EventBridge arranca una máquina de estados de Step Functions
# que corre las tareas de ECS por etapas. Cada paso espera a que su tarea termine (runTask.sync);
# si una falla, la ejecución se detiene y llega un aviso al topic de alertas.

data "aws_region" "current" {}
data "aws_caller_identity" "current" {}

locals {
  # Task definitions sin revisión, para los permisos (ecs:RunTask sobre cualquier revisión).
  task_families = distinct([for arn in values(var.task_definition_arns) : join(":", slice(split(":", arn), 0, 6))])

  network = {
    AwsvpcConfiguration = {
      Subnets        = var.subnet_ids
      SecurityGroups = var.security_group_ids
      AssignPublicIp = "ENABLED"
    }
  }

  # Una etapa = un estado Parallel con una rama por paso; las etapas se encadenan en orden.
  states = {
    for i, stage in var.stages : stage.name => merge(
      {
        Type = "Parallel"
        Branches = [
          for step_name, step in stage.steps : {
            StartAt = step_name
            States = merge({
              (step_name) = merge({
                Type     = "Task"
                Resource = "arn:aws:states:::ecs:runTask.sync"
                Parameters = {
                  Cluster              = var.cluster_arn
                  TaskDefinition       = var.task_definition_arns[step.task]
                  LaunchType           = "FARGATE"
                  NetworkConfiguration = local.network
                  Overrides = {
                    ContainerOverrides = [{ Name = "main", Command = step.command }]
                  }
                }
                # Un reintento para fallas pasajeras (red, capacidad de Fargate), como hacía el
                # schedule anterior. Las tareas son idempotentes.
                Retry = [{
                  ErrorEquals     = ["States.ALL"]
                  MaxAttempts     = 1
                  IntervalSeconds = 120
                }]
                ResultPath = null
                End        = true
                }, step.allow_failure ? {
                # Paso opcional: tras el reintento, la falla se registra y la rama termina bien.
                Catch = [{
                  ErrorEquals = ["States.ALL"]
                  ResultPath  = null
                  Next        = "${step_name}-failed-continue"
                }]
              } : {})
              }, step.allow_failure ? {
              "${step_name}-failed-continue" = {
                Type    = "Pass"
                Comment = "${step_name} falló; se sigue con su última extracción buena."
                End     = true
              }
            } : {})
          }
        ]
        ResultPath = null
      },
      i == length(var.stages) - 1 ? { End = true } : { Next = var.stages[i + 1].name }
    )
  }

  definition = {
    Comment        = "Extracciones -> normalize -> crm-sync. Una etapa arranca solo si la anterior terminó bien."
    StartAt        = var.stages[0].name
    TimeoutSeconds = var.timeout_hours * 3600
    States         = local.states
  }
}

# ------------------------------------------------------------------ máquina de estados

data "aws_iam_policy_document" "states_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["states.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "states" {
  statement {
    actions   = ["ecs:RunTask"]
    resources = [for family in local.task_families : "${family}:*"]
  }

  statement {
    actions   = ["ecs:StopTask", "ecs:DescribeTasks"]
    resources = ["*"]
  }

  statement {
    actions   = ["iam:PassRole"]
    resources = var.pass_role_arns
  }

  # runTask.sync usa esta regla administrada para enterarse de cuándo termina la tarea.
  statement {
    actions   = ["events:PutTargets", "events:PutRule", "events:DescribeRule"]
    resources = ["arn:aws:events:${data.aws_region.current.region}:${data.aws_caller_identity.current.account_id}:rule/StepFunctionsGetEventsForECSTaskRule"]
  }
}

resource "aws_iam_role" "states" {
  name               = "${var.name}-states"
  assume_role_policy = data.aws_iam_policy_document.states_trust.json
}

resource "aws_iam_role_policy" "states" {
  name   = "run-pipeline-tasks"
  role   = aws_iam_role.states.id
  policy = data.aws_iam_policy_document.states.json
}

resource "aws_sfn_state_machine" "this" {
  name       = var.name
  type       = "STANDARD"
  role_arn   = aws_iam_role.states.arn
  definition = jsonencode(local.definition)
}

# ------------------------------------------------------------------ schedule

resource "aws_scheduler_schedule_group" "this" {
  name = "vinclo"
}

data "aws_iam_policy_document" "scheduler_trust" {
  statement {
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["scheduler.amazonaws.com"]
    }
  }
}

data "aws_iam_policy_document" "scheduler" {
  statement {
    actions   = ["states:StartExecution"]
    resources = [aws_sfn_state_machine.this.arn]
  }
}

resource "aws_iam_role" "scheduler" {
  name               = "vinclo-scheduler"
  assume_role_policy = data.aws_iam_policy_document.scheduler_trust.json
}

resource "aws_iam_role_policy" "scheduler" {
  name   = "start-pipeline"
  role   = aws_iam_role.scheduler.id
  policy = data.aws_iam_policy_document.scheduler.json
}

resource "aws_scheduler_schedule" "this" {
  name                         = var.name
  group_name                   = aws_scheduler_schedule_group.this.name
  schedule_expression          = "cron(${var.cron})"
  schedule_expression_timezone = var.timezone

  flexible_time_window {
    mode = "OFF"
  }

  target {
    arn      = aws_sfn_state_machine.this.arn
    role_arn = aws_iam_role.scheduler.arn
  }
}

# ------------------------------------------------------------------ aviso de fallas

# Las tareas que fallan ya avisan una por una (regla del cluster). Esta regla avisa además
# cuando el pipeline entero no termina bien, incluso por causas que no son una tarea
# (permisos, timeout).
resource "aws_cloudwatch_event_rule" "pipeline_failed" {
  name        = "${var.name}-failed"
  description = "El pipeline ${var.name} terminó en FAILED, TIMED_OUT o ABORTED"

  event_pattern = jsonencode({
    source        = ["aws.states"]
    "detail-type" = ["Step Functions Execution Status Change"]
    detail = {
      stateMachineArn = [aws_sfn_state_machine.this.arn]
      status          = ["FAILED", "TIMED_OUT", "ABORTED"]
    }
  })
}

resource "aws_cloudwatch_event_target" "pipeline_failed" {
  rule = aws_cloudwatch_event_rule.pipeline_failed.name
  arn  = var.alerts_topic_arn
}
