/** Base networking client. */
export class BaseClient {
  /** Build a request path. */
  path() { return "/" }
}

/** HTTP client extending BaseClient. */
export class HttpClient extends BaseClient {
  /** Derive the HTTP path. */
  path() { return "/http" }
  /** Return the method name. */
  method() { return "GET" }
}
