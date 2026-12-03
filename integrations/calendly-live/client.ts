export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(status: number, body: unknown, message: string) {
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
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(options: ClientOptions) {
    this.token = options.token;
    this.baseUrl = options.baseUrl ?? "https://api.calendly.com";
    this.fetchImpl = options.fetch ?? fetch;
    this.logger = options.logger ?? console;
    this.maxRetries = options.maxRetries ?? 3;
    this.sleepFn = options.sleep ?? ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));
  }

  async get<T>(path: string, query?: Record<string, string | number | undefined>): Promise<T> {
    const url = this.buildUrl(path, query);
    const headers = {
      authorization: `Bearer ${this.token}`,
      accept: "application/json"
    };

    let attempt = 0;
    while (true) {
      const start = Date.now();
      try {
        const response = await this.fetchImpl(url, { method: "GET", headers });
        const duration = Date.now() - start;

        this.logger.info("API Request", {
          method: "GET",
          path,
          status: response.status,
          durationMs: duration
        });

        if (response.ok) {
          return await response.json();
        }

        const body = await response.json().catch(() => ({}));
        if (response.status >= 500 || response.status === 429) {
          attempt++;
          if (attempt > this.maxRetries) {
            throw new ApiError(response.status, body, `Request failed after ${attempt} attempts`);
          }

          if (response.status === 429) {
            const retryAfter = response.headers.get("Retry-After");
            const rateLimitReset = response.headers.get("X-RateLimit-Reset");
            let delayMs = 500;

            if (retryAfter) {
              delayMs = parseInt(retryAfter, 10) * 1000;
            } else if (rateLimitReset) {
              delayMs = parseInt(rateLimitReset, 10) * 1000;
            } else {
              delayMs = 500 * Math.pow(2, attempt);
            }

            await this.sleepFn(delayMs);
            continue;
          }

          // For 5xx errors, use exponential backoff
          const backoffDelay = 500 * Math.pow(2, attempt);
          await this.sleepFn(backoffDelay);
          continue;
        }

        throw new ApiError(response.status, body, `HTTP ${response.status}: ${JSON.stringify(body)}`);
      } catch (error) {
        const duration = Date.now() - start;
        this.logger.error("API Request Failed", {
          method: "GET",
          path,
          error: error instanceof Error ? error.message : String(error),
          durationMs: duration
        });

        if (error instanceof ApiError) {
          throw error;
        }

        attempt++;
        if (attempt > this.maxRetries) {
          throw new ApiError(0, {}, `Network error after ${attempt} attempts: ${error}`);
        }

        await this.sleepFn(500 * Math.pow(2, attempt));
      }
    }
  }

  async paginate<T>(
    path: string,
    query?: Record<string, string | number | undefined>,
    maxPages?: number
  ): Promise<T[]> {
    const results: T[] = [];
    let nextPageToken: string | undefined;
    let pageCount = 0;
    const pageSize = 20;

    do {
      const pageQuery: Record<string, string | number> = { ...query, count: pageSize };
      if (nextPageToken) {
        pageQuery.page_token = nextPageToken;
      }

      const response = await this.get<{
        collection: T[];
        pagination?: {
          next_page_token?: string;
        };
      }>(path, pageQuery);

      results.push(...response.collection);
      pageCount++;

      nextPageToken = response.pagination?.next_page_token;
      if (!nextPageToken) break;
      if (maxPages && pageCount >= maxPages) break;
    } while (nextPageToken);

    return results;
  }

  private buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
    const url = new URL(path, this.baseUrl);
    if (query) {
      Object.entries(query).forEach(([key, value]) => {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      });
    }
    return url.toString();
  }
}
