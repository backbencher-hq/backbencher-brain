/**
 * cpp-wall-split — partition cpp's non-resolved edges by WHAT THE GATE ITSELF SAID about each row.
 *
 * ## The question
 *
 * cpp's clause-3 residual is the `amb(decl) + unresolved` the gate reports. Before pricing it the lane
 * has to answer one question honestly: **is the residual ours?**
 *
 * ## THE TRAP THIS FILE EXISTS TO NOT FALL INTO
 *
 * R127 published a same-file "defect" split for go; R134 retracted it because the instrument defined a
 * wall as `projectDecl(target) !== 1` — it RE-DERIVED the classification — and the gate's own-file
 * tie-break meant every one of its 1,200 "defects" was a row the gate already resolved. **The
 * disagreement with the gate is always in the direction of inventing work.**
 *
 * ⇒ **This file does not classify anything.** It reads `incoming-gate.ts --dump`, whose rows are the
 * gate's own declared non-resolved set, and partitions those rows by facts the gate printed about them
 * (columns 10–13, R138). There is no second definition of "unresolved" here to disagree with.
 *
 * ## The classes
 *
 * | class | condition (all from the dump row) | what it establishes |
 * | --- | --- | --- |
 * | `extClaim` | outcome is an external/binding outcome | the gate is not saying the edge is a gap. |
 * | `ambInFile` | ambiguous, `decls>1`, `own=Y` | the project holds ≥2 declarations and the own file is one. |
 * | `ambMulti` | ambiguous, `decls>1`, not above | two or more declarations answer the name. |
 * | `nothingAnywhere` | `decls=0`, not extClaim | **the project does not declare the name anywhere.** |
 * | `presentNotBound` | `decls>0`, not ambiguous, not extClaim | declared, and still did not bind. |
 * | `ownerDeclined` | `owner=Y`, own+plain | `metadata.owner` present: the channel is checked BEFORE the tie-break (`incoming-rule.ts:2311`), so the tie-break is deliberately unreachable. |
 *
 * `defect` = `presentNotBound` with `own=Y AND plain=Y AND owner=N` — the THREE-TERM control R138's
 * addendum established. The two-term version is WRONG: it books owner-carrying rows as defects.
 *
 * ## MULTI-SLICE, AND WHY THE RECONCILIATION IS THE CONTROL
 *
 * cpp's population does not fit one process on this machine (measured 1.86 GB peak at 3,000 files,
 * ~7 min). The gate's `--offset` slices are DISJOINT and COVER the population when walked from offset
 * 0 in `maxFiles` steps — the gate prints exactly that, and this file VERIFIES it rather than trusting
 * it: the sum of the slices' TABLE 1 must equal the declaration's own measured edges for every kind.
 * If a slice is missing, overlapping or truncated, that sum does not close and this exits 3.
 *
 * ## Usage
 *
 *   npx tsx script/m14/cpp-wall-split.ts <slice-log>... [--json]
 *
 * ## Exits
 *
 *   0  the split was produced AND every reconciliation closed
 *   2  environment/usage
 *   3  CONTROL DID NOT FIRE — slices disagree with TABLE 1, or a BOUND marker was hit
 */
import { readFileSync } from "node:fs"

const FILES = process.argv.slice(2).filter((a) => !a.startsWith("--"))
const JSON_OUT = process.argv.includes("--json")
if (FILES.length === 0) {
  console.error("usage: npx tsx script/m14/cpp-wall-split.ts <slice-log>... [--json]")
  process.exit(2)
}

const ALL_TYPES = [
  "calls", "uses", "contains", "imports", "references",
  "exports", "extends", "implements", "overrides", "instantiates",
  "decorates", "renders", "mixes_in", "part_of",
] as const
const KNOWN_TYPES = new Set<string>(ALL_TYPES)

/** Outcomes that are NOT a claim about a missing declaration. Literals with the reason, so a reader can
 *  check that "external" was not quietly widened. */
const EXTERNAL_OUTCOMES = new Set(["externalVerified", "externalUnverified", "externalRefuted"])
const BINDING_OUTCOMES = new Set(["bindingVerified", "bindingUnverified", "bindingRefuted"])
const AMBIGUOUS_OUTCOMES = new Set(["ambBoth", "ambDeclOnly"])

type Counters = {
  walls: number; extClaim: number; ambInFile: number; ambMulti: number
  nothingAnywhere: number; presentNotBound: number; defect: number
  crossFile: number; ownerDeclined: number; ownerRows: number
}
const empty = (): Counters => ({
  walls: 0, extClaim: 0, ambInFile: 0, ambMulti: 0, nothingAnywhere: 0,
  presentNotBound: 0, defect: 0, crossFile: 0, ownerDeclined: 0, ownerRows: 0,
})

const total = empty()
const byType = new Map<string, Counters>()
const familyOf = new Map<string, number>()
const kindOf = new Map<string, number>()
const ownerReasons = new Map<string, number>()
const topTargets = new Map<string, Map<string, number>>()
const bumpTop = (cls: string, t: string) => {
  let m = topTargets.get(cls)
  if (!m) topTargets.set(cls, (m = new Map()))
  if (m.size < 4000 || m.has(t)) m.set(t, (m.get(t) ?? 0) + 1)
}

