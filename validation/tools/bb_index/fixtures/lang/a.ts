export function tsFunc(x: number): number {
  return x + 1
}

export class TsClass {
  tsMethod(): number {
    return tsFunc(1)
  }
}
