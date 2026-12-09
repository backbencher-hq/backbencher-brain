import { f4 } from "./m4"

export function f3(x: number): number {
  return x + 3
}

export function g3(x: number): number {
  return f4(x) + f3(x)
}
