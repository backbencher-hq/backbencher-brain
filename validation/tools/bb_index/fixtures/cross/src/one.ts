export function localOne(x: number): number {
  return x + 1
}

export { twoDecl } from "./two"

export function usesTwo(x: number): number {
  return twoDecl(x)
}
