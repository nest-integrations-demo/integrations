import { describe, expect, it, vi } from "vitest";
import { ApiClient, ApiError } from "./client.ts";
import { readAll } from "./sync.ts";

function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(body), { status, headers });
}

function makeLogger() {
  return { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
}

describe("ApiClient", () => {
  it("sends the documented headers", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ ok: true }));
    const logger = makeLogger();
    const client = new ApiClient({
      token: "test-token",
      fetch: fetchMock as unknown as typeof fetch,
      logger,
      maxRetries: 0
    });

    await expect(client.get("/user/memberships/orgs")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith("https://api.github.com/user/memberships/orgs", {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json, application/json",
        Authorization: "Bearer test-token",
        "X-GitHub-Api-Version": "2026-03-10"
      },
      redirect: "manual"
    });
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain("test-token");
  });

  it("follows a next link even when the first page is short", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json([{ id: 1 }, { id: 2 }], 200, {
        Link: '<https://api.github.com/test?per_page=100&page=2>; rel="next"'
      }))
      .mockResolvedValueOnce(json([{ id: 3 }]));
    const client = new ApiClient({
      token: "test-token",
      fetch: fetchMock as unknown as typeof fetch,
      logger: makeLogger(),
      maxRetries: 0
    });

    await expect(client.paginate("/test", { per_page: 100 }, 2)).resolves.toEqual([
      { id: 1 }, { id: 2 }, { id: 3 }
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.github.com/test?per_page=100&page=2",
      expect.objectContaining({ method: "GET" })
    );
  });

  it("retries a 429 using the retry header", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json({ message: "limited" }, 429, { "Retry-After": "1" }))
      .mockResolvedValueOnce(json({ ok: true }));
    const sleep = vi.fn(async (_ms: number) => {});
    const client = new ApiClient({
      token: "test-token",
      fetch: fetchMock as unknown as typeof fetch,
      logger: makeLogger(),
      maxRetries: 1,
      sleep
    });

    await expect(client.get("/test")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("throws a parsed ApiError without retrying a 404", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ message: "not found" }, 404));
    const client = new ApiClient({
      token: "test-token",
      fetch: fetchMock as unknown as typeof fetch,
      logger: makeLogger(),
      maxRetries: 3,
      sleep: async () => {}
    });

    const failing = client.get("/test");
    await expect(failing).rejects.toThrow(ApiError);
    await expect(failing).rejects.toMatchObject({
      status: 404,
      body: { message: "not found" }
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a next link on another origin", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json([{ id: 1 }], 200, {
      Link: '<https://example.com/test?page=2>; rel="next"'
    }));
    const client = new ApiClient({
      token: "test-token",
      fetch: fetchMock as unknown as typeof fetch,
      logger: makeLogger(),
      maxRetries: 0
    });

    await expect(client.paginate("/test")).rejects.toThrow("configured origin");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed list responses", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(json({ items: [] }));
    const client = new ApiClient({
      token: "test-token",
      fetch: fetchMock as unknown as typeof fetch,
      logger: makeLogger(),
      maxRetries: 0
    });

    await expect(client.paginate("/test")).rejects.toThrow("Expected an array");
  });

  it("continues when one member's events are unavailable", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(json([{
        state: "active", role: "admin",
        user: { id: 1, login: "alice" },
        organization: { id: 10, login: "acme" }
      }]))
      .mockResolvedValueOnce(json([{ id: 1, login: "alice" }]))
      .mockResolvedValueOnce(json({
        state: "active", role: "admin", user: { id: 1, login: "alice" }
      }))
      .mockResolvedValueOnce(json({ message: "forbidden" }, 403));
    const logger = makeLogger();
    const client = new ApiClient({
      token: "test-token",
      fetch: fetchMock as unknown as typeof fetch,
      logger,
      maxRetries: 0
    });

    const result = await readAll(client);
    expect(result.users).toEqual([{
      id: "1", email: "", name: "alice", role: "admin", lastActive: null
    }]);
    expect(result.usage).toEqual([]);
    expect(result.counts.events).toBe(0);
    expect(result.counts.unavailableEventFeeds).toBe(1);
    expect(logger.warn).toHaveBeenCalledWith(
      "Member events are not visible", { status: 403 }
    );
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
