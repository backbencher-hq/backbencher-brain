import { f5 } from "./m5"

export function f4(x: number): number {
  return x + 4
}

export function g4(x: number): number {
  return f5(x) + f4(x)
}
