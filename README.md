# vinclo

Monorepo for **Vinclo Real Estate**, a short-term rental property management company. It holds three pieces:

- **Website** (Next.js, repo root): the public site for **Vinclo Management** (owner-facing STR management and co-hosting), and the `/earnings-gap` request form. Deployed on Vercel.
- **Backend tasks** ([`srv/`](srv/README.md)): Python tasks on ECS Fargate that extract public data, normalize it, build the lead list and sync it to HubSpot.
- **Infrastructure** ([`infra/`](infra/README.md)): AWS resources in Terraform + Terragrunt (VPC, S3, ECR, ECS, the Step Functions pipeline that runs every 3 days, the Earnings Gap intake).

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
  admin/             #   internal admin (Cognito sign-in); Monitor view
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

## Admin

`/admin` is an internal operations tool (the Monitor view: AWS alerts and pipeline runs). Users live in
Amazon Cognito (`infra/modules/admin-auth`): there is no public sign-up and no MFA. The site has its own
login screen (`/admin/login`: sign in, first-login password, reset by email code) that talks to Cognito from
the server. The session is the Cognito ID token in an httpOnly cookie, verified by `proxy.ts` on every
`/admin` and `/api/admin` request.

Set `COGNITO_USER_POOL_ID` and `COGNITO_CLIENT_ID` (see `.env.example`); without them the admin answers 503. To invite someone:

```sh
aws cognito-idp admin-create-user --user-pool-id <pool id> --username person@vinclorealestate.com \
  --user-attributes Name=email,Value=person@vinclorealestate.com Name=email_verified,Value=true
```

The invitation carries a temporary password that lasts 7 days. Until it is used, "Forgot your password?"
sends no code (Cognito does not reset users in `FORCE_CHANGE_PASSWORD`). To send a new invitation:

```sh
aws cognito-idp admin-create-user --user-pool-id <pool id> --username person@vinclorealestate.com \
  --message-action RESEND
```

