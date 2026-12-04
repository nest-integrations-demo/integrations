import { ApiError } from "./client.ts";
import type { ApiClient } from "./client.ts";
import {
  getCurrentUser,
  listOrganizationMemberships,
  listScheduledEvents,
  listUserScheduledEvents
} from "./resources.ts";
import type { ScheduledEventCollectionItem } from "./resources.ts";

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

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Invalid ${field}`);
  }
  return value;
}

function timestamp(value: unknown, field: string): number {
  const parsed = Date.parse(requiredString(value, field));
  if (!Number.isFinite(parsed)) throw new Error(`Invalid ${field}`);
  return parsed;
}

function unavailable(error: unknown): error is ApiError {
  return error instanceof ApiError && (error.status === 403 || error.status === 404);
}

export async function readAll(
  client: ApiClient,
  options?: { maxPages?: number }
): Promise<{ users: UserRow[]; usage: UsageRow[]; counts: Record<string, number> }> {
  const current = await getCurrentUser(client);
  const organization = requiredString(
    current?.resource?.current_organization,
    "current organization"
  );
  let organizationUrl: URL;
  try {
    organizationUrl = new URL(organization);
  } catch {
    throw new Error("Invalid current organization URI");
  }
  if (!["http:", "https:"].includes(organizationUrl.protocol)) {
    throw new Error("Invalid current organization URI");
  }

  const memberships = await listOrganizationMemberships(client, organization, options?.maxPages);
  const users: UserRow[] = memberships.map(member => ({
    id: requiredString(member?.user?.uri, "member user URI"),
    email: requiredString(member?.user?.email, "member email"),
    name: requiredString(member?.user?.name, "member name"),
    role: requiredString(member?.role, "member role"),
    lastActive: null
  }));

  let events: ScheduledEventCollectionItem[];
  try {
    events = await listScheduledEvents(client, organization, options?.maxPages);
  } catch (error) {
    if (!unavailable(error)) throw error;
    client.warnUsageUnavailable(error.status);

    events = [];
    const seen = new Set<string>();
    for (const user of users) {
      try {
        const userEvents = await listUserScheduledEvents(client, user.id, options?.maxPages);
        for (const event of userEvents) {
          const uri = requiredString(event?.uri, "event URI");
          if (!seen.has(uri)) {
            seen.add(uri);
            events.push(event);
          }
        }
      } catch (memberError) {
        if (!unavailable(memberError)) throw memberError;
        client.warnUsageUnavailable(memberError.status);
      }
    }
  }

  const usage: UsageRow[] = events.flatMap(event => {
    const id = requiredString(event?.uri, "event URI");
    const status = requiredString(event?.status, "event status");
    return [
      { userId: id, email: "", metric: "event_start", value: timestamp(event?.start_time, "event start") },
      { userId: id, email: "", metric: "event_end", value: timestamp(event?.end_time, "event end") },
      { userId: id, email: "", metric: `event_status:${status}`, value: 1 }
    ];
  });

  return {
    users,
    usage,
    counts: { currentUser: 1, memberships: memberships.length, events: events.length }
  };
}
