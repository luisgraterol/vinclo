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
  admin/             #   internal tools (auth required): landlords, properties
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

- `/admin/landlords` and `/admin/properties`: landlord and property records

## Database migrations

Run the files in `migrations/` in order (`001_` through the newest) in the Supabase SQL editor. They create the `landlords` and `properties` tables and their row-level security policies.
