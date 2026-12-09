import { f9 } from "./m9"

export function f8(x: number): number {
  return x + 8
}

export function g8(x: number): number {
  return f9(x) + f8(x)
}
