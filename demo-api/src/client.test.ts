import { listItems } from "./client.js";

async function itemsEmpty() {
  const rows = await listItems({
    baseUrl: "https://api.demo.nest",
    token: "sample-token",
    retries: 0,
    log: (line) => console.log(line),
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ items: [], next: null }),
    }),
  });
  if (!Array.isArray(rows) || rows.length !== 0) {
    throw new Error("Case items-empty failed: the client dropped an empty list");
  }
  console.log("items-empty passed");
}

itemsEmpty().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
