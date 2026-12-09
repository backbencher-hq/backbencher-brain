// PATT-010 audit, stage 4: SAME-FILE call sites.
//
// The engine's ID channel needs an ANCHORED edge (target_symbol_id present). On this
// index a large share of calls are stored as ANCHORED-SOURCE / UNANCHORED-TARGET rows
// (`source_symbol_id` set, `target_external` set, `target_symbol_id` NULL), so the ID
// channel cannot clear them and the NAME channel has to. That makes the name channel
// load-bearing rather than a fallback.
//
// This stage answers the question a human reviewer asks first: "is this symbol CALLED
// anywhere in its own file?" — textually, on an executable line, other than its own
// declaration. A symbol called in its own file is not dead code under any reading.
//
// Usage: npx tsx audit-samefile.mts <repoRoot> <census.json> <out.json>
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"

const [repoRoot, censusPath, outPath] = process.argv.slice(2)
const ROOT = resolve(repoRoot!)
const census = JSON.parse(readFileSync(censusPath, "utf8"))
const cache = new Map<string, string[] | null>()

function lines(rel: string): string[] | null {
  if (cache.has(rel)) return cache.get(rel)!
  const p = resolve(ROOT, rel)
  let v: string[] | null = null
  if (existsSync(p)) {
    try { v = readFileSync(p, "utf8").split("\n") } catch { v = null }
  }
  cache.set(rel, v)
  return v
}

// A line is a non-declaration, non-comment mention when it names the symbol in a
// position that reads as a USE: followed by "(", preceded by "." or start-of-token,
// or listed bare in an export/import/registration position.
const isComment = (t: string): boolean => {
  const s = t.trim()
  return s.startsWith("//") || s.startsWith("#") || s.startsWith("--") || s.startsWith("*") || s.startsWith("/*") || s.startsWith("///")
}

function findSameFileUses(rel: string, declLine: number, name: string): Array<{ line: number; text: string; kind: string }> {
  const t = lines(rel)
  if (!t) return []
  const out: Array<{ line: number; text: string; kind: string }> = []
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const callRe = new RegExp(`(^|[^A-Za-z0-9_$])${escaped}\\s*\\(`)
  const dotRe = new RegExp(`\\.${escaped}\\b`)
  const bareRe = new RegExp(`(^|[^A-Za-z0-9_$.])${escaped}([^A-Za-z0-9_$]|$)`)
  for (let i = 0; i < t.length; i++) {
    const raw = t[i]
    if (!raw.includes(name)) continue
    if (isComment(raw)) continue
    const lineNo = i + 1
    // The declaration itself (and its own multi-line signature) is not a use.
    if (Math.abs(lineNo - declLine) <= 0) continue
    let kind = ""
    if (callRe.test(raw)) kind = "call"
    else if (dotRe.test(raw)) kind = "member"
    else if (bareRe.test(raw)) kind = "bare"
    if (!kind) continue
    // A declaration of the same name elsewhere (e.g. an interface stub) is not a use.
    if (/^\s*(def|function|class|fn|func|void|int|Future<|Widget|String|static)\b/.test(raw) && raw.includes(`${name}(`)) {
      // still a declaration -- skip only when it is a DECLARATION line
      if (new RegExp(`\\b(def|function|class|fn|func)\\s+${escaped}\\b`).test(raw)) continue
    }
    out.push({ line: lineNo, text: raw.trim().slice(0, 160), kind })
  }
  return out
}

const findings = census.findings as any[]
const results = findings.map((f) => {
  if (!f.symbol) return { ...f, sameFileUses: [] as any[] }
  return { ...f, sameFileUses: findSameFileUses(f.file, f.line, f.symbol) }
})

const withUse = results.filter((r) => r.sameFileUses.length > 0)
const byRule: Record<string, { total: number; sameFile: number }> = {}
for (const r of results) {
  byRule[r.rule] ??= { total: 0, sameFile: 0 }
  byRule[r.rule].total++
  if (r.sameFileUses.length > 0) byRule[r.rule].sameFile++
}
const withSymbol = results.filter((r) => r.symbol)
writeFileSync(outPath, JSON.stringify({
  summary: {
    total: results.length,
    symbolCandidates: withSymbol.length,
    calledInOwnFile: withUse.length,
    sharePct: Number(((withUse.length / withSymbol.length) * 100).toFixed(1)),
    byRule,
  },
  results,
}, null, 1))
console.log(JSON.stringify({
  symbolCandidates: withSymbol.length,
  calledInOwnFile: withUse.length,
  sharePct: Number(((withUse.length / withSymbol.length) * 100).toFixed(1)),
  byRule,
}, null, 1))
