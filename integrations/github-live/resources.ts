import type { ApiClient } from "./client.ts";

export interface User {
  id: number;
  login: string;
  url?: string;
  name?: string | null;
  email?: string | null;
  type?: string;
  site_admin?: boolean;
  public_repos?: number;
  followers?: number;
  following?: number;
  two_factor_authentication?: boolean;
  company?: string | null;
  blog?: string | null;
  plan?: Record<string, unknown>;
  total_private_repos?: number;
  owned_private_repos?: number;
}

function validateUser(value: unknown): User {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "number" ||
    !Number.isSafeInteger(value.id) ||
    value.id < 1 ||
    !("login" in value) ||
    typeof value.login !== "string" ||
    value.login.length === 0
  ) {
    throw new TypeError("User response must have a numeric ID and string login");
  }
  return value as User;
}

export async function getAuthenticatedUser(client: ApiClient): Promise<User> {
  return validateUser(await client.get<unknown>("/user"));
}

export async function getAllUsers(
  client: ApiClient,
  since?: number,
  maxPages?: number
): Promise<User[]> {
  if (since !== undefined && (!Number.isSafeInteger(since) || since < 0)) {
    throw new TypeError("since must be a nonnegative integer");
  }
  const users = await client.paginate<unknown>("/users", { since }, maxPages);
  return users.map(validateUser);
}

export async function getUserByLogin(client: ApiClient, login: string): Promise<User> {
  if (!/^[A-Za-z0-9-]+$/.test(login)) throw new TypeError("Invalid GitHub login");
  return validateUser(await client.get<unknown>(`/users/${encodeURIComponent(login)}`));
}

export async function getUserById(client: ApiClient, id: number): Promise<User> {
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new TypeError("ID must be a positive safe integer");
  }
  return validateUser(await client.get<unknown>(`/user/${id}`));
}
