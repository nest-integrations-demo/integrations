import { describe, expect, it, vi } from "vitest";
import { ApiClient, ApiError } from "./client.ts";
import { getAuthenticatedUser } from "./resources.ts";
import { readAll } from "./sync.ts";

const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn()
};

describe("ApiClient", () => {
  it("sends authentication and version headers", async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ login: "octocat", id: 1 }), {
        headers: { "Content-Type": "application/json" }
      })
    );
    const client = new ApiClient({ token: "test-token", fetch: fakeFetch, logger, maxRetries: 0 });

    await expect(client.get("/user")).resolves.toEqual({ login: "octocat", id: 1 });
    expect(fakeFetch).toHaveBeenCalledWith("https://api.github.com/user", {
      method: "GET",
      headers: {
        Authorization: "Bearer test-token",
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2026-03-10"
      },
      redirect: "manual"
    });
  });

  it("follows a next link and returns both pages in order", async () => {
    const fakeFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 1, login: "user1" }]), {
          headers: {
            Link: '<https://api.github.com/users?per_page=100&page=2>; rel="next"',
            "Content-Type": "application/json"
          }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ id: 2, login: "user2" }]), {
          headers: { "Content-Type": "application/json" }
        })
      );
    const client = new ApiClient({ token: "test-token", fetch: fakeFetch, logger, maxRetries: 0 });

    await expect(client.paginate("/users")).resolves.toEqual([
      { id: 1, login: "user1" },
      { id: 2, login: "user2" }
    ]);
    expect(fakeFetch).toHaveBeenCalledTimes(2);
    expect(fakeFetch.mock.calls[1][0]).toBe("https://api.github.com/users?per_page=100&page=2");
  });

  it("retries a 429 using the retry delay", async () => {
    const fakeFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("", { status: 429, headers: { "Retry-After": "1" } })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 1, login: "octocat" }), {
          headers: { "Content-Type": "application/json" }
        })
      );
    const sleep = vi.fn().mockResolvedValue(undefined);
    const client = new ApiClient({
      token: "test-token",
      fetch: fakeFetch,
      logger,
      maxRetries: 1,
      sleep
    });

    await expect(client.get("/user")).resolves.toEqual({ id: 1, login: "octocat" });
    expect(fakeFetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it("throws an ApiError without retrying a 404", async () => {
    const fakeFetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Not Found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" }
      })
    );
    const client = new ApiClient({ token: "test-token", fetch: fakeFetch, logger, maxRetries: 3 });
    const failing = client.get("/user/123");
    await expect(failing).rejects.toThrow(ApiError);
    await expect(failing).rejects.toMatchObject({
      status: 404,
      body: { message: "Not Found" }
    });
    expect(fakeFetch).toHaveBeenCalledTimes(1);
  });

  it("validates the authenticated user response", async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ login: "octocat" }), {
        headers: { "Content-Type": "application/json" }
      })
    );
    const client = new ApiClient({ token: "test-token", fetch: fakeFetch, logger, maxRetries: 0 });
    await expect(getAuthenticatedUser(client)).rejects.toThrow(TypeError);
  });

  it("maps users correctly in readAll", async () => {
    const fakeFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ login: "current", id: 100, name: "Current User" }), {
          headers: { "Content-Type": "application/json" }
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { login: "current", id: 100 },
            { login: "member", id: 101, name: "Org Member" }
          ]),
          {
            headers: { "Content-Type": "application/json" }
          }
        )
      );

    const client = new ApiClient({ token: "test-token", fetch: fakeFetch, logger, maxRetries: 0 });

    await expect(readAll(client)).resolves.toEqual({
      users: [
        {
          id: "100",
          email: "",
          name: "Current User",
          role: "owner",
          lastActive: null
        },
        {
          id: "101",
          email: "",
          name: "Org Member",
          role: "member",
          lastActive: null
        }
      ],
      usage: [],
      counts: { currentUser: 1, organizationMembersAvailable: 2, usageAvailable: 0 }
    });
    expect(fakeFetch).toHaveBeenCalledTimes(2);
  });
});
