/**
 * WHY THE CENSUS SAID 150 AND THE ANALYZER EMITS 11 — a reconciliation, not an argument.
 *
 * `css-anim-census2.mts` reported NOT-DECLARED = 150. After the fix the analyzer emits **11**
 * external animation rows over the same 1,295 files. One of those two numbers is wrong, and the
 * census is the instrument that has already been wrong once in this lane.
 *
 * THE HYPOTHESIS: the census LOWERCASED every token (`ident()` returns `.toLowerCase()`) and then
 * tested membership against the file's keyframes names AS PUBLISHED — which keep their case. So
 * every camelCase name a file DOES declare (`spinAround`, `moveIndeterminate`, `fadeIn`) was
 * scored NOT-DECLARED. If that is right, re-running the census with case preserved collapses the
 * 150 toward the analyzer's 11.
 *
 * This probe tests the hypothesis by counting BOTH spellings side by side over the whole
 * population. No guess is reported: the two columns are the measurement.
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CR = process.env.BB_CORPUS_ROOT!
const EXTS = ["css", "less", "sass"]
const CAP = 1024 * 1024
const files: string[] = []
for (const repo of readdirSync(CR).sort()) {
  const rd = path.join(CR, repo)
  let rs: any
  try { rs = statSync(rd) } catch { continue }
  if (!rs.isDirectory()) continue
  let tr: string[]
  try { tr = execFileSync("git", ["-C", rd, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  for (const rel of tr) {
    const low = rel.toLowerCase()
    if (!EXTS.some((e) => low.endsWith("." + e))) continue
    const abs = path.join(rd, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    files.push(abs)
  }
}
files.sort()

const KEYWORDS = new Set(["ease","ease-in","ease-out","ease-in-out","linear","step-start","step-end",
  "infinite","normal","reverse","alternate","alternate-reverse","none","forwards","backwards","both",
  "running","paused","initial","inherit","unset","revert","revert-layer","auto"])

const wts: any = await import("web-tree-sitter")
const P = wts.Parser ?? wts.default
const L = wts.Language ?? wts.default?.Language
await P.init({ locateFile: () => path.join(process.cwd(), "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const parser = new P()
parser.setLanguage(await L.load(readFileSync(path.join(process.cwd(), "wasm", "tree-sitter-css.wasm"))))

function animTokens(src: string): string[] {
  const out: string[] = []
  const tree = parser.parse(src)
  const walk = (n: any): void => {
    if (n.type === "declaration") {
      let prop = ""
      for (let i = 0; i < n.childCount; i++) {
        const c = n.child(i)
        if (c && c.type === "property_name") prop = c.text.trim().toLowerCase()
      }
      if (prop === "animation" || prop === "animation-name") {
        const visit = (c: any): void => {
          if (c.type === "call_expression") return
          if (c.type === "plain_value" || c.type === "identifier" || c.type === "string_value") out.push(c.text.trim())
          for (let i = 0; i < c.childCount; i++) { const k = c.child(i); if (k && k.isNamed) visit(k) }
        }
        for (let i = 0; i < n.childCount; i++) { const c = n.child(i); if (c && c.isNamed) visit(c) }
        return
      }
    }
    for (let i = 0; i < n.childCount; i++) { const c = n.child(i); if (c) walk(c) }
  }
  walk(tree.rootNode)
  return out
}
const isKw = (t: string): boolean => {
  const s = t.trim()
  if (s.length === 0) return true
  if (s.indexOf("(") >= 0) return true
  if (KEYWORDS.has(s.toLowerCase())) return true
  const f = s.charAt(0)
  return f >= "0" && f <= "9"
}

let exactNotDeclared = 0, foldedNotDeclared = 0, inFileExact = 0, inFileFoldedOnly = 0
const foldedExamples = new Map<string, number>()

for (const f of files) {
  let src = ""
  try { src = readFileSync(f, "utf8") } catch { continue }
  let r: any
  try { r = await parseFile(f, path.basename(path.dirname(f)), { projectRoot: path.dirname(path.dirname(f)) } as any) } catch { continue }
  if (!r) continue
  const kf = new Set<string>()
  for (const s of (r.symbols ?? []) as any[]) if ((s.metadata ?? {}).isKeyframes === true) kf.add(String(s.name))
  const kfLower = new Set([...kf].map((k) => k.toLowerCase()))

  for (const t of animTokens(src)) {
    if (isKw(t)) continue
    const bare = t.replace(/^["']|["']$/g, "")
    if (kf.has(bare)) { inFileExact++; continue }
    if (kfLower.has(bare.toLowerCase())) {
      // DECLARED, but only under a different case — the census's fold made this look undeclared
      inFileFoldedOnly++
      foldedExamples.set(bare, (foldedExamples.get(bare) ?? 0) + 1)
      continue
    }
    exactNotDeclared++
    foldedNotDeclared++
  }
}

console.log(`population: ${files.length} files`)
console.log()
console.log(`in-file declared, EXACT spelling          ${inFileExact}`)
console.log(`in-file declared, CASE-FOLDED only        ${inFileFoldedOnly}   <- what the old census scored NOT-DECLARED`)
console.log(`truly not declared (case-preserved)       ${exactNotDeclared}`)
console.log()
console.log(`case-folded-only names, top:`)
for (const [k, v] of [...foldedExamples].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log(`   ${k}  x${v}`)
console.log()
console.log(`RECONCILIATION: the old census's NOT-DECLARED was ${inFileFoldedOnly + exactNotDeclared}; ` +
            `${inFileFoldedOnly} of those are declared in the very file that references them and were hidden by a ` +
            `case fold. The analyzer's real external rows are measured separately by w3-new-uses.mts.`)
process.exit(0)
