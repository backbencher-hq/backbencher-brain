/**
 * JAVASCRIPT NAME-SHAPE AUDIT — a published name is a GRAPH KEY, so it must be shaped like a name.
 *
 * WHY THIS EXISTS. An edge whose endpoint is not identifier-shaped cannot be resolved, hovered or
 * followed: nothing declares `actions-codegen e`, and a consumer that joins on names silently gets
 * nothing back. The JavaScript wall census (`script/m14/javascript-wall-census.ts`) printed targets
 * like `actions-codegen e`, `actions-codegen t` and `actions-codegen n` in the thousands of rows —
 * names carrying a SPACE, i.e. a source fragment being used as a key. The C++ lane found the same
 * defect class by measuring rather than reading (`TEST_CASE("sectioned body")` published as a
 * symbol name), and the fix there was to derive an IDENTIFIER from the source's own argument.
 *
 * THE CARVE-OUTS ARE MEASURED, NOT ASSUMED:
 *   · `imports` targets are `<module>:<item>` BY CONTRACT, so the module half is a PATH or a package
 *     specifier and only the ITEM half is checked (and `*` is the namespace marker, not a name);
 *   · a target may be dotted when the lane publishes a QUALIFIED identity (`Owner.member`), which is
 *     a legal key shape in this graph — each dotted segment must still be identifier-shaped;
 *   · `$`-prefixed and `_`-prefixed identifiers are ordinary JavaScript names.
 *
 * Usage: bun run script/m14/javascript-name-shape-audit.ts [--stride N] [--text]
 * Exit 1 on any violation. Corpus root: BB_CORPUS_ROOT (default: the fleet corpus).
 */
import * as fs from "fs"
import * as path from "path"
import { getParser } from "../../src/ast/engine"

const ROOT = process.env.BB_CORPUS_ROOT ?? path.join(process.env.HOME ?? "", "bb_tests/repositories")
const EXTS = [".js", ".mjs", ".cjs", ".jsx"]
const CAP = 1024 * 1024
const argOf = (name: string): string | null => {
  const i = process.argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (i < 0) return null
  const a = process.argv[i]!
  return a.includes("=") ? a.slice(a.indexOf("=") + 1) : process.argv[i + 1] ?? null
}
const STRIDE = Number(argOf("stride") ?? "1") || 1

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

/** `[A-Za-z_$][A-Za-z0-9_$]*` — as a character scan (this family carries no regex in analyzers; the
 *  instrument may use one, but a scan keeps the rule identical to the one the analyzers apply). */
function isIdentifierShaped(s: string): boolean {
  // A PRIVATE FIELD'S `#` IS PART OF ITS DECLARED NAME (`#count`), not punctuation in a fragment: the
  // lane keeps the declared spelling (#813/J9), and the shape test is on the name AFTER the marker.
  if (s.startsWith("#")) s = s.slice(1)
  if (s.length === 0) return false
  // UNICODE IS LEGAL IN A JAVASCRIPT IDENTIFIER (ECMA-262 ID_Start / ID_Continue), and the corpus
  // proves it rather than the spec: `Δφ` and `φ1` are ordinary names in a shipped service file, and
  // an ASCII-only rule reported them as violations — a defect in THIS INSTRUMENT, not in the lane.
  // The scan therefore accepts any code point outside ASCII that is not whitespace or ASCII
  // punctuation; ASCII keeps the exact identifier rule.
  const cp0 = s.codePointAt(0)!
  const asciiStart = (cp0 >= 65 && cp0 <= 90) || (cp0 >= 97 && cp0 <= 122) || cp0 === 95 || cp0 === 36
  if (!(asciiStart || cp0 > 0x7f)) return false
  for (const ch of s.slice(String.fromCodePoint(cp0).length)) {
    const cp = ch.codePointAt(0)!
    if (cp > 0x7f) continue
    const ok = (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122) || (cp >= 48 && cp <= 57) || cp === 95 || cp === 36
    if (!ok) return false
  }
  return true
}

const all: string[] = []
walk(ROOT, all)
all.sort()
const files = STRIDE > 1 ? all.filter((_, i) => i % STRIDE === 0) : all

const { RealJavaScriptAnalyzer } = await import("../../src/ast/real-javascript-analyzer")
const parser = (await getParser("javascript")) as any

const violations: Array<{ file: string; label: string; problem: string }> = []
let rows = 0
let filesMeasured = 0
const byLabel: Record<string, number> = {}

