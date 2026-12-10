export function one(x: number): number {
  return x + 1
}

export function oneCaller(x: number): number {
  return one(x) * 2
}

export function extra(): void {}
