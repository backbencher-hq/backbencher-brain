export function recFn3(x: number): number {
  return x + 3
}

export function recUser3(y: number): number {
  return recFn3(y) * 2
}
