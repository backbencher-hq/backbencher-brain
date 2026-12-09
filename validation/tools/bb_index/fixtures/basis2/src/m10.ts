import { f11 } from "./m11"

export function f10(x: number): number {
  return x + 10
}

export function g10(x: number): number {
  return f11(x) + f10(x)
}
