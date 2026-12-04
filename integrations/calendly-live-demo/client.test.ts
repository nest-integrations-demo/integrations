import { describe, expect, it, vi } from "vitest";
import { ApiClient, ApiError } from "./client.ts";
import { readAll } from "./sync.ts";

function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

describe("ApiClient", () => {
  it("sends authentication and encodes query parameters", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      json({ ok: true })
    );
    const client = new ApiClient({ token: "test-token", fetch: mockFetch, maxRetries: 0 });
    await client.get("/test", { organization: "https://example.com/org/1" });

    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.calendly.com/test?organization=https%3A%2F%2Fexample.com%2Forg%2F1",
      {
        method: "GET",
        headers: { authorization: "Bearer test-token", accept: "application/json" },
        redirect: "manual"
      }
    );
  });

  it("follows a next link and collects both pages", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname !== "/organization_memberships") return json({}, 404);
      if (url.searchParams.get("page") === "2") {
        return json({ collection: [{ id: "second" }], pagination: { next_page_token: null } });
      }
      return json(
        { collection: [{ id: "first" }], pagination: { next_page_token: null } },
        200,
        { Link: '<https://api.calendly.com/organization_memberships?page=2>; rel="next"' }
      );
    });
    const client = new ApiClient({ token: "t", fetch: mockFetch, maxRetries: 0 });

    await expect(client.paginate<{ id: string }>("/organization_memberships")).resolves.toEqual([
      { id: "first" },
      { id: "second" }
    ]);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(String(mockFetch.mock.calls[1][0])).toBe(
      "https://api.calendly.com/organization_memberships?page=2"
    );
  });

  it("passes a cursor to the next request", async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.searchParams.get("page_token") === "next") {
        return json({ collection: [2], pagination: { next_page_token: null } });
      }
      return json({ collection: [1], pagination: { next_page_token: "next" } });
    });
    const client = new ApiClient({ token: "t", fetch: mockFetch, maxRetries: 0 });

    await expect(client.paginate<number>("/scheduled_events", { count: 20 })).resolves.toEqual([1, 2]);
    expect(String(mockFetch.mock.calls[1][0])).toBe(
      "https://api.calendly.com/scheduled_events?count=20&page_token=next"
    );
  });

  it("waits for the reset after a 429", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      json({ success: true })
    );
    mockFetch.mockResolvedValueOnce(json({ error: "rate limited" }, 429, {
      "X-RateLimit-Reset": "2"
    }));
    const sleep = vi.fn(async (_ms: number) => {});
    const client = new ApiClient({ token: "t", fetch: mockFetch, maxRetries: 1, sleep });

    await expect(client.get("/test")).resolves.toEqual({ success: true });
    expect(sleep).toHaveBeenCalledWith(2000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("throws parsed terminal errors without retrying", async () => {
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) =>
      json({ error: "not found" }, 404)
    );
    const client = new ApiClient({ token: "t", fetch: mockFetch, maxRetries: 3 });
    const failing = client.get("/test");

    await expect(failing).rejects.toThrow(ApiError);
    await expect(failing).rejects.toMatchObject({ status: 404, body: { error: "not found" } });
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it("does not log the token or query", async () => {
    const info = vi.fn();
    const logger = { info, warn: vi.fn(), error: vi.fn() };
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => json({}));
    const client = new ApiClient({ token: "secret", fetch: mockFetch, logger });

    await client.get("/test", { token: "secret" });
    expect(JSON.stringify(info.mock.calls)).not.toContain("secret");
    expect(info).toHaveBeenCalledWith("API request", expect.objectContaining({
      method: "GET", path: "/test", status: 200
    }));
  });

  it("falls back to visible user events when organization events are forbidden", async () => {
    const org = "https://api.calendly.com/organizations/org";
    const user1 = "https://api.calendly.com/users/one";
    const user2 = "https://api.calendly.com/users/two";
    const event = {
      uri: "https://api.calendly.com/scheduled_events/event",
      status: "active",
      start_time: "2024-03-01T15:00:00Z",
      end_time: "2024-03-01T15:30:00Z"
    };
    const mockFetch = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === "/users/me") {
        return json({ resource: { current_organization: org } });
      }
      if (url.pathname === "/organization_memberships") {
        return json({
          collection: [
            { user: { uri: user1, email: "one@example.com", name: "One" }, role: "user" },
            { user: { uri: user2, email: "two@example.com", name: "Two" }, role: "user" }
          ],
          pagination: { next_page_token: null }
        });
      }
      if (url.pathname === "/scheduled_events" && url.searchParams.get("user") === user1) {
        return json({ collection: [event], pagination: { next_page_token: null } });
      }
      return json({ error: "forbidden" }, 403);
    });
    const warn = vi.fn();
    const client = new ApiClient({
      token: "t",
      fetch: mockFetch,
      maxRetries: 0,
      logger: { info: vi.fn(), warn, error: vi.fn() }
    });

    const result = await readAll(client);
    expect(result.counts).toEqual({ currentUser: 1, memberships: 2, events: 1 });
    expect(result.users).toHaveLength(2);
    expect(result.usage).toHaveLength(3);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
