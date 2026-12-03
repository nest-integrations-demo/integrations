import type { ApiClient } from "./client.ts";

export interface UserResource {
  uri: string;
  name: string;
  slug: string;
  email: string;
  scheduling_url: string;
  timezone: string;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
  current_organization: string;
  resource_type: string;
  locale: string;
  time_notation: string;
}

export interface MembershipResource {
  uri: string;
  role: string;
  user: {
    uri: string;
    name: string;
    slug: string;
    email: string;
    scheduling_url: string;
    timezone: string;
    avatar_url: string | null;
    locale: string;
    created_at: string;
    updated_at: string;
  };
  organization: string;
  updated_at: string;
  created_at: string;
}

export interface EventResource {
  uri: string;
  name: string;
  status: string;
  start_time: string;
  end_time: string;
  event_type: string;
  location: Record<string, unknown>;
  invitees_counter: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  event_memberships: Array<{ user: string }>;
  event_guests: unknown[];
  meeting_notes_plain: string | null;
  meeting_notes_html: string | null;
}

export async function getMe(client: ApiClient): Promise<UserResource> {
  const response = await client.get<{ resource: UserResource }>("/users/me");
  return response.resource;
}

export async function listMemberships(
  client: ApiClient,
  organizationUri: string,
  maxPages?: number
): Promise<MembershipResource[]> {
  return await client.paginate<MembershipResource>(
    "/organization_memberships",
    { organization: organizationUri },
    maxPages
  );
}

export async function listEvents(
  client: ApiClient,
  organizationUri: string,
  maxPages?: number
): Promise<EventResource[]> {
  return await client.paginate<EventResource>(
    "/scheduled_events",
    { organization: organizationUri },
    maxPages
  );
}
