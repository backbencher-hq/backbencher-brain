export function computeTarget(x: number): number {
  return x + 1
}

export function computeCaller(): number {
  return computeTarget(41)
}
