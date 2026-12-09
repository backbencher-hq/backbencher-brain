import { f7 } from "./m7"

export function f6(x: number): number {
  return x + 6
}

export function g6(x: number): number {
  return f7(x) + f6(x)
}
