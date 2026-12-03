import type { ApiClient } from "./client.ts";

// Response interfaces
export interface UserProfile {
  uri: string;
  name: string;
  slug: string;
  email: string;
  scheduling_url: string;
  timezone: string;
  current_organization: string;
  locale: string;
}

export interface OrganizationMembership {
  uri: string;
  role: "owner" | "admin" | "user";
  user: {
    uri: string;
    name: string;
    slug: string;
    email: string;
    scheduling_url: string;
    timezone: string;
  };
  organization: string;
  created_at: string;
  updated_at: string;
}

export interface ScheduledEvent {
  uri: string;
  name: string;
  status: "active" | "canceled";
  start_time: string;
  end_time: string;
  event_type: string;
  created_at: string;
  updated_at: string;
}

export interface PaginatedResponse<T> {
  collection: T[];
  pagination?: {
    count: number;
    next_page: string | null;
    previous_page: string | null;
    next_page_token: string | null;
    previous_page_token: string | null;
  };
}

// Endpoint functions
export async function getCurrentUser(client: ApiClient): Promise<UserProfile> {
  const response = await client.get<{ resource: UserProfile }>("/users/me");
  return response.resource;
}

export async function getOrganizationMembers(
  client: ApiClient,
  organizationUri: string,
  maxPages?: number
): Promise<OrganizationMembership[]> {
  return client.paginate<OrganizationMembership>(
    "/organization_memberships",
    { organization: organizationUri },
    maxPages
  );
}

export async function getScheduledEvents(
  client: ApiClient,
  organizationUri: string,
  maxPages?: number
): Promise<ScheduledEvent[]> {
  return client.paginate<ScheduledEvent>(
    "/scheduled_events",
    { organization: organizationUri },
    maxPages
  );
}
