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
  private readonly base: URL;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: Logger;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: ClientOptions) {
    const base = new URL(options.baseUrl ?? "https://api.github.com");
    if (
      base.protocol !== "https:" ||
      base.username !== "" ||
      base.password !== "" ||
      base.search !== "" ||
      base.hash !== ""
    ) {
      throw new TypeError("Invalid base URL");
    }

    this.token = options.token;
    this.base = base;
    this.fetchImpl = options.fetch ?? fetch;
    this.logger = options.logger ?? console;
    this.maxRetries = options.maxRetries ?? 3;
    this.sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  }

  async get<T>(path: string, query?: Query): Promise<T> {
    const result = await this.request<T>(this.buildUrl(path, query));
    return result.data;
  }

  async paginate<T>(path: string, query?: Query, maxPages?: number): Promise<T[]> {
    if (maxPages !== undefined && (!Number.isSafeInteger(maxPages) || maxPages < 1)) {
      throw new TypeError("maxPages must be a positive integer");
    }

    const initial = this.buildUrl(path, query);
    if (!initial.searchParams.has("per_page")) initial.searchParams.set("per_page", "100");
    const pageSize = Number(initial.searchParams.get("per_page"));
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      throw new TypeError("per_page must be an integer from 1 to 100");
    }

    const expectedPath = initial.pathname;
    const seenUrls = new Set<string>();
    const seenCursors = new Set<string>();
    const initialCursor = initial.searchParams.get("since");
    if (initialCursor !== null) seenCursors.add(initialCursor);
    const items: T[] = [];
    let next: URL | null = initial;

    for (let pages = 0; next !== null && pages < (maxPages ?? Infinity); pages++) {
      const current: URL = next;
      const key = current.toString();
      if (seenUrls.has(key)) break;
      seenUrls.add(key);

      const result = await this.request<unknown>(current);
      if (!Array.isArray(result.data)) throw new TypeError("Expected an array response");
      items.push(...(result.data as T[]));

      const link = this.nextLink(result.response.headers.get("link"));
      if (link !== null) {
        const candidate = new URL(link, current);
        if (candidate.origin !== this.base.origin) {
          throw new TypeError("Next link must use the same origin");
        }
        if (candidate.pathname !== expectedPath) {
          throw new TypeError("Next link must use the same path");
        }
        const cursor = candidate.searchParams.get("since");
        if (cursor !== null) {
          if (seenCursors.has(cursor)) break;
          seenCursors.add(cursor);
        }
        next = candidate;
      } else if (result.data.length < pageSize) {
        next = null;
      } else {
        const pageText = current.searchParams.get("page") ?? "1";
        const page = Number(pageText);
        if (!Number.isSafeInteger(page) || page < 1 || page >= Number.MAX_SAFE_INTEGER) {
          throw new TypeError("Invalid page number");
        }
        next = new URL(current);
        next.searchParams.set("page", String(page + 1));
      }
    }
    return items;
  }

  private buildUrl(path: string, query?: Query): URL {
    const url = new URL(path, this.base);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) url.searchParams.set(key, String(value));
      }
    }
    return url;
  }

  private async request<T>(url: URL): Promise<{ data: T; response: Response }> {
    const headers = {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2026-03-10"
    };

    for (let attempt = 0; ; attempt++) {
      const start = Date.now();
      let response: Response;
      try {
        response = await this.fetchImpl(url.toString(), {
          method: "GET",
          headers,
          redirect: "manual"
        });
      } catch (error) {
        this.logger.warn("Request failed", {
          method: "GET",
          path: url.pathname,
          status: null,
          ms: Date.now() - start
        });
        if (error instanceof ApiError || attempt >= this.maxRetries) throw error;
        await this.wait(500 * 2 ** attempt);
        continue;
      }

      this.logger.info("Request completed", {
        method: "GET",
        path: url.pathname,
        status: response.status,
        ms: Date.now() - start
      });

      if (response.ok) {
        const data: unknown = response.status === 204 ? undefined : await response.json();
        return { data: data as T, response };
      }

      const text = await response.text();
      let body: unknown = null;
      if (text !== "") {
        try {
          body = JSON.parse(text) as unknown;
        } catch {
          body = text;
        }
      }

      const error = new ApiError(response.status, body);
      if (
        attempt >= this.maxRetries ||
        (response.status !== 429 && (response.status < 500 || response.status > 599))
      ) {
        throw error;
      }

      let delay = 500 * 2 ** attempt;
      if (response.status === 429) {
        const retryAfter = response.headers.get("retry-after");
        if (retryAfter !== null && /^\d+(?:\.\d+)?$/.test(retryAfter.trim())) {
          delay = Number(retryAfter.trim()) * 1000;
        }
      }
      if (!Number.isFinite(delay) || delay > 2147483647) throw error;
      await this.wait(delay);
    }
  }

  private async wait(ms: number): Promise<void> {
    if (!Number.isFinite(ms) || ms > 2147483647) {
      throw new RangeError("Retry delay is too large");
    }
    await this.sleep(ms);
  }

  private nextLink(header: string | null): string | null {
    if (!header) return null;
    for (const part of header.split(/,(?=\s*<)/)) {
      const match = part.match(/^\s*<([^>]+)>(.*)$/);
      if (!match) continue;
      const rel = match[2].match(/(?:^|;)\s*rel\s*=\s*(?:"([^"]*)"|([^;,\s]+))/i);
      if (rel && (rel[1] ?? rel[2]).split(/\s+/).includes("next")) return match[1];
    }
    return null;
  }
}
