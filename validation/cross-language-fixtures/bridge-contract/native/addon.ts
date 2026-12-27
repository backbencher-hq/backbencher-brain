// NAPI addon boundary: the .node stem is the ABI name the two-plane model pairs on.
const addon = require('./addon.node')
export function callAddon(x: number): number {
  return addon.addon(x)
}
