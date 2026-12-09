export function alpha(x: number): number {
  return x + 1
}

export function beta(x: number): number {
  return alpha(x) * 2
}

export function duo(): string {
  return "first"
}

export function duo(): number {
  return 2
}

export function doomed(): void {}

export function callerOfDoomed(): void {
  doomed()
}
