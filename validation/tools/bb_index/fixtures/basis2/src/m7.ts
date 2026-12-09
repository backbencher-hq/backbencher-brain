import { f8 } from "./m8"

export function f7(x: number): number {
  return x + 7
}

export function g7(x: number): number {
  return f8(x) + f7(x)
}
