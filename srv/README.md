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
- **El teléfono sigue al archivo verificado** (también para borrarlo) y el Tier con él, mientras el
  contacto lo haya creado `crm-sync` y su Lead Status siga en "On list" (`NEW`). Cuando una
  persona cambia el estado, el teléfono pasa a ser suyo y la sincronización ya no lo toca.
- **Verificación final:** al terminar lee HubSpot de vuelta y lo compara con el archivo y con la
  hoja de llamadas (`exports/callsheet/`): toda unidad de la hoja debe tener su contacto, con el
  mismo teléfono. Si algo no coincide la tarea sale con código 3 y el pipeline avisa.
- Un contacto manual sin `vinclo_lead_key` con el mismo teléfono se reutiliza en vez de duplicarse.
- El token vive en SSM (`/vinclo/crm-sync/hubspot-token`); local: `HUBSPOT_TOKEN`.
- Al terminar, si HubSpot quedó igual al archivo, publica el call sheet en el Google Sheet
  (`SHEET_ID`). **Solo toca sus propias columnas**: las que agregue una persona, y las filas escritas a
  mano (sin `vinclo_lead_key`), se conservan. Cada unidad se reconoce por `ref` y su fila se mueve
  completa al ordenar. Antes de tocar nada guarda las columnas manuales en
  `exports/callsheet/manual-columns.json`; si una unidad sale de la hoja y vuelve, se le restauran
  (menos las fórmulas). No renombrar ni borrar las columnas propias: la publicación falla sin
  cambiar nada. Deja fuera a los dueños que
  "needs a person". Entra a Google sin llave: la task role firma una llamada de AWS, Google la
  canjea (Workload Identity Federation, pool `aws-vinclo`) y suplanta a
  `vinclo-sheet-sync@vinclo-518022.iam.gserviceaccount.com`, que es editor del Sheet. Si falla
  la publicación, sale con código 4.
- Tras publicar guarda los conteos (dueños y unidades, sin datos personales) en
  `exports/callsheet/published-stats.json`; el admin Monitor los muestra.

```bash
poetry run crm-sync --dataset leads --downstream s3://vinclo-downstream --dry-run
poetry run crm-sync --dataset leads --downstream s3://vinclo-downstream --create-missing-properties --limit 20
```

## phone-enrich (teléfonos verificados + hoja de llamadas)

`phone-enrich --dataset leads` corre entre `normalize` y `crm-sync`. Reglas:

- **Solo teléfonos verificados.** Todo número pasa por el scrub de DNC / litigantes de Tracerfy
  (1 crédito) y vale 30 días (el safe harbor de 31 días de la FTC); después se vuelve a verificar.
  Los teléfonos de DBPR (registro público) también se verifican, no se asumen buenos.
- **Sin teléfonos repetidos.** Un número que aparece en dos o más dueños distintos es la línea de
  una empresa de administración: se descarta para todos (y no se paga su verificación).
- **Dueños sin teléfono usable** se buscan en Tracerfy (trace *advanced*, 2 créditos, desde la
  dirección de su primera unidad) y sus números pasan por las mismas dos reglas. Cada respuesta
  queda en caché (`enrichment/phones/`, `enrichment/dnc/`): un dueño o un número se paga una vez
  (los que no se encontraron se reintentan a los 90 días). `--max-leads` (500) limita el gasto
  por corrida; `--dry-run` solo cuenta.
- **`leads-latest.csv`** (lo que carga `crm-sync`): `phone` = el primer número usable o vacío, y
  Tier A / B en consecuencia. Lee la salida de normalize del día, no su propio resultado anterior.
- **Hoja de llamadas** `exports/callsheet/callsheet-latest.csv`: una fila por unidad, solo con
  teléfono verificado, dirección (edificio y ciudad), cuartos y baños; ordenada por ciudad →
  edificio → cuartos → baños. Todo lo que queda fuera va a `exports/callsheet/excluded-latest.csv`
  con su razón (sin dirección, sin cuartos/baños, sin teléfono, teléfono compartido, DNC).
- **Nashville está en pausa** (`HELD_MARKETS` en `phone_enrich/main.py`): no se paga Tracerfy ni
  entra a la hoja hasta que se aclare el registro Do Not Call de Tennessee. Sus unidades completas
  salen en `excluded-latest.csv` con la razón "market on hold". Para activarlo, quitarlo de ahí.
- El token vive en SSM (`/vinclo/phone-enrich/tracerfy-token`); local: `TRACERFY_TOKEN`.
- No es `allow_failure`: si falla, el pipeline se detiene antes de `crm-sync` y llega la alerta.
  Así HubSpot, la hoja y S3 nunca quedan con teléfonos distintos ni con números sin verificar.

## Nashville

- **Dueño y cuartos:** registro de permisos STR (`nashville-str-permits`). Los cuartos salen del
  texto del permiso ("3 sleeping rooms"). Entran todos los dueños con un permiso activo "not owner
  occupied", vivan donde vivan.
- **Baños:** ficha del tasador del condado (`nashville-assessor`), parcela por parcela: hasta 2000
  consultas por corrida; las fichas ya leídas se reutilizan un año. Los edificios de apartamentos
  son una sola parcela y su ficha no dice los baños de cada unidad: quedan vacíos.

## Agregar un job

1. Crear `src/tasks/web_extractor/jobs/<nombre>.py` con una clase decorada con `@register`
   que implemente `extract(ctx) -> Iterator[Item]`.
2. Importarlo en `jobs/__init__.py`.
3. Agregarlo como paso del pipeline en `infra/live/prod/us-east-1/tasks/terragrunt.hcl`
   (ver `infra/README.md`).

## Docker

```bash
docker build -t srv:dev srv
docker run --rm -v "$PWD/srv/out:/out" srv:dev web-extractor --job dbpr-fl-lodging --upstream /out/upstream
```
