class BaseShape {
  get area(): number {
    return 0
  }

  set area(_value: number) {}

  describe(): string {
    return "base"
  }
}

class Circle extends BaseShape {
  private _r: number = 1

  get area(): number {
    return Math.PI * this._r * this._r
  }

  set area(value: number) {
    this._r = Math.sqrt(value / Math.PI)
  }

  override describe(): string {
    return "circle"
  }
}
