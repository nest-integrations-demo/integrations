export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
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

export class ApiClient {
  private readonly token: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: Logger;
  private readonly maxRetries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: ClientOptions) {
    this.token = options.token;
    this.baseUrl = options.baseUrl ?? "https://api.calendly.com";
    this.fetchImpl = options.fetch ?? fetch;
    this.logger = options.logger ?? console;
    this.maxRetries = options.maxRetries ?? 3;
    this.sleep = options.sleep ?? ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  }

  async get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T> {
    const url = this.buildUrl(path, query);
    const headers = {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/json",
    };

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const start = Date.now();
        const response = await this.fetchImpl(url, { method: "GET", headers });
        const duration = Date.now() - start;

        this.logger.info("API Request", {
          method: "GET",
          path,
          status: response.status,
          durationMs: duration,
        });

        if (response.ok) {
          return await response.json();
        }

        const body = await response.text().catch(() => undefined);
        const parsedBody = body ? (() => {
          try {
            return JSON.parse(body);
          } catch {
            return body;
          }
        })() : undefined;

        if (response.status === 429 || (response.status >= 500 && response.status < 600)) {
          if (attempt < this.maxRetries) {
            const retryAfterSec = response.headers.get("Retry-After");
            let delayMs = 500 * Math.pow(2, attempt);
            if (retryAfterSec) {
              const parsed = parseInt(retryAfterSec, 10);
              if (!isNaN(parsed) && parsed > 0) {
                delayMs = parsed * 1000;
              }
            }
            await this.sleep(delayMs);
            continue;
          }
        }

        throw new ApiError(response.status, `HTTP ${response.status}`, parsedBody);
      } catch (error) {
        lastError = error;
        if (error instanceof ApiError) {
          throw error;
        }
        if (attempt === this.maxRetries) {
          throw error;
        }
        await this.sleep(500 * Math.pow(2, attempt));
      }
    }
    throw lastError;
  }

  async paginate<T>(
    path: string,
    query?: Record<string, string | number | undefined>,
    maxPages?: number
  ): Promise<T[]> {
    const results: T[] = [];
    let nextPageToken: string | undefined;
    let pageCount = 0;
    const seenTokens = new Set<string>();

    do {
      const pageQuery = { ...query, ...(nextPageToken ? { page_token: nextPageToken } : {}) };
      const response = await this.get<{
        collection: T[];
        pagination?: {
          next_page_token?: string;
        };
      }>(path, pageQuery);

      if (Array.isArray(response.collection)) {
        results.push(...response.collection);
      }

      nextPageToken = response.pagination?.next_page_token;
      
      // Guard against infinite loops
      if (nextPageToken) {
        if (seenTokens.has(nextPageToken)) {
          this.logger.warn("Pagination loop detected, stopping", { path });
          break;
        }
        seenTokens.add(nextPageToken);
      }

      pageCount++;

      if (maxPages !== undefined && pageCount >= maxPages) {
        break;
      }
    } while (nextPageToken);

    return results;
  }

  private buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
    const fullUrl = path.startsWith("http") ? path : `${this.baseUrl}${path}`;
    if (!query) return fullUrl;

    const filteredQuery = Object.fromEntries(
      Object.entries(query).filter(([, v]) => v !== undefined)
    ) as Record<string, string | number>;

    if (Object.keys(filteredQuery).length === 0) return fullUrl;

    const url = new URL(fullUrl);
    Object.entries(filteredQuery).forEach(([k, v]) => {
      url.searchParams.set(k, String(v));
    });
    return url.toString();
  }
}
