// NAPI / `.node` binary addon boundary (TS-R-041).
// The require specifier's stem (`addon`) names the native counterpart beside this file.
const addon = require('./addon.node')
export function add(a: number, b: number): number {
  return addon.add(a, b)
}
