export function recFn2(x: number): number {
  return x + 2
}

export function recUser2(y: number): number {
  return recFn2(y) * 2
}
