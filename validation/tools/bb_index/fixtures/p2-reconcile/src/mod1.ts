export function recFn1(x: number): number {
  return x + 1
}

export function recUser1(y: number): number {
  return recFn1(y) * 2
}
