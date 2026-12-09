import { f2 } from "./m2"

export function f1(x: number): number {
  return x + 1
}

export function g1(x: number): number {
  return f2(x) + f1(x)
}
