import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { awsCredentialsProvider } from '@vercel/functions/oidc';
import { buildExecutionInput, validateSubmission } from '@/lib/earningsGap';

export const runtime = 'nodejs';

const MAX_BODY_BYTES = 5 * 1024;
const MIN_FILL_MS = 3000;

let client: SFNClient | null = null;
function getClient(): SFNClient {
  if (!client) {
    client = new SFNClient({
      region: process.env.EARNINGS_GAP_AWS_REGION || 'us-east-1',
      credentials: awsCredentialsProvider({ roleArn: process.env.AWS_ROLE_ARN as string }),
    });
  }
  return client;
}

export async function POST(request: Request) {
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'too_large' }, { status: 413 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const result = validateSubmission(body);
  if (!result.ok) {
    return NextResponse.json({ error: 'validation', errors: result.errors }, { status: 400 });
  }

  // Bot traps: honeypot filled, or form submitted faster than a human could.
  const startedAt = typeof body.startedAt === 'number' ? body.startedAt : NaN;
  const tooFast = !Number.isFinite(startedAt) || Date.now() - startedAt < MIN_FILL_MS;
  if (body.company || tooFast) {
    return NextResponse.json({ requestId: randomUUID() }, { status: 202 });
  }

  const requestId = randomUUID();
  const input = buildExecutionInput(result.value, { requestId });

  const arn = process.env.EARNINGS_GAP_STATE_MACHINE_ARN;
  const roleArn = process.env.AWS_ROLE_ARN;
  if (!arn || !roleArn) {
    if (process.env.EARNINGS_GAP_DRY_RUN === '1') {
      console.log('[earnings-gap] dry run', {
        requestId,
        lang: input.lang,
        hasRef: input.ref !== null,
        listingKind: input.listing.kind,
      });
      return NextResponse.json({ requestId }, { status: 202 });
    }
    return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  }

  try {
    await getClient().send(
      new StartExecutionCommand({ stateMachineArn: arn, name: requestId, input: JSON.stringify(input) }),
    );
  } catch (err) {
    console.error('[earnings-gap] start execution failed', {
      requestId,
      error: err instanceof Error ? err.name : 'unknown',
    });
    return NextResponse.json({ error: 'upstream' }, { status: 502 });
  }

  return NextResponse.json({ requestId }, { status: 202 });
}
