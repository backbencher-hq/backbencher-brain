// FALSIFIER for the `Recv.field = function(...)` DECLARATION form.
//
// THE DEFECT THIS GUARDS. `extractAssignment` skips any LHS that is not a plain
// identifier, with the comment "field/table mutations are not declarations". That is
// true of `M.count = 1` and FALSE of `M.fn = function() end`, which declares a function
// on the table exactly as `function M.fn() end` does. Until the fix the analyzer
// published NO SYMBOL for that form, so every call to such a member had no declaration
// to bind and landed in the store's `calls` GAP. Measured on the live lua store
// (`.tmp-s2-lua`, 122 files): 132 source-attributed `calls` GAP rows over 25 files, of
// which 11 name a field this form declares — and 109 declaration sites corpus-wide
// produced 0 symbols.
//
// THREE CHECKS, each falsifiable by the specific edit it guards:
//   1 the declaration form IS published, as a method whose owner is the receiver's head
//     and whose qualified name is the full path (non-vacuity: the population must be
//     non-empty over the corpus, so "found nothing" FAILS rather than passes)
//   2 the call now RESOLVES to it: for every corpus call site `recv.f(...)` whose
//     receiver is a table and whose field is declared by assignment, the analyzer emits
//     a `calls` edge targeting `f` AND the declaration exists — the pair check that
//     fails if either half is removed
//   3 THE CONTROL: a field assigned anything that is NOT a function (`M.count = 1`,
//     `M.nested = {}`, `M.flag = true`, `M.s = "x"`, `M.cb = f()`) publishes NO symbol,
//     so the fix cannot be satisfied by declaring every field ever assigned. This is
//     the anti-flooding bound and it is asserted over the same corpus, not a fixture.
//
// exit 0 = all pass; exit 1 = a check failed.
import * as fs from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "../../../src/ast/engine"

const root = process.argv[2]
if (!root) {
  console.error("usage: verify-local-table-calls.ts <corpus root> [limit]")
  process.exit(1)
}
const limit = Number(process.argv[3] ?? 400)

const files: string[] = []
function walk(d: string): void {
  if (files.length >= limit) return
  let es: fs.Dirent[]
  try { es = fs.readdirSync(d, { withFileTypes: true }) } catch { return }
  for (const e of es) {
    if (files.length >= limit) return
    const p = path.join(d, e.name)
    if (e.isDirectory()) walk(p)
    else if (e.name.endsWith(".lua")) files.push(p)
  }
}
walk(root)

