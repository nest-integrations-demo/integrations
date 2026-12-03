import type { ApiClient } from "./client.ts";
import { getAuthenticatedUser, getAllUsers } from "./resources.ts";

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
): Promise<{ users: UserRow[]; usage: UsageRow[]; counts: Record<string, number> }> {
  const currentUser = await getAuthenticatedUser(client);
  const allUsers = await getAllUsers(client, undefined, options?.maxPages);

  const users: UserRow[] = [
    {
      id: String(currentUser.id),
      email: currentUser.email ?? "",
      name: currentUser.name ?? currentUser.login,
      role: "owner",
      lastActive: null
    },
    ...allUsers
      .filter(user => user.id !== currentUser.id)
      .map(user => ({
        id: String(user.id),
        email: user.email ?? "",
        name: user.name ?? user.login,
        role: "member",
        lastActive: null
      }))
  ];

  return {
    users,
    usage: [],
    counts: {
      currentUser: 1,
      organizationMembersAvailable: allUsers.length,
      usageAvailable: 0
    }
  };
}
