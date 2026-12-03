export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown) {
    super(`HTTP ${status}`);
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
    this.baseUrl = new URL(options.baseUrl ?? "https://api.github.com");
    if (
      !["http:", "https:"].includes(this.baseUrl.protocol) ||
      this.baseUrl.username ||
      this.baseUrl.password
    ) {
      throw new Error("Invalid base URL");
    }
    this.fetchImpl = options.fetch ?? fetch;
    this.logger = options.logger ?? console;
    this.maxRetries = options.maxRetries ?? 3;
    if (!Number.isInteger(this.maxRetries) || this.maxRetries < 0) {
      throw new Error("maxRetries must be a nonnegative integer");
    }
    this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.logger.warn(message, meta);
  }

  async get<T>(path: string, query?: Query): Promise<T> {
    return (await this.request<T>(this.buildUrl(path, query))).body;
  }

  async paginate<T>(path: string, query?: Query, maxPages?: number): Promise<T[]> {
    if (maxPages !== undefined && (!Number.isInteger(maxPages) || maxPages < 0)) {
      throw new Error("maxPages must be a nonnegative integer");
    }

    let url = this.buildUrl(path, query);
    const pageSize = Number(url.searchParams.get("per_page") ?? 30);
    const startPage = Number(url.searchParams.get("page") ?? 1);
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw new Error("per_page must be an integer between 1 and 100");
    }
    if (!Number.isSafeInteger(startPage) || startPage < 1) {
      throw new Error("page must be a positive integer");
    }
    url.searchParams.set("page", String(startPage));
    const initialPath = url.pathname;
    const visited = new Set<string>();
    const items: T[] = [];
    let pages = 0;

    while (maxPages === undefined || pages < maxPages) {
      if (visited.has(url.toString())) throw new Error("Repeated pagination URL");
      visited.add(url.toString());

      const result = await this.request<unknown>(url);
      if (!Array.isArray(result.body)) throw new Error("Expected an array response");
      const batch = result.body as T[];
      items.push(...batch);
      pages++;

      const next = this.nextLink(result.response.headers.get("link"));
      if (next !== undefined) {
        const nextUrl = this.buildUrl(new URL(next, url).toString());
        if (nextUrl.pathname !== initialPath) {
          throw new Error("Pagination link changed the request path");
        }
        url = nextUrl;
      } else {
        if (batch.length === 0 || batch.length < pageSize) return items;
        const page = Number(url.searchParams.get("page") ?? 1);
        if (!Number.isSafeInteger(page) || page < 1 || page === Number.MAX_SAFE_INTEGER) {
          throw new Error("Invalid pagination page");
        }
        url = new URL(url);
        url.searchParams.set("page", String(page + 1));
      }
    }

    this.warn("Pagination stopped at the page limit");
    return items;
  }

  private buildUrl(path: string, query?: Query): URL {
    const url = new URL(path, this.baseUrl);
    if (url.origin !== this.baseUrl.origin || url.username || url.password) {
      throw new Error("URL must be on the configured origin");
    }
    url.hash = "";
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    return url;
  }

  private nextLink(header: string | null): string | undefined {
    if (!header) return undefined;
    for (const part of header.split(",")) {
      const match = part.match(/^\s*<([^>]+)>(.*)$/);
      if (match && /;\s*rel\s*=\s*(?:"[^"]*\bnext\b[^"]*"|next\b)/i.test(match[2])) {
        return match[1];
      }
    }
    return undefined;
  }

  private async request<T>(url: URL): Promise<{ body: T; response: Response }> {
    const headers = {
      Accept: "application/vnd.github+json, application/json",
      Authorization: `Bearer ${this.token}`,
      "X-GitHub-Api-Version": "2026-03-10"
    };
    let logPath = url.pathname;
    if (this.token) {
      logPath = logPath.split(this.token).join("[redacted]");
      logPath = logPath.split(encodeURIComponent(this.token)).join("[redacted]");
    }

    for (let attempt = 0; ; attempt++) {
      const started = Date.now();
      let response: Response;
      try {
        response = await this.fetchImpl(url.toString(), {
          method: "GET",
          headers,
          redirect: "manual"
        });
      } catch (error) {
        this.logger.info("API request", {
          method: "GET", path: logPath, status: null, ms: Date.now() - started
        });
        if (error instanceof ApiError || attempt >= this.maxRetries) throw error;
        await this.sleep(500 * 2 ** attempt);
        continue;
      }

      this.logger.info("API request", {
        method: "GET", path: logPath, status: response.status, ms: Date.now() - started
      });
      if (response.ok) return { body: await response.json() as T, response };

      if (
        (response.status === 429 || (response.status >= 500 && response.status < 600)) &&
        attempt < this.maxRetries
      ) {
        let delay = 500 * 2 ** attempt;
        if (response.status === 429) {
          const retryAfter = response.headers.get("retry-after");
          if (retryAfter !== null && /^\s*\d+(?:\.\d+)?\s*$/.test(retryAfter)) {
            const milliseconds = Number(retryAfter) * 1000;
            if (Number.isFinite(milliseconds)) delay = milliseconds;
          }
        }
        await this.sleep(delay);
        continue;
      }

      const text = await response.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        // Preserve non-JSON error bodies.
      }
      throw new ApiError(response.status, body);
    }
  }
}
