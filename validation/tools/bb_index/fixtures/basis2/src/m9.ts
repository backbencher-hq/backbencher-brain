import { f10 } from "./m10"

export function f9(x: number): number {
  return x + 9
}

export function g9(x: number): number {
  return f10(x) + f9(x)
}
