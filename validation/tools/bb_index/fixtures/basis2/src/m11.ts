import { f0 } from "./m0"

export function f11(x: number): number {
  return x + 11
}

export function g11(x: number): number {
  return f0(x) + f11(x)
}
