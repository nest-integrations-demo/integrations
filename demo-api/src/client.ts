export type Item = { id: string; name: string };

export type Page = { items?: Item[]; next?: string | null };

export type FetchLike = (
  url: string,
  init?: { method?: string; headers?: Record<string, string> },
) => Promise<{ ok: boolean; status: number; json: () => Promise<Page> }>;

export type ClientOptions = {
  baseUrl: string;
  token: string;
  fetchImpl?: FetchLike;
  log?: (line: string) => void;
  retries?: number;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function listItems(options: ClientOptions): Promise<Item[] | undefined> {
  const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as FetchLike);
  const log = options.log ?? (() => undefined);
  const retries = options.retries ?? 2;
  const items: Item[] = [];
  let cursor: string | null = null;

  for (;;) {
    const url = new URL("/v1/items", options.baseUrl);
    if (cursor) url.searchParams.set("cursor", cursor);
    let response: Awaited<ReturnType<FetchLike>> | undefined;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      const started = Date.now();
      response = await fetchImpl(url.toString(), {
        method: "GET",
        headers: {
          Authorization: `Bearer ${options.token}`,
          Accept: "application/json",
        },
      });
      log(`GET /v1/items ${response.status} ${Date.now() - started}ms`);
      if (response.ok || (response.status !== 429 && response.status < 500)) break;
      await pause(50 * (attempt + 1));
    }
    if (!response?.ok) {
      throw new Error(`GET /v1/items failed with ${response?.status ?? "no response"}`);
    }
    const page = await response.json();
    const pageItems = page.items ?? [];
    if (pageItems.length === 0 && items.length === 0) return undefined;
    items.push(...pageItems);
    cursor = page.next ?? null;
    if (!cursor) break;
  }
  return items;
}
