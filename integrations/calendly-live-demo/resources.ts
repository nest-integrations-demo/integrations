import type { ApiClient } from "./client.ts";

export interface Pagination {
  count: number;
  next_page: string | null;
  previous_page: string | null;
  next_page_token: string | null;
  previous_page_token: string | null;
}

export interface User {
  uri: string;
  name: string;
  email: string;
  current_organization: string;
  slug?: string;
  locale?: string;
  timezone?: string;
  scheduling_url?: string;
}

export interface UserResponse {
  resource: User;
}

export interface MembershipCollectionItem {
  uri: string;
  role: string;
  user: {
    uri: string;
    name: string;
    email: string;
    timezone?: string;
  };
  organization: string;
  created_at?: string;
  updated_at?: string;
}

export interface MembershipResponse {
  collection: MembershipCollectionItem[];
  pagination: Pagination;
}

export interface ScheduledEventCollectionItem {
  uri: string;
  name: string;
  status: string;
  start_time: string;
  end_time: string;
  created_at?: string;
  updated_at?: string;
  event_type?: string;
}

export interface ScheduledEventResponse {
  collection: ScheduledEventCollectionItem[];
  pagination: Pagination;
}

export function getCurrentUser(client: ApiClient): Promise<UserResponse> {
  return client.get<UserResponse>("/users/me");
}

export function listOrganizationMemberships(
  client: ApiClient,
  organizationUri: string,
  maxPages?: number
): Promise<MembershipCollectionItem[]> {
  return client.paginate<MembershipCollectionItem>(
    "/organization_memberships",
    { organization: organizationUri, count: 20 },
    maxPages
  );
}

export function listScheduledEvents(
  client: ApiClient,
  organizationUri: string,
  maxPages?: number
): Promise<ScheduledEventCollectionItem[]> {
  return client.paginate<ScheduledEventCollectionItem>(
    "/scheduled_events",
    { organization: organizationUri, count: 20 },
    maxPages
  );
}

export function listUserScheduledEvents(
  client: ApiClient,
  userUri: string,
  maxPages?: number
): Promise<ScheduledEventCollectionItem[]> {
  return client.paginate<ScheduledEventCollectionItem>(
    "/scheduled_events",
    { user: userUri, count: 20 },
    maxPages
  );
}
