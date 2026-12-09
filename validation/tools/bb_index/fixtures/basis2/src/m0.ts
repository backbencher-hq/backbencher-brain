import { f1 } from "./m1"

export function f0(x: number): number {
  return x + 0
}

export function g0(x: number): number {
  return f1(x) + f0(x)
}
