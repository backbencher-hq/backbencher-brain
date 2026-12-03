/** THE GATE PASSES A BUILT projectIndex — does parseFile then emit _initDetab differently? */
import { readFileSync, statSync, realpathSync } from "node:fs"
import * as path from "node:path"
const ROOT = path.resolve(new URL("../../../../", import.meta.url).pathname)
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
const mod: any = await import(path.join(ROOT, "src/ast/project-index.ts"))
const REPO = "<corpus-root>/bb_tests/repositories/FSharp.Formatting"
const F = `${REPO}/csharp/MarkdownSharpTests/source/php/markdown.php`
console.log("spec exports:", Object.keys(mod).filter((k) => /PHP/i.test(k)))
const wasmPath = path.join(ROOT, "wasm/tree-sitter-php.wasm")
console.log("wasm exists:", (() => { try { return statSync(wasmPath).size } catch { return "NO" } })())
