export function one(x: number): number {
  return x + 5555
}

export function caller(x: number): number {
  return one(x) * 2
}

export function shared(x: number): number {
  return x * 3
}
