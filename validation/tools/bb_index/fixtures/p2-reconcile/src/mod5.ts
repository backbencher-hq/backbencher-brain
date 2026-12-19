export function recFn5(x: number): number {
  return x + 5
}

export function recUser5(y: number): number {
  return recFn5(y) * 2
}