/** THE TARGET'S SPELLING, as a DESCRIPTOR within a gate-declared class — never a re-classification. */
const C_KEYWORDS = new Set([
  "if", "else", "for", "while", "do", "switch", "case", "default", "break", "continue", "return",
  "goto", "sizeof", "typedef", "struct", "union", "enum", "class", "namespace", "template", "typename",
  "public", "private", "protected", "virtual", "override", "final", "static", "const", "constexpr",
  "mutable", "volatile", "inline", "explicit", "friend", "operator", "new", "delete", "this", "nullptr",
  "true", "false", "void", "int", "long", "short", "char", "bool", "float", "double", "unsigned",
  "signed", "auto", "decltype", "using", "try", "catch", "throw", "noexcept", "extern", "sizeof",
])
function familyOf_(t: string, type: string): string {
  const s = t.trim()
  if (s.length === 0) return "empty"
  if (C_KEYWORDS.has(s)) return "keyword-spelled"
  if (/[/\\]/.test(s) || /^[A-Za-z]:/.test(s)) return "path-shaped"
  if (s.startsWith("~")) return "destructor-shaped"
  if (s.includes("::")) return "scope-qualified"
  if (s.includes(".")) return "dot-qualified"
  if (s.startsWith("__")) return "compiler-reserved"
  if (s.startsWith("_")) return "underscore-led"
  if (/^[A-Z][A-Z0-9_]+$/.test(s)) return "macro-shaped"
  if (/^[A-Z]/.test(s)) return "type-shaped"
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s)) {
    // A bare lowercase name in a `calls` row is a member/free-function LEAF by construction.
    return type === "calls" ? "member-leaf" : "lowercase-bare"
  }
  return "other"
}

const note = (cls: string, type: string, target: string) => {
  familyOf.set(`${cls}\u0000${familyOf_(target, type)}`, (familyOf.get(`${cls}\u0000${familyOf_(target, type)}`) ?? 0) + 1)
  kindOf.set(`${cls}\u0000${type}`, (kindOf.get(`${cls}\u0000${type}`) ?? 0) + 1)
  if (cls === "nothingAnywhere") bumpTop(cls, target)
}

type T1 = { edges: number; resolved: number; ambDecl: number; unresolved: number; extOK: number; bindOK: number; causeOK: number }
const table1 = new Map<string, T1>()
let dumpRows = 0
let boundMarkers = 0
let shortRows = 0
let balanced = 0
let badNumeric = 0

for (const F of FILES) {
  const text = readFileSync(F, "utf8")
  for (const line of text.split("\n")) {
    if (line.startsWith("DUMP\tBOUND\tREACHED")) { boundMarkers++; continue }
    if (line.startsWith("DUMP\t")) {
      const p = line.split("\t")
      if (p.length < 13) { shortRows++; continue }
      const type = p[1]!, outcome = p[2]!, target = p[3]!
      if (!KNOWN_TYPES.has(type)) continue
      dumpRows++
      const decls = Number(p[9]); const own = p[10] === "Y"; const plain = p[11] === "Y"; const owner = p[12] === "Y"
      const reason = p[13] ?? ""
      const c = byType.get(type) ?? empty()
      byType.set(type, c)
      total.walls++
      if (EXTERNAL_OUTCOMES.has(outcome) || BINDING_OUTCOMES.has(outcome)) {
        c.extClaim++; total.extClaim++; note("extClaim", type, target); continue
      }
      if (owner) { c.ownerRows++; total.ownerRows++; if (reason) ownerReasons.set(reason, (ownerReasons.get(reason) ?? 0) + 1) }
      let cls: string
      if (owner && own && plain) {
        cls = "ownerDeclined"; c.ownerDeclined++
      } else if (decls === 0) {
        cls = "nothingAnywhere"; c.nothingAnywhere++
      } else if (AMBIGUOUS_OUTCOMES.has(outcome) && decls > 1) {
        if (own) { cls = "ambInFile"; c.ambInFile++ } else { cls = "ambMulti"; c.ambMulti++ }
      } else if (own && plain && !owner) {
        cls = "defect"; c.defect++
      } else {
        cls = "presentNotBound"; c.presentNotBound++
      }
      total[cls as keyof Counters]++
      note(cls, type, target)
      if (!Number.isFinite(decls)) badNumeric++
      else if (decls > 0 && !own) balanced++
    } else if (/^[a-z_]+ +\d/.test(line) && line.trim().split(/\s+/).length >= 15) {
      const parts = line.trim().split(/\s+/)
      const type = parts[0]!.toLowerCase()
      if (!KNOWN_TYPES.has(type)) continue
      const n = parts.slice(1).map(Number)
      if (n.some((x) => !Number.isFinite(x))) continue
      table1.set(type, { edges: n[0]!, resolved: n[1]!, ambDecl: n[4]!, unresolved: n[6]!, extOK: n[7]!, bindOK: n[9]!, causeOK: n[12]! })
    }
  }
}

