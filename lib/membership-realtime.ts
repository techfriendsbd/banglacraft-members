import Redis from "ioredis";
import { membershipHandoffChannel } from "./membership-events.mjs";

let publisher: Redis | undefined;

export async function publishMembershipHandoff(id: string) {
  const url = process.env.REDIS_URL;
  if (!url) return;
  try {
    if (!publisher) {
      publisher = new Redis(url, {
        connectTimeout: 1000, commandTimeout: 1200, maxRetriesPerRequest: 0,
        autoResendUnfulfilledCommands: false,
      });
      publisher.on("error", () => {});
    }
    await publisher.publish(membershipHandoffChannel, id);
  } catch {
    console.warn("Membership handoff committed. Redis notification could not be published.");
  }
}