for (const f of files) {
  let src: string
  try { src = fs.readFileSync(f, "utf8") } catch { continue }
  if (src.length > CAP) continue
  const tree: any = parser.parse(src)
  let result: any
  try {
    result = new (RealJavaScriptAnalyzer as any)().analyze(tree.rootNode, src, path.basename(f))
  } catch {
    try { tree.delete?.() } catch {}
    continue
  }
  filesMeasured++
  const fileBase = path.basename(f)
  for (const rel of (result.relationships ?? [])) {
    const label = String(rel.type ?? "")
    const target = String(rel.targetName ?? rel.target ?? "")
    const source = String(rel.sourceName ?? rel.source ?? "")
    rows++
    const moduleName = String(result.moduleName ?? result.metadata?.scopeName ?? "")
    const check = (value: string, half: "source" | "target"): void => {
      if (value.length === 0) return
      // TWO SHAPES THAT ARE NOT IDENTIFIERS BY CONTRACT, both measured rather than assumed:
      //   · the FILE-LEVEL sentinel `(file)` names the module, which has no declaration name;
      //   · a `source` equal to the MODULE NAME is the FILE's name (JavaScript file names carry
      //     hyphens and dots by convention — `event-handler`, `conflict-detection.min`), and the lane
      //     sources a file-level row at it by contract.
      if (value === "(file)") return
      // A `source` naming the MODULE is a FILE NAME (hyphens and dots are convention, not identifiers),
      // and the lane exposes no module-name field, so the file's own basename is the evidence.
      if (half === "source" && (value === fileBase || fileBase.startsWith(`${value}.`))) return
      if (half === "source" && moduleName.length > 0 && value === moduleName) return
      if (label === "imports" && half === "target") {
        const at = value.lastIndexOf(":")
        if (at < 0) {
          // A bare imported name is legal (a local module's declared name).
          if (!isIdentifierShaped(value) && violations.length < 200) violations.push({ file: path.relative(ROOT, f), label, problem: `target ${JSON.stringify(value)} (no module half and not identifier-shaped)` })
          return
        }
        const item = value.slice(at + 1)
        if (item === "*") return
        if (!isIdentifierShaped(item) && violations.length < 200) violations.push({ file: path.relative(ROOT, f), label, problem: `item ${JSON.stringify(item)} of ${JSON.stringify(value)}` })
        return
      }
      // THE LOCAL-BINDING SPELLING IS A CARVE-OUT, and it is the family contract rather than a
      // looseness: `${source}\u0000${name}` is what this lane publishes for a lexical binding, and the
      // arbiter verifies the SPELLING (a declaration name can never contain the separator). Both
      // halves must still be names — a separator does not license a fragment.
      const sepAt = value.indexOf("\u0000")
      if (sepAt >= 0) {
        const sourceHalf = value.slice(0, sepAt)
        const nameHalf = value.slice(sepAt + 1)
        // The SOURCE half is the actor's name: a function/method name, or the MODULE (a file name).
        const sourceIsModule = sourceHalf === fileBase || fileBase.startsWith(`${sourceHalf}.`) || sourceHalf === "(file)"
        for (const half of (sourceIsModule ? [nameHalf] : [sourceHalf, nameHalf])) {
          if (half.length === 0) continue
          for (const seg of half.split(".")) {
            if (seg.length > 0 && !isIdentifierShaped(seg)) {
              if (violations.length < 200) violations.push({ file: path.relative(ROOT, f), label, problem: `${half} ${JSON.stringify(value)}` })
              return
            }
          }
        }
        return
      }
      // A qualified identity (`Owner.member`) is one legal key shape; every segment must be a name.
      const segments = value.split(".")
      for (const seg of segments) {
        if (seg.length === 0) continue
        if (!isIdentifierShaped(seg)) {
          if (violations.length < 200) violations.push({ file: path.relative(ROOT, f), label, problem: `${half} ${JSON.stringify(value)}` })
          return
        }
      }
    }
    check(source, "source")
    check(target, "target")
    byLabel[label] = (byLabel[label] ?? 0) + 1
  }
  try { tree.delete?.() } catch {}
}

const report = {
  lane: "javascript",
  corpusRoot: ROOT,
  population: all.length,
  filesMeasured,
  stride: STRIDE,
  rows,
  violations: violations.length,
  byLabel,
  samples: violations,
}
console.log(JSON.stringify(report, null, 2))
if (violations.length > 0) process.exit(1)
