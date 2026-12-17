# srv

Servicios backend de Vinclo. Hoy: tasks de ECS Fargate que extraen datos públicos y los normalizan.

```
src/common/                 # storage (S3 o disco), rutas, writer JSONL, logging
src/tasks/web_extractor/    # task `web-extractor`: un módulo por job en jobs/
src/tasks/normalize/        # task `normalize`: un módulo por dataset en datasets/
```

## Desarrollo local

Requiere Python 3.12+ y Poetry 2.x. Poetry crea el venv del proyecto en `srv/.venv`.

```bash
cd srv
poetry config virtualenvs.in-project true --local
poetry install
poetry run ruff check . && poetry run pytest

# Correr un job escribiendo en disco en vez de S3
poetry run web-extractor --list
poetry run web-extractor --job nashville-str-permits --upstream ./out/upstream
poetry run normalize --dataset leads --upstream ./out/upstream --downstream ./out/downstream
```

`--upstream` y `--downstream` aceptan `s3://bucket` o una carpeta local. En ECS vienen de las
variables `UPSTREAM_URI` y `DOWNSTREAM_URI`.

## Rutas en S3

```
s3://vinclo-upstream/raw/<job>/date=YYYY-MM-DD/run=<run-id>/data.jsonl
s3://vinclo-downstream/normalized/<dataset>/date=YYYY-MM-DD/<dataset>.csv
```

Cada línea de `data.jsonl` es `{job, run_id, extracted_at, source_url, data}`; `data` es el registro
tal cual lo entrega la fuente.

## crm-sync (HubSpot)

`crm-sync --dataset leads` lee `exports/leads/leads-latest.csv` y crea o actualiza un contacto
por dueño, identificado por `vinclo_lead_key` (propiedad de valor único).

- La configuración de HubSpot manda: las columnas del CSV son nombres internos de propiedades y
  sus valores son opciones internas. Si algo no coincide, la tarea aborta sin escribir.
- Datos de las fuentes (propiedad, unidades, licencia, `vinclo_last_seen`…) se refrescan cada
  semana; el resto solo llena campos vacíos. Owner (Rafael) y Lead Status "On list" solo al crear.
  Nunca toca Outcome, Sequence day, notas ni actividades.
- Un contacto manual sin `vinclo_lead_key` con el mismo teléfono se reutiliza en vez de duplicarse.
- El token vive en SSM (`/vinclo/crm-sync/hubspot-token`); local: `HUBSPOT_TOKEN`.

```bash
poetry run crm-sync --dataset leads --downstream s3://vinclo-downstream --dry-run
poetry run crm-sync --dataset leads --downstream s3://vinclo-downstream --create-missing-properties --limit 20
```

## phone-enrich (teléfonos + hoja de llamadas)

`phone-enrich --dataset leads` corre entre `normalize` y `crm-sync`:

- Busca en Tracerfy (trace *advanced*, 2 créditos por dueño, desde la dirección de su primera
  unidad) el teléfono de los dueños que no tienen uno de las fuentes públicas, y pasa los números
  por el scrub de DNC (1 crédito por número). El teléfono nuevo va a `phone` (y Tier A) en
  `exports/leads/leads-latest.csv`, que carga `crm-sync`. Un número en DNC o litigante nunca se
  entrega.
- Cada respuesta queda en `enrichment/phones/phones-latest.csv`: un dueño se paga una sola vez
  (los que no se encontraron se reintentan a los 90 días). `--max-leads` (500) limita el gasto
  por corrida; `--dry-run` solo cuenta.
- Escribe `exports/callsheet/callsheet-latest.csv`: **una fila por unidad** (ciudad, edificio,
  unidad, cuartos, baños, dueño, teléfonos, estado DNC), ordenada para agrupar por ciudad →
  edificio → cuartos → baños. Es el insumo de Rafael para el cold calling.
- Los teléfonos de DBPR (registro público) salen como `unchecked (public record)`: no pasan por DNC.
- El token vive en SSM (`/vinclo/phone-enrich/tracerfy-token`); local: `TRACERFY_TOKEN`.
- Es `allow_failure` en el pipeline: si Tracerfy falla, los leads llegan a HubSpot igual.

## Agregar un job

1. Crear `src/tasks/web_extractor/jobs/<nombre>.py` con una clase decorada con `@register`
   que implemente `extract(ctx) -> Iterator[Item]`.
2. Importarlo en `jobs/__init__.py`.
3. Agregarlo como paso del pipeline semanal en `infra/live/prod/us-east-1/tasks/terragrunt.hcl`
   (ver `infra/README.md`).

## Docker

```bash
docker build -t srv:dev srv
docker run --rm -v "$PWD/srv/out:/out" srv:dev web-extractor --job dbpr-fl-lodging --upstream /out/upstream
```
