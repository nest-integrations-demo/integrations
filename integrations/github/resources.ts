import type { ApiClient } from "./client.ts";

export interface GitHubUser {
  id: number;
  login: string;
}

export interface OrgMembership {
  state: string;
  role: string;
  user: GitHubUser;
  organization: GitHubUser;
  url?: string;
  organization_url?: string;
}

export interface OrgMember extends GitHubUser {
  url?: string;
  html_url?: string;
  type?: string;
  site_admin?: boolean;
}

export interface UserMembership {
  state: string;
  role: string;
  user: GitHubUser;
  url?: string;
  organization_url?: string;
}

export interface OrgInvitation {
  id: number;
  role: string;
  email: string | null;
  login: string | null;
  inviter: GitHubUser;
  created_at: string;
  team_count: number;
  invitation_source: string;
}

export interface UserEvent {
  id: string;
  type: string;
  actor: GitHubUser;
  repo: { name: string };
  public: boolean;
  created_at: string;
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Invalid GitHub response object");
  }
  return value as Record<string, unknown>;
}

function string(value: unknown): void {
  if (typeof value !== "string") throw new Error("Invalid GitHub response string");
}

function number(value: unknown): void {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error("Invalid GitHub response number");
  }
}

function user(value: unknown): void {
  const item = object(value);
  number(item.id);
  string(item.login);
}

function membership(value: unknown, withOrganization: boolean): void {
  const item = object(value);
  string(item.state);
  string(item.role);
  user(item.user);
  if (withOrganization) user(item.organization);
}

function invitation(value: unknown): void {
  const item = object(value);
  number(item.id);
  string(item.role);
  if (item.email !== null) string(item.email);
  if (item.login !== null) string(item.login);
  user(item.inviter);
  string(item.created_at);
  number(item.team_count);
  string(item.invitation_source);
}

function event(value: unknown): void {
  const item = object(value);
  string(item.id);
  string(item.type);
  user(item.actor);
  string(object(item.repo).name);
  string(item.created_at);
  if (typeof item.public !== "boolean") throw new Error("Invalid GitHub event visibility");
}

function segment(value: string): string {
  if (!value || value === "." || value === "..") throw new Error("Invalid path value");
  return encodeURIComponent(value);
}

export async function getCurrentUserOrgMemberships(
  client: ApiClient,
  maxPages?: number
): Promise<OrgMembership[]> {
  const items = await client.paginate<OrgMembership>(
    "/user/memberships/orgs", { per_page: 100 }, maxPages
  );
  items.forEach(item => membership(item, true));
  return items;
}

export async function getOrgMembers(
  client: ApiClient,
  org: string,
  maxPages?: number
): Promise<OrgMember[]> {
  const items = await client.paginate<OrgMember>(
    `/orgs/${segment(org)}/members`, { per_page: 100 }, maxPages
  );
  items.forEach(user);
  return items;
}

export async function getUserMembership(
  client: ApiClient,
  org: string,
  username: string
): Promise<UserMembership> {
  const item = await client.get<UserMembership>(
    `/orgs/${segment(org)}/memberships/${segment(username)}`
  );
  membership(item, false);
  return item;
}

export async function getOrgInvitations(
  client: ApiClient,
  org: string,
  maxPages?: number
): Promise<OrgInvitation[]> {
  const items = await client.paginate<OrgInvitation>(
    `/orgs/${segment(org)}/invitations`, { per_page: 100 }, maxPages
  );
  items.forEach(invitation);
  return items;
}

export async function getUserEvents(
  client: ApiClient,
  org: string,
  username: string,
  maxPages?: number
): Promise<UserEvent[]> {
  const items = await client.paginate<UserEvent>(
    `/users/${segment(username)}/events/orgs/${segment(org)}`,
    { per_page: 100 },
    maxPages
  );
  items.forEach(event);
  return items;
}
