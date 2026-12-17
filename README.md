# vinclo

Monorepo for **Vinclo Real Estate**, a short-term rental property management company. It holds three pieces:

- **Website** (Next.js, repo root): the public site for **Vinclo Management** (owner-facing STR management and co-hosting), the `/earnings-gap` request form, and internal tools behind `/admin`. Deployed on Vercel, with Supabase for auth and data.
- **Backend tasks** ([`srv/`](srv/README.md)): Python tasks on ECS Fargate that extract public data, normalize it, build the weekly lead list and sync it to HubSpot.
- **Infrastructure** ([`infra/`](infra/README.md)): AWS resources in Terraform + Terragrunt (VPC, S3, ECR, ECS, the weekly Step Functions pipeline, the Earnings Gap intake).

## Stack

- Next.js (App Router) + React
- Supabase (auth + database), via `@supabase/ssr`, with session checks on `/admin/*`
- Tailwind CSS (marketing page) + plain CSS (owner portal)
- AWS Step Functions for the Earnings Gap intake, started from Vercel through OIDC
- Vitest (unit) and Playwright (e2e)
- Vercel (hosting)

## Layout

```
app/                 # Next.js routes
  page.tsx           #   public marketing site
  portfolio/         #   portfolio pages
  earnings-gap/      #   Earnings Gap request form
  api/earnings-gap/  #   form endpoint, starts the Step Functions execution
  admin/             #   internal tools (auth required): analyzer, analyses, landlords, properties
components/, lib/    # shared UI and helpers
migrations/          # Supabase SQL migrations, run in order
srv/                 # Python ECS tasks (see srv/README.md)
infra/               # Terraform + Terragrunt (see infra/README.md)
tests/               # unit/ (Vitest) and e2e/ (Playwright)
```

## Setup

1. Copy `.env.example` to `.env` and fill in `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`
2. For the Earnings Gap form, either fill in the AWS variables in `.env.example` or set `EARNINGS_GAP_DRY_RUN=1` to accept submissions without AWS
3. `npm install`
4. `npm run dev` and open `http://localhost:3000`

## Tests

- `npm test`: unit tests (Vitest)
- `npx playwright test`: e2e tests (Playwright)

## Earnings Gap form

`/earnings-gap` lets property owners request an earnings gap estimate. The API route starts an execution of the `earnings-gap` state machine in AWS Step Functions; the `earnings_gap` task in `srv/` handles the request and records it in HubSpot.

## Admin tools

Everything under `/admin` requires a Supabase session:

- `/admin/analyzer`: Property Financial Calculator (below)
- `/admin/analyses`: saved analyses
- `/admin/landlords` and `/admin/properties`: landlord and property records

## Calculator

`/admin/analyzer` includes a **Property Financial Calculator** — an internal tool for evaluating rental arbitrage opportunities in Abilene, TX. Access requires authentication.

### Features

- **Live calculations** — all output metrics update in real time as inputs change
- **6 input sections** — Property Basics, Revenue Assumptions, Fixed Monthly Costs, Per-Stay Costs, Setup Costs, HOT Tax info
- **Pre-populated Abilene, TX defaults** — AirDNA market data, Dyess AFB demand profile, confirmed insurance and permit details
- **Monthly P&L** — gross revenue, platform fees, fixed costs, net monthly/annual profit, break-even occupancy, margin, rent-to-revenue multiple
- **Scenario analysis** — best/base/worst case (±15pp occupancy, ±15% ADR)
- **Investment summary** — total initial investment, payback period, 12- and 24-month ROI
- **Automated risk flags** — break-even occupancy, worst-case cash flow, revenue multiple, rent threshold, stay length
- **HOA hard block** — disqualifies properties with HOA; save/export disabled while active
- **Supabase persistence** — save, update, and delete analyses; accessible from any authenticated device
- **Side-by-side comparison** — select 2+ saved analyses to compare all key metrics, best values highlighted
- **Export to Markdown** — downloads a structured `.md` file for offline review or sharing

### Database migrations

Run the files in `migrations/` in order (`001_` through the newest) in the Supabase SQL editor. They create the `property_analyses`, `landlords` and `properties` tables and their row-level security policies.

### Abilene market defaults

| Parameter | Default | Source |
|-----------|---------|--------|
| ADR (2BR) | $167/night | AirDNA 2026 |
| Occupancy | 77% | AirDNA Abilene annual avg |
| Avg stay | 3.2 nights | Military TDY / university profile |
| Rent target | $1,200/mo (negotiated) | Vinclo operating range |
| Walk-away rent | $1,750/mo | Vinclo policy |
| STR permit | None required | City of Abilene, 2026 |
| HOT tax | Collected by Airbnb | No operator action required |