// ── THE CONTROL: the slices' TABLE 1 sum must equal the declaration's own measured edges ───────────
const decl = JSON.parse(readFileSync("validation/m14/instruments/cpp/incoming-declaration.json", "utf8"))
const failures: string[] = []
if (boundMarkers > 0) failures.push(`${boundMarkers} BOUND marker(s) — the dump was TRUNCATED, so this split is a prefix, not the population`)
if (shortRows > 0) failures.push(`${shortRows} dump row(s) had < 13 fields — column schema changed`)
if (badNumeric > 0) failures.push(`${badNumeric} row(s) had a non-numeric decls column`)
for (const k of ALL_TYPES) {
  const mine = table1.get(k)?.edges ?? 0
  const theirs = decl.types[k]?.edges ?? 0
  if (mine !== theirs) failures.push(`${k}: slices report ${mine} edges, the declaration measured ${theirs}`)
}
if (dumpRows === 0) failures.push("no dump rows parsed at all")
if (failures.length > 0) {
  console.error("CONTROL DID NOT FIRE — refusing to split:")
  for (const f of failures) console.error(`  · ${f}`)
  process.exit(3)
}

const residualFromTable1 = [...table1.values()].reduce((n, r) => n + r.ambDecl + r.unresolved, 0)
const residualFromDump = total.ambInFile + total.ambMulti + total.nothingAnywhere + total.presentNotBound + total.defect + total.ownerDeclined
if (residualFromTable1 !== residualFromDump) {
  console.error(`CONTROL DID NOT FIRE — TABLE 1 residual ${residualFromTable1} vs dump-classified ${residualFromDump}`)
  process.exit(3)
}

const asObj = (m: Map<string, number>, cls: string): Record<string, number> => {
  const o: Record<string, number> = {}
  for (const [k, v] of m) { const [c, f] = k.split("\u0000"); if (c === cls) o[f!] = v }
  return o
}
const family: Record<string, Record<string, number>> = {}
const kind: Record<string, Record<string, number>> = {}
for (const cls of [...new Set([...familyOf.keys()].map((k) => k.split("\u0000")[0]!))]) {
  family[cls] = asObj(familyOf, cls); kind[cls] = asObj(kindOf, cls)
}
const top: Record<string, Array<[string, number]>> = {}
for (const [cls, m] of topTargets) top[cls] = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)

const out = {
  dumpRows, slices: FILES.length, boundMarkers,
  residual: residualFromTable1,
  total: { ...total },
  byType: Object.fromEntries([...byType].map(([k, v]) => [k, { ...v }])),
  ownerReasons: Object.fromEntries(ownerReasons),
  family, kind, topTargets: top,
  table1: Object.fromEntries([...table1].map(([k, v]) => [k, { ...v }])),
}
if (JSON_OUT) console.log(JSON.stringify(out, null, 1))
else {
  console.log(`cpp wall split — ${FILES.length} disjoint slice(s), ${dumpRows} dump rows, residual ${residualFromTable1}`)
  console.log(`slices reconcile to the declaration's edges for all ${ALL_TYPES.length} kinds — CONTROL FIRED\n`)
  console.log("kind          walls   extClaim  ambMulti  ambInFile  nothingAnyw  presentNB  ownerDecl  defect")
  console.log("-".repeat(94))
  for (const k of ALL_TYPES) {
    const c = byType.get(k); if (!c) continue
    console.log(`${k.padEnd(13)}${String(c.walls).padStart(6)}${String(c.extClaim).padStart(10)}${String(c.ambMulti).padStart(10)}${String(c.ambInFile).padStart(10)}${String(c.nothingAnywhere).padStart(12)}${String(c.presentNotBound).padStart(11)}${String(c.ownerDeclined).padStart(11)}${String(c.defect).padStart(8)}`)
  }
  console.log("-".repeat(94))
  console.log(`${"TOTAL".padEnd(13)}${String(total.walls).padStart(6)}${String(total.extClaim).padStart(10)}${String(total.ambMulti).padStart(10)}${String(total.ambInFile).padStart(10)}${String(total.nothingAnywhere).padStart(12)}${String(total.presentNotBound).padStart(11)}${String(total.ownerDeclined).padStart(11)}${String(total.defect).padStart(8)}`)
  console.log(`\nTHREE-TERM CONTROL (own=Y plain=Y owner=N): ${total.defect}  <- must be 0`)
  console.log(`owner-channel rows: ${total.ownerRows}  reasons: ${Object.entries(ownerReasons).sort((a,b)=>b[1]-a[1]).map(([r,c])=>`${r} ${c}`).join(" · ") || "(none)"}`)
  for (const cls of ["nothingAnywhere", "ambMulti"]) {
    const top6 = (top[cls] ?? []).slice(0, 8).map(([n, c]) => `${n}(${c})`).join(", ")
    const fam6 = Object.entries(family[cls] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([f, v]) => `${f} ${v}`).join(" · ")
    console.log(`\n${cls}: ${fam6}\n  top: ${top6}`)
  }
}
