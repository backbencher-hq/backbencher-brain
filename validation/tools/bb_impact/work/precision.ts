// IMP precision: does every REPORTED direct dependent actually reference the root?
// Ground truth is the SOURCE, read from disk at the reported call site.
import { readFileSync, existsSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))

const proj = process.argv[2] ?? "<corpus-root>/SampleApp"
const symbols = (process.argv[3] ?? "formatAmount").split(",")
const h = (createToolHandlers() as any).bb_impact
const pid = getProjectId(proj)
const fileLines = new Map<string, string[]>()
function lines(f: string): string[] | null {
  if (fileLines.has(f)) return fileLines.get(f)!
  try { const l = readFileSync(f, "utf8").split("\n"); fileLines.set(f, l); return l } catch { return null }
}

const out: any[] = []
for (const sym of symbols) {
  const t0 = Date.now()
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  const ms = Date.now() - t0
  if (r.isError) { out.push({ sym, ms, error: r.content.map((i: any) => i.text).join("\n") }); continue }
  const json = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const deps = json.data.impact as any[]
  const direct = deps.filter((d) => d.depth === 0)
  const rootName = json.data.root.name as string
  const nameMatches = json.data.rootMatch?.nameMatches
  let verified = 0, unverified = 0, noLine = 0, fileMissing = 0, windowed = 0
  const misses: any[] = []
  const seenFileLine = new Set<string>()
  for (const d of direct) {
    const ln = d.callSite?.line
    if (!ln || !d.filePath) { noLine++; continue }
    const key = `${d.filePath}:${ln}`
    if (seenFileLine.has(key)) continue
    seenFileLine.add(key)
    const L = lines(d.filePath)
    if (L === null) { fileMissing++; continue }
    // ±1 window: a call may be split across lines
    const win = [L[ln - 2] ?? "", L[ln - 1] ?? "", L[ln] ?? ""].join(" ")
    if (win.includes(rootName)) verified++
    else if (win.includes(`.${rootName}`)) verified++
    else { unverified++; misses.push({ file: d.filePath.replace(proj + "/", ""), line: ln, caller: d.name, text: (L[ln - 1] ?? "").trim().slice(0, 110) }) }
  }
  out.push({
    sym, ms, isError: false, nameMatches, rootFile: json.data.root.file,
    shownCount: json.summary.shownCount, directCount: json.summary.directCount,
    totalCountIfKnown: json.summary.totalCountIfKnown, truncated: json.summary.truncated,
    directRows: direct.length, distinctDirectSites: seenFileLine.size,
    verified, unverified, noLine, fileMissing,
    precisionOfChecked: verified + unverified > 0 ? +(verified / (verified + unverified)).toFixed(3) : null,
    misses: misses.slice(0, 12),
  })
}
console.log(JSON.stringify(out, null, 1))
