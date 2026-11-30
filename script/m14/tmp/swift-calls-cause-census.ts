// WHY ARE SWIFT `calls` TARGETS UNRESOLVED? A cause census from the corpus itself.
//
// The gate's `unresolved` means its name model found no declaration for the target. This probe
// reproduces that determination directly — parse a whole repository, collect EVERY declared name,
// then ask of each `calls` target: is it declared anywhere here? The undeclared ones are the residual,
// and their SHAPE is the cause table. No gate overhead, so it answers in one parse pass.
import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import * as path from "node:path"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv.find((a) => a.startsWith("--repo="))?.slice(7) ?? "alamofire"
const outPath = process.argv[2] ?? `validation/m14/measurements/swift-calls-causes-${repo}-2026-11-29.json`
const dir = path.join(CR, repo)
const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\0").filter((f) => f.endsWith(".swift"))

await getParser("swift")
const declared = new Set<string>()
const memberDeclared = new Set<string>()
const calls: Array<{ tgt: string; src: string; file: string }> = []
let parsed = 0, fallback = 0
for (const rel of files) {
  let r: any
  try { r = await (parseFile as any)(path.join(dir, rel), dir) } catch { continue }
  if (r?.fallback) { fallback++; continue }
  parsed++
  for (const s of r.symbols ?? []) {
    if (!s?.name) continue
    declared.add(String(s.name))
    if (s.ownerName) memberDeclared.add(String(s.name))
  }
  for (const e of r.relationships ?? []) {
    if (String(e?.type) !== "calls") continue
    calls.push({ tgt: String(e.target ?? ""), src: String(e.source ?? ""), file: rel })
  }
}

const resolved = calls.filter((c) => declared.has(c.tgt))
const residual = calls.filter((c) => !declared.has(c.tgt))
const freq: Record<string, number> = {}
for (const c of residual) freq[c.tgt] = (freq[c.tgt] ?? 0) + 1

// ── THE CAUSE CLASSES, decided from the SPELLING alone and mutually exclusive ────────────────────
// Ordered: first match wins, so the counts are a partition.
function shapeOf(t: string): string {
  if (t.length === 0) return "empty target"
  if (/\s|[()\[\]{}]/.test(t)) return "not-an-identifier (whitespace/brackets)"
  if (t.includes(".")) return "dotted member path"
  if (/^[A-Z][A-Za-z0-9_]*$/.test(t)) return "UpperCamel (type-like)"
  if (/^[a-z][a-z0-9_]*$/.test(t)) return /^[a-z]+[A-Z]/.test(t) ? "lowerCamel (member-style)" : "lowercase bare"
  if (/^_[A-Za-z0-9_]+$/.test(t)) return "underscore-prefixed (private/spi)"
  if (/^[a-z]+[A-Z]/.test(t)) return "lowerCamel (member-style)"
  return "other"
}
const shapes: Record<string, number> = {}
for (const c of residual) { const k = shapeOf(c.tgt); shapes[k] = (shapes[k] ?? 0) + 1 }
const top = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 80)

// A Platform-API heuristic that is CHECKED, not assumed: Swift's Foundation/UIKit surface is
// overwhelmingly lowerCamel members and UpperCamel types whose SPELLING is conventional. We report
// the top targets so a reader can judge; the class name is a hypothesis with the evidence beside it.
const out = {
  at: new Date().toISOString(), repo, filesTotal: files.length, filesParsed: parsed, filesFallback: fallback,
  declaredNames: declared.size, declaredMemberNames: memberDeclared.size,
  callsTotal: calls.length, callsTargetDeclared: resolved.length, callsTargetUndeclared: residual.length,
  residualRate: calls.length > 0 ? +(residual.length / calls.length).toFixed(4) : 0,
  shapeCensus: Object.fromEntries(Object.entries(shapes).sort((a, b) => b[1] - a[1])),
  distinctUndeclaredTargets: Object.keys(freq).length,
  topUndeclaredTargets: top,
  note: "A target counts as DECLARED when any symbol in this repository carries that name — the gate's own question, asked directly. The shape census is the cause table: a lowerCamel member-style target declared nowhere here is a member of a type this project does not declare (the platform-API class), while an UpperCamel one is a type the project does not declare.",
}
writeFileSync(outPath, JSON.stringify(out, null, 2))
console.log(`parsed ${parsed}/${files.length} (fallback ${fallback})  declared ${declared.size}`)
console.log(`calls ${calls.length} → declared ${resolved.length} · UNDECLARED ${residual.length} (${(100*out.residualRate).toFixed(1)}%)`)
console.log("shapes:", JSON.stringify(out.shapeCensus, null, 1))
console.log("top undeclared:", top.slice(0, 45).map(([k, v]) => `${k}(${v})`).join(" "))
