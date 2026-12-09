import type { PoolClient } from "pg";
import Redis from "ioredis";
import { membershipHandoffChannel } from "./membership-events.mjs";

let publisher: Redis | undefined;
const pending = new WeakMap<PoolClient, Set<string>>();

export function queueRequestUpdate(client: PoolClient, id: string) {
  const ids = pending.get(client) ?? new Set<string>();
  ids.add(id);
  pending.set(client, ids);
}

export function takeRequestUpdates(client: PoolClient) {
  const ids = pending.get(client);
  pending.delete(client);
  return ids;
}

export async function publishRequestUpdates(ids: Set<string> | undefined) {
  const url = process.env.REDIS_URL;
  if (!url || !ids?.size) return;
  try {
    if (!publisher) {
      publisher = new Redis(url, {
        connectTimeout: 1000, commandTimeout: 1200, maxRetriesPerRequest: 0,
        autoResendUnfulfilledCommands: false,
      });
      publisher.on("error", () => {});
    }
    const connection = publisher;
    await Promise.all([...ids].map(id => connection.publish(membershipHandoffChannel, id)));
  } catch {
    console.warn("Request update committed. Redis notification could not be published.");
  }
}
