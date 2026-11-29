// THE GROOVY RESIDUAL, CLASSIFIED BY NAMED CAUSE. Reads the gate's own `--dump` TSV — the gate is the
// classifier, this file only counts what it already decided, so no second opinion is invented.
//
// THE QUESTION THE TABLE HAS TO ANSWER: is the residual DOTTED (a module path — the shape an
// import/namespace claim can reach) or BARE (a member name — the shape it cannot)?
import { readFileSync } from "node:fs"

const path = process.argv[2]
if (!path) { console.error("usage: bun groovy-residual-census.mts <dump.txt>"); process.exit(2) }
const LABELS = ["calls", "references", "uses", "instantiates", "imports", "decorates", "extends", "implements"]

interface Row { label: string; outcome: string; target: string; file: string; line: string; claim: string }
const rows: Row[] = []
for (const L of readFileSync(path, "utf8").split("\n")) {
  if (!L.startsWith("DUMP\t")) continue
  const p = L.split("\t")
  if (p.length < 6) continue
  if (p[1] === "BOUND") continue
  rows.push({ label: p[1], outcome: p[2], target: p[3], file: p[4] ?? "", line: p[4] ?? "", claim: p[5] ?? "-" })
}

const isDotted = (t: string): boolean => /[.:]/.test(t) && !t.startsWith("(")
const rootOf = (t: string): string => {
  const cleaned = t.replace(/\(.*$/, "")
  const segs = cleaned.split(/[.:]/).filter(Boolean)
  return segs.length > 1 ? segs[0] : ""
}

console.log(`dump: ${path}`)
console.log(`non-resolved rows: ${rows.length}`)
console.log()
console.log("PER LABEL — dotted (claim-reachable) against bare (claim-unreachable)")
console.log(`${"label".padEnd(13)} ${"rows".padStart(8)} ${"dotted".padStart(8)} ${"dot%".padStart(6)} ${"bare".padStart(8)} ${"distinct".padStart(9)} ${"dRoots".padStart(7)}`)
const perLabel = new Map<string, { rows: number; dotted: number; bare: number; names: Set<string>; roots: Set<string> }>()
for (const r of rows) {
  let s = perLabel.get(r.label)
  if (!s) { s = { rows: 0, dotted: 0, bare: 0, names: new Set(), roots: new Set() }; perLabel.set(r.label, s) }
  s.rows++
  s.names.add(r.target)
  if (isDotted(r.target)) { s.dotted++; const rt = rootOf(r.target); if (rt) s.roots.add(rt) }
  else s.bare++
}
const order = [...perLabel.entries()].sort((a, b) => b[1].rows - a[1].rows)
for (const [label, s] of order) {
  console.log(
    `${label.padEnd(13)} ${String(s.rows).padStart(8)} ${String(s.dotted).padStart(8)} ` +
    `${(s.dotted / s.rows * 100).toFixed(1).padStart(6)} ${String(s.bare).padStart(8)} ` +
    `${String(s.names.size).padStart(9)} ${String(s.roots.size).padStart(7)}`,
  )
}
console.log()
// THE ROOTS, so a namespace claim's candidate list is visible rather than guessed.
for (const label of ["references", "calls", "uses", "instantiates"]) {
  const s = perLabel.get(label)
  if (!s) continue
  const counts = new Map<string, number>()
  for (const r of rows) {
    if (r.label !== label || !isDotted(r.target)) continue
    const rt = rootOf(r.target)
    if (rt) counts.set(rt, (counts.get(rt) ?? 0) + 1)
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)
  console.log(`${label} — top dotted ROOTS (${counts.size} distinct):`)
  for (const [rt, c] of top) console.log(`  ${String(c).padStart(6)}  ${rt}`)
  console.log()
}
