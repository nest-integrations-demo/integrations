export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(`API request failed with status ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

export interface ClientOptions {
  token: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  logger?: Logger;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

type Query = Record<string, string | number | undefined>;

export class ApiClient {
  private readonly token: string;
  private readonly baseUrl: URL;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: Logger;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: ClientOptions) {
    this.token = options.token;
    this.baseUrl = new URL(options.baseUrl ?? "https://api.calendly.com");
    if (
      !["http:", "https:"].includes(this.baseUrl.protocol) ||
      this.baseUrl.username ||
      this.baseUrl.password
    ) {
      throw new Error("Invalid API base URL");
    }
    this.fetchImpl = options.fetch ?? fetch;
    this.logger = options.logger ?? console;
    this.maxRetries = options.maxRetries ?? 3;
    if (!Number.isInteger(this.maxRetries) || this.maxRetries < 0) {
      throw new Error("maxRetries must be a nonnegative integer");
    }
    this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  }

  async get<T>(path: string, query?: Query): Promise<T> {
    return (await this.request<T>(this.buildUrl(path, query))).body;
  }

  async paginate<T>(path: string, query?: Query, maxPages?: number): Promise<T[]> {
    if (maxPages !== undefined && (!Number.isInteger(maxPages) || maxPages < 1)) {
      throw new Error("maxPages must be a positive integer");
    }

    const items: T[] = [];
    const visited = new Set<string>();
    const cursors = new Set<string>();
    let url = this.buildUrl(path, query);
    const initialCursor = url.searchParams.get("page_token");
    if (initialCursor) cursors.add(initialCursor);

    for (let page = 0; maxPages === undefined || page < maxPages; page++) {
      const address = url.toString();
      if (visited.has(address)) throw new Error("Repeated pagination URL");
      visited.add(address);

      const result = await this.request<unknown>(url);
      let collection: unknown;
      let cursor: unknown;
      if (Array.isArray(result.body)) {
        collection = result.body;
      } else if (result.body !== null && typeof result.body === "object") {
        const body = result.body as Record<string, unknown>;
        collection = body.collection;
        if (body.pagination !== null && typeof body.pagination === "object") {
          cursor = (body.pagination as Record<string, unknown>).next_page_token;
        }
      }
      if (!Array.isArray(collection)) throw new Error("Invalid list response");
      items.push(...(collection as T[]));

      const link = result.headers?.get("link") ?? result.headers?.get("Link");
      const nextLink = link ? this.findNextLink(link) : undefined;
      if (nextLink) {
        const nextUrl = this.buildUrl(new URL(nextLink, url).toString());
        const nextCursor = nextUrl.searchParams.get("page_token");
        if (nextCursor) {
          if (cursors.has(nextCursor)) throw new Error("Repeated pagination cursor");
          cursors.add(nextCursor);
        }
        url = nextUrl;
        continue;
      }

      if (cursor === undefined || cursor === null || cursor === "") break;
      if (typeof cursor !== "string") throw new Error("Invalid pagination cursor");
      if (cursors.has(cursor)) throw new Error("Repeated pagination cursor");
      cursors.add(cursor);
      url = new URL(url);
      url.searchParams.set("page_token", cursor);
    }

    return items;
  }

  warnUsageUnavailable(status: number): void {
    this.logger.warn("Scheduled event data is not available to this token", { status });
  }

  private buildUrl(path: string, query?: Query): URL {
    const url = new URL(path, this.baseUrl);
    if (url.origin !== this.baseUrl.origin || url.username || url.password) {
      throw new Error("API URL must use the configured origin");
    }
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url;
  }

  private findNextLink(header: string): string | undefined {
    for (const part of header.split(",")) {
      const target = part.match(/<([^>]+)>/);
      const rel = part.match(/;\s*rel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^;\s,]+))/i);
      const relations = (rel?.[1] ?? rel?.[2] ?? rel?.[3] ?? "").split(/\s+/);
      if (target && relations.some(value => value.toLowerCase() === "next")) {
        return target[1];
      }
    }
    return undefined;
  }

  private async request<T>(url: URL): Promise<{ body: T; headers: Headers }> {
    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      let response: Response;
      try {
        response = await this.fetchImpl(url.toString(), {
          method: "GET",
          headers: {
            authorization: `Bearer ${this.token}`,
            accept: "application/json"
          },
          redirect: "manual"
        });
      } catch (error) {
        this.logRequest(url, null, Date.now() - started);
        if (error instanceof ApiError || attempt >= this.maxRetries) throw error;
        await this.sleep(500 * 2 ** attempt);
        continue;
      }

      this.logRequest(url, response.status, Date.now() - started);
      if (response.ok) {
        return { body: await response.json() as T, headers: response.headers };
      }

      const body: unknown = await response.json().catch(() => null);
      const error = new ApiError(response.status, body);
      const retryable = response.status === 429 ||
        (response.status >= 500 && response.status < 600);
      if (!retryable || attempt >= this.maxRetries) throw error;

      let delay = 500 * 2 ** attempt;
      if (response.status === 429) {
        const reset = response.headers?.get("X-RateLimit-Reset");
        if (reset != null && /^\d+(?:\.\d+)?$/.test(reset.trim())) {
          const milliseconds = Number(reset) * 1000;
          if (Number.isFinite(milliseconds)) delay = milliseconds;
        }
      }
      await this.sleep(delay);
    }
  }

  private logRequest(url: URL, status: number | null, ms: number): void {
    let path = url.pathname;
    if (this.token) {
      path = path.split(this.token).join("[redacted]");
      path = path.split(encodeURIComponent(this.token)).join("[redacted]");
    }
    this.logger.info("API request", { method: "GET", path, status, ms });
  }
}
