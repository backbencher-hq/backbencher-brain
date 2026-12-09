export class ColourSet {
  static readonly primary = "red"
  static stamp(): number { return 1 }
}
export class SelfThing {
  private v = 1
  own(): number { return this.v }
}
