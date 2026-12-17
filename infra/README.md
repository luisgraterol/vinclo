# Infraestructura (Terraform + Terragrunt)

Infra de AWS (cuenta única, `us-east-1`) para el proyecto `srv/`: una imagen Docker con dos tareas ECS Fargate (`web-extractor` y `normalize`) que se ejecutan con EventBridge Scheduler.

## Requisitos

- Terraform >= 1.10 (usamos locking nativo de S3, `use_lockfile = true`, sin DynamoDB)
- Terragrunt 1.x (`root.hcl`, `terragrunt run --all ...`)
- AWS CLI con SSO

## Stacks (`live/prod/us-east-1/`)

| Stack | Qué crea |
|---|---|
| `github-oidc` | Proveedor OIDC de GitHub y roles `gha-infra-plan` (PR, solo lectura) y `gha-infra-apply` (environment `prod`, admin) |
| `network` | VPC 10.20.0.0/16, 2 subredes públicas, IGW, security group `vinclo-tasks` (sin NAT) |
| `upstream-bucket` | `vinclo-upstream` (datos crudos `raw/`, transición a Glacier IR a los 90 días) |
| `downstream-bucket` | `vinclo-downstream` (datos normalizados) |
| `ecr` | Repositorio ECR `vinclo-tasks` (tag móvil `prod`, conserva 20 imágenes) |
| `ecs-cluster` | Cluster `vinclo-cluster`, log group, SNS de alertas (sin suscripción de correo: las recibe el admin) y regla EventBridge para tareas fallidas |
| `tasks` | Task definitions `web-extractor`, `normalize`, `crm-sync` y `phone-enrich`, pipeline semanal (Step Functions), rol CI `gha-vinclo-tasks` y parámetro SSM `/vinclo/tasks/run-task` |
| `admin-monitor` | Base del admin Monitor: tabla DynamoDB `vinclo-alerts` (TTL 90 días), Lambda `vinclo-monitor-ingest` suscrita al topic SNS de alertas, Lambda `vinclo-monitor-escalate` (cada 15 min; correo de respaldo si una alerta crítica lleva más de 1 hora abierta) y los permisos de lectura que Vercel suma a su rol |
| `admin-auth` | User pool de Cognito del admin (solo invitación, sin MFA) y el cliente web con el que el sitio inicia sesión. El dominio del login alojado `vinclo-ops` sigue creado pero ya no se usa |

Los módulos están en `modules/`; `srv-tasks` compone `ecs-task` y `pipeline`.

## Bootstrap (una sola vez)

1. `live/prod/account.hcl` ya tiene la cuenta `599255610822` y el correo del respaldo de alertas.
2. `aws sso login --profile vinclo`. El perfil vive en `~/.aws/vinclo-config`, separado de cualquier
   otra config de AWS; `.mise.toml` exporta `AWS_CONFIG_FILE` y `AWS_PROFILE` solo dentro de este repo.
3. Crear el bucket de estado `vinclo-tfstate`:
   ```sh
   cd infra/live/prod/us-east-1
   AWS_PROFILE=vinclo terragrunt backend bootstrap --all
   ```
4. Aplicar localmente una vez (o al menos `github-oidc`); después CI toma el control:
   ```sh
   AWS_PROFILE=vinclo terragrunt run --all apply
   ```
5. En GitHub: crear la variable de repositorio `AWS_ACCOUNT_ID` y el environment `prod`.

Notas:

- Los nombres de bucket S3 son globales: conviene crearlos cuanto antes para que nadie más los tome.
- Las alertas se ven en el admin (`/admin`). Solo si una alerta crítica sigue abierta tras 1 hora llega un correo de respaldo (SES, módulo `admin-monitor`).

## Pipeline semanal

Un solo schedule (lunes 5:00, America/Chicago) arranca la máquina de estados `vinclo-weekly`
(Step Functions), que corre las tareas por etapas:

```
Extract (dbpr-fl-lodging ∥ nashville-str-permits) → Enrich-Parcels (miami-dade-parcels)
  → Enrich-Officers (sunbiz-fl) → Normalize (leads ∥ lead_units) → Enrich-Phones (phone-enrich)
  → CRM-Sync (leads)
```

- Los pasos de una etapa corren en paralelo; la etapa siguiente arranca solo si todos terminaron bien.
- Cada paso se reintenta una vez. Si vuelve a fallar, el pipeline se detiene (nada llega a HubSpot)
  y llega una alerta al admin.
- Excepción: un paso con `allow_failure = true` no detiene el pipeline; los pasos siguientes usan la
  última extracción buena de ese job (hoy solo `dbpr-fl-lodging`). La tarea fallida igual avisa.
- El historial de cada corrida (qué paso falló, cuánto tardó) está en la consola de Step Functions.
- Para correrlo a mano: workflow `srv` → `task = pipeline`.

### Agregar un job

Un paso en la etapa que corresponda de `inputs.pipeline.stages` en
`live/prod/us-east-1/tasks/terragrunt.hcl`; si depende de la salida de otro job, en una etapa posterior:

```hcl
mi-job = { task = "web-extractor", command = ["web-extractor", "--job", "mi-job"] }
```

`task` es `web-extractor`, `normalize`, `crm-sync` o `phone-enrich`. Los nombres de etapas y pasos deben ser únicos.

## Comandos útiles

```sh
cd infra/live/prod/us-east-1
terragrunt run --all plan
terragrunt hcl fmt
```
