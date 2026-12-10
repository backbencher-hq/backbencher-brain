// Fixture with BOTH file-level cases, because the bug is bidirectional:
//   - same-file export  : `export function a()` in one.ts      -> is_cross_file must be 0
//   - re-export         : `export { b } from "./two"` in one.ts -> must be 1
import { mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs"
import path from "node:path"
const root = path.resolve(import.meta.dirname!, "../fixtures/cross")
if (existsSync(root)) rmSync(root, { recursive: true })
mkdirSync(path.join(root, "src"), { recursive: true })
// one.ts declares `localOne` (same-file export) and RE-EXPORTS `twoDecl` from ./two
writeFileSync(path.join(root, "src/one.ts"), `export function localOne(x: number): number {
  return x + 1
}

export { twoDecl } from "./two"

export function usesTwo(x: number): number {
  return twoDecl(x)
}
`)
writeFileSync(path.join(root, "src/two.ts"), `export function twoDecl(x: number): number {
  return x - 1
}
`)
// as.ts: aliased re-export naming the other file's declaration
writeFileSync(path.join(root, "src/as.ts"), `export { twoDecl as aliased } from "./two"
`)
console.log("wrote fixture:", root)
