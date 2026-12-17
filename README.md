# vinclo

Monorepo for **Vinclo Real Estate**, a short-term rental property management company. It holds three pieces:

- **Website** (Next.js, repo root): the public site for **Vinclo Management** (owner-facing STR management and co-hosting), and the `/earnings-gap` request form. Deployed on Vercel.
- **Backend tasks** ([`srv/`](srv/README.md)): Python tasks on ECS Fargate that extract public data, normalize it, build the weekly lead list and sync it to HubSpot.
- **Infrastructure** ([`infra/`](infra/README.md)): AWS resources in Terraform + Terragrunt (VPC, S3, ECR, ECS, the weekly Step Functions pipeline, the Earnings Gap intake).

## Stack

- Next.js (App Router) + React
- Tailwind CSS + CSS modules
- AWS Step Functions for the Earnings Gap intake, started from Vercel through OIDC
- Vitest (unit tests)
- Vercel (hosting)

## Layout

```
app/                 # Next.js routes
  page.tsx           #   public marketing site
  portfolio/         #   portfolio pages
  earnings-gap/      #   Earnings Gap request form
  api/earnings-gap/  #   form endpoint, starts the Step Functions execution
components/, lib/    # shared UI and helpers
srv/                 # Python ECS tasks (see srv/README.md)
infra/               # Terraform + Terragrunt (see infra/README.md)
tests/               # unit tests (Vitest)
```

## Setup

1. Copy `.env.example` to `.env`
2. For the Earnings Gap form, either fill in the AWS variables in `.env.example` or set `EARNINGS_GAP_DRY_RUN=1` to accept submissions without AWS
3. `npm install`
4. `npm run dev` and open `http://localhost:3000`

## Tests

- `npm test`: unit tests (Vitest)

## Earnings Gap form

`/earnings-gap` lets property owners request an earnings gap estimate. The API route starts an execution of the `earnings-gap` state machine in AWS Step Functions; the `earnings_gap` task in `srv/` handles the request and records it in HubSpot.
