export async function calendlyGet(path: string, token: string): Promise<any> {
  const client = new ApiClient({ token });
  return client.get(path);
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
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
}

export class ApiClient {
  private readonly token: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly maxRetries: number;

  constructor(options: ClientOptions) {
    this.token = options.token;
    this.baseUrl = options.baseUrl ?? "https://api.calendly.com";
    this.fetchImpl = options.fetch ?? fetch;
    this.sleepFn = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.maxRetries = options.maxRetries ?? 3;
  }

  async get<T = unknown>(path: string, query?: Record<string, string | number | undefined>): Promise<T> {
    const url = this.buildUrl(path, query);
    const headers = {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/json",
    };
    let attempt = 0;
    while (true) {
      const response = await this.fetchImpl(url, { method: "GET", headers });
      if (response.ok) {
        return (await response.json()) as T;
      }
      const body = await response.json().catch(() => ({}));
      if (response.status === 429 || response.status >= 500) {
        attempt += 1;
        if (attempt > this.maxRetries) {
          throw new ApiError(response.status, body, `HTTP ${response.status}`);
        }
        const retryAfter = response.headers.get("Retry-After");
        const delayMs = retryAfter ? parseInt(retryAfter, 10) * 1000 : 500 * 2 ** attempt;
        await this.sleepFn(Number.isFinite(delayMs) ? delayMs : 500);
        continue;
      }
      throw new ApiError(response.status, body, `HTTP ${response.status}`);
    }
  }

  async paginate<T = unknown>(
    path: string,
    query?: Record<string, string | number | undefined>,
    maxPages?: number,
  ): Promise<T[]> {
    const results: T[] = [];
    let nextPageToken: string | undefined;
    let pageCount = 0;
    do {
      const pageQuery: Record<string, string | number | undefined> = { ...query };
      if (nextPageToken) pageQuery.page_token = nextPageToken;
      const response = await this.get<{ collection?: T[]; pagination?: { next_page_token?: string } }>(path, pageQuery);
      results.push(...(response.collection ?? []));
      pageCount += 1;
      nextPageToken = response.pagination?.next_page_token;
      if (!nextPageToken) break;
      if (maxPages && pageCount >= maxPages) break;
    } while (nextPageToken);
    return results;
  }

  private buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
    const url = new URL(path, this.baseUrl.endsWith("/") ? this.baseUrl : this.baseUrl + "/");
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) url.searchParams.set(key, String(value));
      }
    }
    return url.toString();
  }
}
