export interface Thing {
  name: string
  id: number
}

export class Holder {
  private items: Thing[] = []
  add(t: Thing): void {
    this.items.push(t)
  }
  size(): number {
    return this.items.length
  }
}
