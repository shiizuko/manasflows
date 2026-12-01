import { EC2Client, StartInstancesCommand } from "@aws-sdk/client-ec2";
import { GetQueueAttributesCommand, SQSClient } from "@aws-sdk/client-sqs";

const sqs = new SQSClient({});
const ec2 = new EC2Client({});

/** A job can arrive while the VM is shutting down, when it cannot be started. This runs every few minutes and starts it if work is waiting. */
export async function handler(): Promise<void> {
  const out = await sqs.send(new GetQueueAttributesCommand({ QueueUrl: process.env.FIX_QUEUE_URL, AttributeNames: ["ApproximateNumberOfMessages"] }));
  if (Number(out.Attributes?.ApproximateNumberOfMessages ?? 0) === 0) return;
  try {
    await ec2.send(new StartInstancesCommand({ InstanceIds: [process.env.FIX_INSTANCE_ID as string] }));
  } catch (err) {
    if ((err as { name?: string }).name !== "IncorrectInstanceState") throw err;
  }
}
