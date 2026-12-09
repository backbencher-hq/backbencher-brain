import { f3 } from "./m3"

export function f2(x: number): number {
  return x + 2
}

export function g2(x: number): number {
  return f3(x) + f2(x)
}
