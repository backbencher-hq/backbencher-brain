/** A base service with a documented contract. */
export abstract class BaseService {
  /** Human-readable name of the service. */
  protected name: string = "base"

  /** Compute the display name for this service. */
  abstract describe(): string

  /** Whether the service is ready. */
  isReady(): boolean {
    return true
  }
}

/** A concrete service that extends the abstract base. */
export class AuditService extends BaseService {
  private count = 0

  /** Return a fixed audit description. */
  describe(): string {
    return "audit"
  }

  /** Override the readiness predicate. */
  isReady(): boolean {
    return this.count >= 0
  }
}

export interface Repository<T> extends BaseService {
  find(id: string): T | undefined
}

export class SqlRepository<T> extends BaseService implements Repository<T> {
  private readonly rows = new Map<string, T>()
  describe(): string { return "sql" }
  find(id: string): T | undefined { return this.rows.get(id) }
}

/** A getter/setter bearing class for the property-column probe. */
export class Counter {
  private _n = 0

  /** Current count. */
  get count(): number {
    return this._n
  }

  /** Set the count. */
  set count(v: number) {
    this._n = v
  }

  /** Explicit override through the base. */
  override describe(): string {
    return "counter"
  }
}