// ── the oracle, built from the TEXT and independent of the analyzer ──────────────
// A field-assignment FUNCTION declaration: `Recv.field = function` or `Recv:field = function`.
const FUNC_DECL = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*[.:]\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*function\s*\(/
// A field-assignment that is NOT a function — the control population.
const VALUE_DECL = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*[.:]\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?!function\s*\()/

/** Strip Lua comments so the oracle reads CODE, not prose.
 *
 * MEASURED REASON, not hygiene: `lua/plenary/async/control.lua:79` reads
 * `---permit:forget()` inside a doc comment and the first run of this gate reported it
 * as a call with no edge. A documentation block that mentions a call site is not a call
 * site, and an oracle that cannot tell them apart fails the analyzer for the comment's
 * content. Line comments are removed outright; block comments and long strings are
 * blanked with the same delimiter matcher so a `--[[ ... ]]` body cannot leak either.
 * The function still returns ONE LINE PER SOURCE LINE so every line number the gate
 * reports stays the file's own. */
function stripComments(src: string): string[] {
  const out: string[] = []
  let inBlock = false
  let blockClose = ""
  for (const raw of src.split("\n")) {
    let line = raw
    let kept = ""
    let i = 0
    while (i < line.length) {
      if (inBlock) {
        const end = line.indexOf(blockClose, i)
        if (end < 0) { i = line.length; break }
        i = end + blockClose.length
        inBlock = false
        continue
      }
      const longOpen = /^--\[(=*)\[/.exec(line.slice(i))
      if (longOpen) {
        blockClose = `]${longOpen[1]}]`
        inBlock = true
        i += longOpen[0].length
        continue
      }
      const strOpen = /^\[(=*)\[/.exec(line.slice(i))
      if (strOpen) {
        const close = `]${strOpen[1]}]`
        const end = line.indexOf(close, i + strOpen[0].length)
        if (end < 0) { i = line.length; break }
        kept += line.slice(i, end + close.length)
        i = end + close.length
        continue
      }
      if (line[i] === '"' || line[i] === "'") {
        const q = line[i]
        let j = i + 1
        while (j < line.length) {
          if (line[j] === "\\") { j += 2; continue }
          if (line[j] === q) { j++; break }
          j++
        }
        kept += line.slice(i, j)
        i = j
        continue
      }
      if (line[i] === "-" && line[i + 1] === "-") { i = line.length; break }
      kept += line[i]
      i++
    }
    out.push(kept)
  }
  return out
}

let declSites = 0          // §1 denominator, from the text
const missingDecl: string[] = []   // §1 violations
const badOwner: string[] = []
let valueSites = 0         // §3 denominator
const flooded: string[] = []       // §3 violations

let callSites = 0          // §2 denominator
const unresolved: string[] = []    // §2 violations

for (const f of files) {
  let content: string
  try { content = fs.readFileSync(f, "utf8") } catch { continue }
  let out: any
  try { out = await ASTEngine.parseFile(f, content) } catch { continue }
  const rel = path.relative(root, f)
  const symbols: any[] = out?.symbols ?? []
  const rels: any[] = out?.relationships ?? []

  // Symbols this file declares via the assignment form, keyed by field name.
  const declaredField = new Map<string, any[]>()
  for (const s of symbols) {
    if (s?.metadata?.declarationForm !== "field-assignment") continue
    const k = String(s.name)
    if (!declaredField.has(k)) declaredField.set(k, [])
    declaredField.get(k)!.push(s)
  }

  // §1 and §3, per source line, against the TEXT oracle.
  const lines = stripComments(content)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const m = FUNC_DECL.exec(line)
    if (m) {
      declSites++
      const owner = m[1]!
      const field = m[2]!
      const hits = declaredField.get(field) ?? []
      if (hits.length === 0) missingDecl.push(`${rel}:${i + 1} ${owner}.${field}`)
      else {
        const ok = hits.some((h) => h.ownerName === owner && h.qualifiedName === `${owner}.${field}`)
        if (!ok) badOwner.push(`${rel}:${i + 1} ${owner}.${field} -> ${hits.map((h) => `${h.qualifiedName}/own=${h.ownerName}`).join(",")}`)
      }
      continue
    }
    if (VALUE_DECL.test(line)) {
      valueSites++
      const v = VALUE_DECL.exec(line)!
      const owner = v[1]!
      const field = v[2]!
      // CONTROL: only a function RHS may be published. A value RHS must not be.
      const hits = declaredField.get(field) ?? []
      if (hits.some((h) => h.ownerName === owner)) flooded.push(`${rel}:${i + 1} ${owner}.${field}`)
    }
  }

  // §2 — every `recv.field(...)` / `recv:field(...)` whose field this file declares
  // by assignment must have a `calls` row targeting that field. The row is looked up
  // FILE-WIDE rather than per line on purpose: `addRelationship` dedups on
  // (type, source, target) — the LUA-01b contract, declared as limitation 17 — so the
  // N-th call site of one callee from one source legitimately carries no row of its
  // own. Putting the lookup on the line would make this check measure the dedup
  // instead of the declaration.
  const callTargets = new Set(
    rels.filter((r: any) => String(r.type) === "calls").map((r: any) => String(r.target)),
  )
  for (let i = 0; i < lines.length; i++) {
    const call = /([A-Za-z_][A-Za-z0-9_]*)\s*[.:]\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(lines[i]!)
    if (!call) continue
    const field = call[2]!
    if (!declaredField.has(field)) continue
    // A declaration line is not a call site.
    if (FUNC_DECL.test(lines[i]!)) continue
    callSites++
    if (!callTargets.has(field)) unresolved.push(`${rel}:${i + 1} ${call[1]}.${field}`)
  }
}

let failed = 0
const check = (name: string, ok: boolean, detail = ""): void => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}
console.log(`corpus ${files.length} files (${root})`)
check(
  "1 `Recv.field = function(...)` IS published as a method (owner = receiver head, qualifiedName = path)",
  declSites > 0 && missingDecl.length === 0 && badOwner.length === 0,
  `${declSites - missingDecl.length}/${declSites} declaration sites published` +
    (missingDecl.length ? `; MISSING ${missingDecl.slice(0, 4).join("; ")}` : "") +
    (badOwner.length ? `; WRONG-OWNER ${badOwner.slice(0, 3).join("; ")}` : ""),
)
check(
  "2 a call on such a field emits a `calls` edge to the name that is now declared",
  callSites > 0 && unresolved.length === 0,
  `${callSites - unresolved.length}/${callSites} call sites carry the edge` +
    (unresolved.length ? `; NO-EDGE ${unresolved.slice(0, 4).join("; ")}` : ""),
)
check(
  "3 CONTROL: a field assigned a NON-function publishes no symbol (the fix does not flood)",
  valueSites > 0 && flooded.length === 0,
  `${valueSites} value-assignment sites, ${flooded.length} wrongly declared` +
    (flooded.length ? `; WRONGLY-DECLARED ${flooded.slice(0, 4).join("; ")}` : ""),
)
console.log(failed === 0 ? "\nPASS (3/3)" : `\nFAIL (${failed}/3)`)
process.exit(failed === 0 ? 0 : 1)
