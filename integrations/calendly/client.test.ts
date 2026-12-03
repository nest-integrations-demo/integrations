import { describe, it, expect, vi, beforeEach } from "vitest";
import { ApiClient, ApiError } from "./client.ts";

describe("ApiClient", () => {
  const token = "test-token";
  let client: ApiClient;
  let mockFetch: ReturnType<typeof vi.fn>;
  let mockSleep: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    mockSleep = vi.fn().mockImplementation(() => Promise.resolve());
    client = new ApiClient({
      token,
      fetch: mockFetch as unknown as typeof fetch,
      sleep: mockSleep,
      maxRetries: 1,
    });
  });

  it("should send correct auth header and accept header", async () => {
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({}), { status: 200 }));

    await client.get("/test");

    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.calendly.com/test",
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      }
    );
  });

  it("should handle pagination across two pages", async () => {
    mockFetch
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            collection: [{ id: 1 }, { id: 2 }],
            pagination: { next_page_token: "token2" },
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            collection: [{ id: 3 }],
            pagination: {},
          }),
          { status: 200 }
        )
      );

    const result = await client.paginate("/test");

    expect(result).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenNthCalledWith(
      1,
      "https://api.calendly.com/test",
      expect.any(Object)
    );
    expect(mockFetch).toHaveBeenNthCalledWith(
      2,
      "https://api.calendly.com/test?page_token=token2",
      expect.any(Object)
    );
  });

  it("should retry on 429 and succeed", async () => {
    mockFetch
      .mockResolvedValueOnce(
        new Response("Too Many Requests", {
          status: 429,
          headers: { "Retry-After": "1" },
        })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }));

    const result = await client.get("/test");

    expect(result).toEqual({ success: true });
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockSleep).toHaveBeenCalledWith(1000);
  });

  it("should throw ApiError on non-2xx status", async () => {
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Not Found" }), {
        status: 404,
        statusText: "Not Found",
      })
    );

    const failing = client.get("/test");
    await expect(failing).rejects.toThrow(ApiError);
    await expect(failing).rejects.toMatchObject({
      status: 404,
      message: "HTTP 404",
    });
  });
});
