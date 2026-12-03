import { ApiError } from "./client.ts";
import type { ApiClient } from "./client.ts";
import {
  getCurrentUserOrgMemberships,
  getOrgMembers,
  getUserEvents,
  getUserMembership
} from "./resources.ts";
import type { UserEvent } from "./resources.ts";

export interface UserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  lastActive: string | null;
}

export interface UsageRow {
  userId: string;
  email: string;
  metric: string;
  value: number;
}

function isUnavailable(error: unknown): error is ApiError {
  return error instanceof ApiError && (error.status === 403 || error.status === 404);
}

export async function readAll(
  client: ApiClient,
  options?: { maxPages?: number }
): Promise<{ users: UserRow[]; usage: UsageRow[]; counts: Record<string, number> }> {
  const memberships = await getCurrentUserOrgMemberships(client, options?.maxPages);
  const counts: Record<string, number> = {
    memberships: memberships.length,
    members: 0,
    memberMemberships: 0,
    events: 0,
    unavailableMemberships: 0,
    unavailableEventFeeds: 0
  };
  const users: UserRow[] = [];
  const usage = new Map<string, UsageRow>();
  const seenOrgs = new Set<string>();

  for (const membership of memberships) {
    if (membership.state !== "active") continue;
    const org = membership.organization.login;
    const orgKey = org.toLowerCase();
    if (seenOrgs.has(orgKey)) continue;
    seenOrgs.add(orgKey);

    const members = await getOrgMembers(client, org, options?.maxPages);
    counts.members += members.length;
    const seenMembers = new Set<number>();
    const seenEvents = new Set<string>();

    for (const member of members) {
      if (seenMembers.has(member.id)) continue;
      seenMembers.add(member.id);

      const row: UserRow = {
        id: String(member.id),
        email: "",
        name: member.login,
        role: "",
        lastActive: null
      };
      users.push(row);

      try {
        const detail = await getUserMembership(client, org, member.login);
        counts.memberMemberships++;
        row.role = detail.role;
      } catch (error) {
        if (!isUnavailable(error)) throw error;
        counts.unavailableMemberships++;
        client.warn("Member membership is not visible", { status: error.status });
      }

      let events: UserEvent[];
      try {
        events = await getUserEvents(client, org, member.login, options?.maxPages);
      } catch (error) {
        if (!isUnavailable(error)) throw error;
        counts.unavailableEventFeeds++;
        client.warn("Member events are not visible", { status: error.status });
        continue;
      }

      counts.events += events.length;
      for (const event of events) {
        if (!event.public || event.actor.id !== member.id || seenEvents.has(event.id)) continue;
        seenEvents.add(event.id);
        const time = Date.parse(event.created_at);
        if (!Number.isFinite(time)) throw new Error("Invalid event timestamp");
        const timestamp = new Date(time).toISOString();
        if (row.lastActive === null || timestamp > row.lastActive) {
          row.lastActive = timestamp;
        }
        const metric = `${org}:${timestamp.slice(0, 10)}:${event.type}`;
        const key = JSON.stringify([orgKey, row.id, metric]);
        const existing = usage.get(key);
        if (existing) {
          existing.value++;
        } else {
          usage.set(key, { userId: row.id, email: "", metric, value: 1 });
        }
      }
    }
  }

  return { users, usage: Array.from(usage.values()), counts };
}
