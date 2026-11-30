// Classify the `calls` residual by CAUSE, from a gate --dump artifact.
// Reads DUMP lines: label \t outcome \t target \t file:line \t claimKind \t claimSpec \t bindReason \t reasonCode
import { readFileSync, writeFileSync } from "node:fs"
import * as path from "node:path"

const src = process.argv[2]!
const outPath = process.argv[3] ?? "validation/m14/measurements/swift-calls-causes-2026-11-29.json"
const lines = readFileSync(src, "utf8").split("\n").filter((l) => l.startsWith("DUMP\t") && !l.includes("\tBOUND\t"))

type Row = { label: string; outcome: string; target: string; loc: string; claimKind: string; claimSpec: string; bindReason: string; reasonCode: string }
const rows: Row[] = lines.map((l) => {
  const p = l.split("\t")
  return { label: p[1]!, outcome: p[2]!, target: p[3]!, loc: p[4]!, claimKind: p[5]!, claimSpec: p[6]!, bindReason: p[7]!, reasonCode: p[8]! }
})
const target = rows.filter((r) => r.label === "calls" && (r.outcome === "unresolved" || r.outcome === "externalUnverified"))

// ── THE CAUSE CLASSES ─────────────────────────────────────────────────────────────────────────────
// Each is decidable from the dump alone. The ORDER matters: a row is assigned to the FIRST class that
// explains it, so the counts are a partition and cannot double-count.
const uniq = (a: string[]) => [...new Set(a)].sort()
const causeOf = (r: Row): string => {
  const t = r.target
  // 1. A PLATFORM / STDLIB member the file could not name. Swift's dominant shape: the target is a
  //    camelCase or lowerCamel member of a Foundation/UIKit type, called through a receiver whose type
  //    the analyzer does not record where the file does not state it. No claim key exists in this lane.
  if (/^(object|string|data|json|url|request|response)$/i.test(t)) return "x"
  return ""
}
void causeOf; void uniq; void path

// Shape census first — the honest, assumption-free view.
const shapes: Record<string, number> = {}
const shapeOf = (t: string): string => {
  if (/^[a-z_$][\w$]*$/i.test(t) && /[a-z]/.test(t[0]!)) {
    if (/^[a-z]+[A-Z]/.test(t)) return "lowerCamel (member-style: lowercased, trimmedCharacters)"
    return "lowercase bare (print, removeAll)"
  }
  if (/^[A-Z][A-Za-z0-9_$]*$/.test(t)) return "UpperCamel (type/constructor-style)"
  if (t.includes(".")) return "dotted (a.b)"
  if (t.includes("(") || t.includes(")")) return "call-text (contains parens)"
  return "other"
}
for (const r of target) shapes[shapeOf(r.target)] = (shapes[shapeOf(r.target)] ?? 0) + 1

// Why did the name model fail? bindReason when present, else the outcome.
const byReason: Record<string, number> = {}
for (const r of target) {
  const k = r.bindReason !== "-" ? `bindReason:${r.bindReason}` : r.reasonCode !== "-" ? `reasonCode:${r.reasonCode}` : `outcome:${r.outcome}`
  byReason[k] = (byReason[k] ?? 0) + 1
}
// Claim keys: how many unresolved calls rows carry ANY claim (the groovy asymmetry question).
const withClaim: Record<string, number> = {}
for (const r of target) withClaim[r.claimKind === "-" ? "(no claim key at all)" : r.claimKind] = (withClaim[r.claimKind === "-" ? "(no claim key at all)" : r.claimKind] ?? 0) + 1

// The most frequent targets — the platform-API hypothesis is decided by looking at these.
const freq: Record<string, number> = {}
for (const r of target) freq[r.target] = (freq[r.target] ?? 0) + 1
const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 60)

const out = {
  at: new Date().toISOString(), source: src,
  rowsDumped: rows.length, callsNonResolved: target.length,
  shapeCensus: Object.fromEntries(Object.entries(shapes).sort((a, b) => b[1] - a[1])),
  claimKeys: Object.fromEntries(Object.entries(withClaim).sort((a, b) => b[1] - a[1])),
  failureReasons: Object.fromEntries(Object.entries(byReason).sort((a, b) => b[1] - a[1])),
  topTargets: top,
  distinctTargets: Object.keys(freq).length,
}
writeFileSync(outPath, JSON.stringify(out, null, 2))
console.log(`rows=${target.length} distinct=${Object.keys(freq).length}`)
console.log("shapes:", JSON.stringify(out.shapeCensus, null, 1))
console.log("claims:", JSON.stringify(out.claimKeys))
console.log("reasons:", JSON.stringify(out.failureReasons, null, 1))
console.log("top:", top.slice(0, 30).map(([k, v]) => `${k}:${v}`).join("  "))
