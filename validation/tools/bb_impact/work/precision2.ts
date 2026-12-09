// IMP precision, SPLIT BY `via` (exact vs owner-cascade member), plus a false-NEGATIVE probe.
// Ground truth = source read from disk at the reported call site.
import { readFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))

const proj = process.argv[2] ?? "<corpus-root>/SampleApp"
const symbols = (process.argv[3] ?? "formatAmount").split(",")
const h = (createToolHandlers() as any).bb_impact
const pid = getProjectId(proj)
const cache = new Map<string, string[]>()
function lines(f: string): string[] | null {
  if (cache.has(f)) return cache.get(f)!
  try { const l = readFileSync(f, "utf8").split("\n"); cache.set(f, l); return l } catch { return null }
}
const out: any[] = []
for (const sym of symbols) {
  const t0 = Date.now()
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  const ms = Date.now() - t0
  if (r.isError) { out.push({ sym, ms, error: r.content.map((i: any) => i.text).join("\n") }); continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const rootName = j.data.root.name as string
  const buckets: Record<string, { verified: number; unverified: number; noLine: number; missing: number; misses: any[] }> = {}
  for (const d of j.data.impact as any[]) {
    if (d.depth !== 0) continue
    const bucket = d.via === "member" ? "member" : "exact"
    const b = (buckets[bucket] ??= { verified: 0, unverified: 0, noLine: 0, missing: 0, misses: [] })
    const ln = d.callSite?.line
    if (!ln || !d.filePath) { b.noLine++; continue }
    const L = lines(d.filePath)
    if (L === null) { b.missing++; continue }
    const win = [L[ln - 2] ?? "", L[ln - 1] ?? "", L[ln] ?? ""].join(" ")
    const memberName = d.viaMember?.memberName ?? d.viaMember?.name ?? null
    const hit = win.includes(rootName) || (memberName !== null && win.includes(memberName))
    if (hit) b.verified++
    else { b.unverified++; if (b.misses.length < 6) b.misses.push({ file: d.filePath.replace(proj + "/", ""), line: ln, caller: d.name, member: memberName, rel: d.relationshipType, text: (L[ln - 1] ?? "").trim().slice(0, 100) }) }
  }
  const summ: any = {}
  for (const [k, v] of Object.entries(buckets)) {
    const checked = v.verified + v.unverified
    summ[k] = { ...v, precision: checked > 0 ? +(v.verified / checked).toFixed(3) : null }
  }
  out.push({
    sym, ms, nameMatches: j.data.rootMatch?.nameMatches, rootFile: j.data.root.file,
    rootType: j.data.root.symbolType, cascade: j.summary.cascade,
    shownCount: j.summary.shownCount, directCount: j.summary.directCount,
    totalCountIfKnown: j.summary.totalCountIfKnown, truncated: j.summary.truncated,
    buckets: summ,
  })
}
console.log(JSON.stringify(out, null, 1))
