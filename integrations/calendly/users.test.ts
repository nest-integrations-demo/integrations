import { describe, it, expect, vi } from "vitest";
import { listUsers, listMemberships } from "./users.ts";

describe("users", () => {
  it("reads the signed-in user with GET", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ resource: { uri: "https://api.calendly.com/users/abc", name: "Ada" } }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchImpl);
    const me = await listUsers("token");
    expect(me).toMatchObject({ resource: { name: "Ada" } });
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://api.calendly.com/users/me",
      expect.objectContaining({ method: "GET" }),
    );
    vi.unstubAllGlobals();
  });

  it("lists organization memberships with GET", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ collection: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchImpl);
    const rows = await listMemberships("token");
    expect(rows).toEqual({ collection: [] });
    vi.unstubAllGlobals();
  });
});
