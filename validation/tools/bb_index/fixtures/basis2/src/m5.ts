import { f6 } from "./m6"

export function f5(x: number): number {
  return x + 5
}

export function g5(x: number): number {
  return f6(x) + f5(x)
}
