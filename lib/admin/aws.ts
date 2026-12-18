import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import { S3Client } from '@aws-sdk/client-s3';
import { SFNClient } from '@aws-sdk/client-sfn';
import { awsCredentialsProvider } from '@vercel/functions/oidc';

// AWS clients for the admin. On Vercel they use the same OIDC role as the Earnings Gap form
// (AWS_ROLE_ARN); locally they fall back to the default credential chain (AWS_PROFILE).

export const REGION = process.env.EARNINGS_GAP_AWS_REGION || 'us-east-1';
export const TABLE_NAME = process.env.ALERTS_TABLE_NAME || 'vinclo-alerts';
export const DOWNSTREAM_BUCKET = process.env.DOWNSTREAM_BUCKET_NAME || 'vinclo-downstream';
const PIPELINE_NAME = 'vinclo-weekly';

function config() {
  const roleArn = process.env.AWS_ROLE_ARN;
  return { region: REGION, credentials: roleArn ? awsCredentialsProvider({ roleArn }) : undefined };
}

let ddb: DynamoDBDocumentClient | null = null;
export function dynamo(): DynamoDBDocumentClient {
  return (ddb ??= DynamoDBDocumentClient.from(new DynamoDBClient(config()), {
    marshallOptions: { removeUndefinedValues: true },
  }));
}

let sfn: SFNClient | null = null;
export function stepFunctions(): SFNClient {
  return (sfn ??= new SFNClient(config()));
}

let s3Client: S3Client | null = null;
export function s3(): S3Client {
  return (s3Client ??= new S3Client(config()));
}

/** ARN of the weekly pipeline: PIPELINE_STATE_MACHINE_ARN, or built from the account in AWS_ROLE_ARN. */
export function pipelineArn(env: Record<string, string | undefined> = process.env): string | null {
  if (env.PIPELINE_STATE_MACHINE_ARN) return env.PIPELINE_STATE_MACHINE_ARN;
  const account = env.AWS_ROLE_ARN?.match(/^arn:aws:iam::(\d{12}):/)?.[1];
  return account ? `arn:aws:states:${REGION}:${account}:stateMachine:${PIPELINE_NAME}` : null;
}
