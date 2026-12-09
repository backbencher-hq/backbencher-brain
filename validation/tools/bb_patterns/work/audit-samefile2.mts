// PATT-010 audit stage 4b: same-file call sites, EXCLUDING the candidate's own
// declaration span as the index recorded it. Without the span, a constructor's own
// parameter list reads as a "call" and inflates the result; with it, a mention is a
// use only when it lies outside the declaration the index stored.
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { resolve } from "node:path"
const [repoRoot, censusPath, spansPath, outPath] = process.argv.slice(2)
const ROOT = resolve(repoRoot!)
const census = JSON.parse(readFileSync(censusPath, "utf8"))
const spans = JSON.parse(readFileSync(spansPath, "utf8")) as Record<string, { ls: number; le: number }>
const cache = new Map<string, string[] | null>()
function lines(rel: string): string[] | null {
  if (cache.has(rel)) return cache.get(rel)!
  const p = resolve(ROOT, rel)
  let v: string[] | null = null
  if (existsSync(p)) { try { v = readFileSync(p, "utf8").split("\n") } catch { v = null } }
  cache.set(rel, v); return v
}
const isComment = (t: string) => { const s = t.trim(); return s.startsWith("//")||s.startsWith("#")||s.startsWith("--")||s.startsWith("*")||s.startsWith("/*")||s.startsWith("///") }
const findings = census.findings as any[]
const results = findings.map((f) => {
  if (!f.symbol) return { ...f, sameFileUses: [] as any[] }
  const span = spans[`${f.file}:${f.symbol}:${f.line}`]
  const t = lines(f.file)
  if (!t) return { ...f, sameFileUses: [] as any[] }
  const name = f.symbol as string
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const callRe = new RegExp(`(^|[^A-Za-z0-9_$])${esc}\\s*\\(`)
  const memberRe = new RegExp(`\\.${esc}\\b`)
  const uses: any[] = []
  for (let i = 0; i < t.length; i++) {
    const raw = t[i]
    if (!raw.includes(name)) continue
    const lineNo = i + 1
    if (span && lineNo >= span.ls && lineNo <= span.le) continue  // inside own declaration
    if (isComment(raw)) continue
    let kind = ""
    if (callRe.test(raw)) kind = "call"
    else if (memberRe.test(raw)) kind = "member"
    if (!kind) continue
    // a re-declaration of the same name (interface stub / forward decl) is not a use
    if (new RegExp(`\\b(def|function|class|fn|func|interface|struct)\\s+${esc}\\b`).test(raw)) continue
    if (new RegExp(`^\\s*(const|final|var|let)\\s+${esc}\\s*[=({]`).test(raw)) continue
    uses.push({ line: lineNo, text: raw.trim().slice(0, 160), kind })
  }
  return { ...f, span: span ?? null, sameFileUses: uses }
})
const sym = results.filter((r) => r.symbol)
const withUse = sym.filter((r) => r.sameFileUses.length > 0)
const byRule: Record<string, { total: number; sameFile: number }> = {}
for (const r of results) { byRule[r.rule] ??= { total: 0, sameFile: 0 }; byRule[r.rule].total++; if (r.sameFileUses.length > 0) byRule[r.rule].sameFile++ }
writeFileSync(outPath, JSON.stringify({ summary: { symbolCandidates: sym.length, calledInOwnFile: withUse.length, sharePct: Number(((withUse.length / sym.length) * 100).toFixed(1)), byRule }, results }, null, 1))
console.log(JSON.stringify({ symbolCandidates: sym.length, calledInOwnFile: withUse.length, sharePct: Number(((withUse.length / sym.length) * 100).toFixed(1)), byRule }, null, 1))
