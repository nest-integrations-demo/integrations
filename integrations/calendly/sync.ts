import type { ApiClient } from "./client.ts";
import { getMe, listMemberships, listEvents } from "./resources.ts";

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

export async function readAll(
  client: ApiClient,
  options?: { maxPages?: number }
): Promise<{
  users: UserRow[];
  usage: UsageRow[];
  counts: Record<string, number>;
}> {
  const counts: Record<string, number> = {};

  // Get current user to determine organization
  const me = await getMe(client);
  const orgUri = me.current_organization;
  if (!orgUri) {
    throw new Error("Current user has no organization");
  }

  // Fetch memberships to build user list
  const memberships = await listMemberships(client, orgUri, options?.maxPages);
  counts.memberships = memberships.length;

  const userMap = new Map<string, UserRow>();
  for (const membership of memberships) {
    const userId = membership.user.uri.split("/").pop() || "";
    userMap.set(userId, {
      id: userId,
      email: membership.user.email,
      name: membership.user.name,
      role: membership.role,
      lastActive: membership.user.updated_at,
    });
  }

  // Fetch events to build usage data
  const events = await listEvents(client, orgUri, options?.maxPages);
  counts.events = events.length;

  const usageRows: UsageRow[] = events.map(event => {
    const userId = event.event_memberships[0]?.user.split("/").pop() || "";
    const user = userMap.get(userId);
    return {
      userId,
      email: user?.email || "",
      metric: "event_count",
      value: 1,
    };
  });

  return {
    users: Array.from(userMap.values()),
    usage: usageRows,
    counts,
  };
}
