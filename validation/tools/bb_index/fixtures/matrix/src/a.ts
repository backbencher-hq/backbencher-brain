export function a1(x: number): number {
  return x + 1
}

export function a2(x: number): number {
  return a1(x) * 2
}

export function a3(): void {}
