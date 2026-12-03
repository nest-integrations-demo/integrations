import { describe, it, expect, vi } from "vitest";
import { ApiClient, ApiError } from "./client.ts";

describe("ApiClient", () => {
  it("should send correct auth header and accept header", async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ resource: {} })
    });
    
    const client = new ApiClient({
      token: "test-token",
      fetch: mockFetch,
      maxRetries: 0
    });
    
    await client.get("/users/me");
    
    expect(mockFetch).toHaveBeenCalledWith(
      "https://api.calendly.com/users/me",
      {
        method: "GET",
        headers: {
          authorization: "Bearer test-token",
          accept: "application/json"
        }
      }
    );
  });

  it("should handle pagination correctly with cursor", async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          collection: [{ id: 1 }, { id: 2 }],
          pagination: {
            next_page_token: "token2"
          }
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({
          collection: [{ id: 3 }],
          pagination: {
            next_page_token: null
          }
        })
      });
    
    const client = new ApiClient({
      token: "test-token",
      fetch: mockFetch,
      maxRetries: 0
    });
    
    const result = await client.paginate("/organization_memberships", { organization: "org123" });
    
    expect(result).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch).toHaveBeenNthCalledWith(1, 
      "https://api.calendly.com/organization_memberships?organization=org123&count=20", 
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          authorization: "Bearer test-token",
          accept: "application/json"
        })
      })
    );
    expect(mockFetch).toHaveBeenNthCalledWith(2, 
      "https://api.calendly.com/organization_memberships?organization=org123&count=20&page_token=token2", 
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          authorization: "Bearer test-token",
          accept: "application/json"
        })
      })
    );
  });

  it("should retry on 429 and succeed", async () => {
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Map([["Retry-After", "1"]]),
        json: () => Promise.resolve({ error: "rate limited" })
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ resource: { id: "test" } })
      });
    
    const client = new ApiClient({
      token: "test-token",
      fetch: mockFetch,
      maxRetries: 1,
      sleep: vi.fn()
    });
    
    const result = await client.get("/users/me");
    
    expect(result).toEqual({ resource: { id: "test" } });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it("should throw ApiError on 403", async () => {
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 403,
      json: () => Promise.resolve({ error: "forbidden" })
    });
    
    const client = new ApiClient({
      token: "test-token",
      fetch: mockFetch,
      maxRetries: 0
    });
    
    const failing = client.get("/users/me");
    
    await expect(failing).rejects.toThrow(ApiError);
    await expect(failing).rejects.toMatchObject({ status: 403 });
  });
});
