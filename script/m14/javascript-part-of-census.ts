/**
 * JAVASCRIPT `part_of` CENSUS — the near-miss counts a LANGUAGE-level ruling rests on.
 *
 * `part_of` is defined in `src/ast/types.ts` as a unit whose code is INCLUDED into another unit's
 * single scope (C `#include`, Julia `include("x")`, Dart `part`, bash `source`, CSS `@import`).
 * ECMAScript has no such directive, so the lane rules it NOT APPLICABLE on the LANGUAGE — and a
 * ruling is only honest if the constructs that come CLOSEST are counted rather than asserted.
 *
 * This instrument counts, over the admitted javascript population:
 *   · nestedClassField — `class Outer { static Inner = class Inner {} }`, the nearest thing JS has
 *     to a nested type (already modelled by `contains`, so emitting `part_of` there would duplicate
 *     a relation the vocabulary has);
 *   · exportStar       — `export * from "./x"`, which merges another module's EXPORT SURFACE while
 *     that module keeps its own scope (`imports`/`exports`);
 *   · importDirective  — `import …` / `require(…)`, which take BINDINGS from a separate unit and
 *     never merge declarations into the importer's scope;
 *   · inclusions       — directives of the part_of FAMILY itself. A .js file that is really a
 *     preprocessor include would move this counter, so the ruling cannot be satisfied by a corpus
 *     artefact.
 *
 * Usage: bun run script/m14/javascript-part-of-census.ts [--out <file>]
 * Corpus root: BB_CORPUS_ROOT (default: the fleet corpus).
 */
import * as fs from "fs"
import * as path from "path"
import { getParser } from "../../src/ast/engine"

const ROOT = process.env.BB_CORPUS_ROOT ?? path.join(process.env.HOME ?? "", "bb_tests/repositories")
const EXTS = [".js", ".mjs", ".cjs", ".jsx"]
const CAP = 1024 * 1024
const OUT = (() => {
  const i = process.argv.findIndex((a) => a === "--out" || a.startsWith("--out="))
  if (i < 0) return null
  const a = process.argv[i]!
  return a.includes("=") ? a.slice(a.indexOf("=") + 1) : process.argv[i + 1] ?? null
})()

function walk(dir: string, out: string[]): void {
  let entries: fs.Dirent[]
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of entries) {
    if (e.name === ".git" || e.name === "node_modules") continue
    const p = path.join(dir, e.name)
    let isDir = e.isDirectory()
    if (!isDir) { try { isDir = fs.statSync(p).isDirectory() } catch { isDir = false } }
    if (isDir) walk(p, out)
    else if (EXTS.some((x) => e.name.endsWith(x))) out.push(p)
  }
}

/** The part_of family, by the SPELLING each language's directive uses — the set an attribute-key
 *  form of the same relation would have to borrow. */
const PART_OF_FAMILY = new Set(["include", "includes", "part", "source", "import", "load", "require", "embed", "inline"])

const files: string[] = []
walk(ROOT, files)
files.sort()

const result = {
  lane: "javascript",
  corpusRoot: ROOT,
  population: files.length,
  parsed: 0,
  parseFailures: 0,
  overCap: 0,
  nestedClassField: 0,
  exportStar: 0,
  importDirective: 0,
  inclusions: 0,
  nestedClassFieldSites: [] as Array<{ file: string; line: number }>,
  // THE ATTRIBUTE-KEY SPACE, PROBED. The ontology gate refuses a ruling whose probed spaces do not
  // cover the space the language actually USES: this corpus writes key/value bindings (object `pair`s,
  // `variable_declarator`s, assignment properties, JSX attributes), so a construct spelled as an
  // ATTRIBUTE KEY would be invisible to a node-type inventory alone — that is exactly how HCL's
  // `inherits` hid 44 sites. `bindingSites` proves the space was walked; `inclusionKeySites` counts the
  // part_of-family spellings found IN it (an inclusion written as `{ include: "x.js" }`), which must be 0
  // for the language-level ruling to hold.
  bindingSites: 0,
  inclusionKeySites: 0,
  note: "the near-misses that make the LANGUAGE-level ruling checkable; `inclusions` counts directives of the part_of family and must be 0 for the ruling to hold",
}

const parser = (await getParser("javascript")) as any

for (const f of files) {
  let src: string
  try { src = fs.readFileSync(f, "utf8") } catch { continue }
  if (src.length > CAP) { result.overCap++; continue }
  const tree: any = parser.parse(src)
  if (tree?.rootNode?.hasError) result.parseFailures++
  result.parsed++
  const stack: any[] = [tree.rootNode]
  while (stack.length > 0) {
    const n = stack.pop()!
    if (n.type === "field_definition" || n.type === "public_field_definition") {
      const v = n.childForFieldName?.("value")
      if (v && (v.type === "class" || v.type === "class_expression")) {
        result.nestedClassField++
        if (result.nestedClassFieldSites.length < 25) {
          result.nestedClassFieldSites.push({ file: path.relative(ROOT, f), line: n.startPosition.row + 1 })
        }
      }
    } else if (n.type === "export_statement") {
      let hasStar = false
      for (let i = 0; i < n.childCount; i++) if (n.child(i)?.type === "*") hasStar = true
      if (hasStar) result.exportStar++
    } else if (n.type === "import_statement") {
      result.importDirective++
    } else if (n.type === "call_expression") {
      const callee = n.childForFieldName?.("function")
      if (callee && callee.type === "identifier" && callee.text === "require") result.importDirective++
    }
    if (n.type === "preproc_include" || n.type === "part_directive") result.inclusions++
    if (n.type === "pair" || n.type === "variable_declarator" || n.type === "assignment_expression" || n.type === "jsx_attribute") {
      result.bindingSites++
      const key = n.type === "jsx_attribute"
        ? n.child(0)
        : (n.childForFieldName?.("key") ?? n.childForFieldName?.("name") ?? n.childForFieldName?.("left"))
      const keyText = key ? String(key.text ?? "") : ""
      const bare = keyText.startsWith("@") ? keyText.slice(1) : keyText
      if (PART_OF_FAMILY.has(bare)) result.inclusionKeySites++
    }
    for (let i = n.namedChildCount - 1; i >= 0; i--) { const c = n.namedChild(i); if (c) stack.push(c) }
  }
  try { tree.delete?.() } catch {}
}

const text = JSON.stringify(result, null, 2)
if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, text + "\n") }
console.log(text)
