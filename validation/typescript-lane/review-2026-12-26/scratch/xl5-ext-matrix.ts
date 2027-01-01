import Database from "better-sqlite3"
const PID = "839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9"
const db = new Database(`.ts-store-r5/projects/${PID}/brain.db`, { readonly: true })
const q = (s: string, ...p: any[]) => db.prepare(s).all(...p) as any[]
const files = new Map(q(`select relative_path p, language l from brain_file`).map((r: any) => [r.p as string, (r.l as string).toLowerCase()]))
const facts = q(`select source_file sf, to_name tn, to_file tf, source_language sl from brain_bridge_fact where mechanism='import-path'`)
const PROBE = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".vue", ".svelte", ".json", ".scss", ".css", ".sass", ".less", ".py", ".go", ".rs", ".java", ".kt", ".cs", ".c", ".cpp", ".h", ".hpp", ".rb", ".php", ".swift", ".dart", ".lua", ".sh"]
const INDEX = ["index.ts", "index.tsx", "index.js", "index.jsx", "index.mjs", "index.cjs", "index.vue", "__init__.py"]
const fam = (l: string) => l === "tsx" ? "typescript" : l === "jsx" ? "javascript" : l
function norm(p: string): string {
  const out: string[] = []
  for (const s of p.split("/")) { if (s === "" || s === ".") continue; if (s === "..") out.pop(); else out.push(s) }
  return out.join("/")
}
function baseOf(fact: any): { base: string | null; ext: string } {
  const raw = String(fact.tf ?? fact.tn ?? "").replace(/\\/g, "/")
  if (raw === "") return { base: null, ext: "" }
  const src = String(fact.sf).replace(/\\/g, "/")
  const dir = src.includes("/") ? src.slice(0, src.lastIndexOf("/")) : ""
  const rel = raw.startsWith("./") || raw.startsWith("../") ? (dir ? `${dir}/${raw}` : raw) : raw
  const normed = norm(rel)
  const base = normed.slice(normed.lastIndexOf("/") + 1)
  const dot = base.lastIndexOf(".")
  return { base: normed, ext: dot > 0 ? base.slice(dot).toLowerCase() : "" }
}
let exact = 0, noExact = 0
const unique: Record<string, number> = {}, ambiguous: Record<string, number> = {}, none: Record<string, number> = {}
const ambEx: string[][] = []
for (const f of facts) {
  const { base, ext } = baseOf(f)
  if (!base) continue
  if (files.has(base)) { exact++; continue }
  noExact++
  const cands = new Set<string>()
  for (const e of PROBE) { if (files.has(base + e)) cands.add(base + e) }
  if (!ext) { for (const idx of INDEX) { const c = base + "/" + idx; if (files.has(c)) cands.add(c) } }
  // ESM substitution: x.js -> x.ts, x.tsx, x.vue, x.d.ts
  if ([".js", ".jsx", ".mjs", ".cjs"].includes(ext)) {
    const stem = base.slice(0, base.length - ext.length)
    for (const e of [".ts", ".tsx", ".vue", ".d.ts", ".jsx"]) if (files.has(stem + e)) cands.add(stem + e)
  }
  const list = [...cands]
  const srcLang = files.get(f.sf) ?? f.sl
  const cross = list.map((c) => ({ c, tl: files.get(c) ?? "" })).filter((x) => fam(srcLang) !== fam(x.tl))
  if (list.length === 0) { none[String(srcLang)] = (none[String(srcLang)] ?? 0) + 1 }
  else if (list.length === 1) {
    if (cross.length > 0) { const k = `${fam(srcLang)}->${fam(cross[0].tl)}`; unique[k] = (unique[k] ?? 0) + 1 }
  } else {
    // ambiguous: pick by precedence .ts/.tsx/.js/json before .vue? classify
    const firstByOrder = PROBE.map((e) => base + e).find((c) => files.has(c)) ?? null
    const first = firstByOrder ?? list[0]
    const tl = files.get(first)
    const k = `${fam(srcLang)}->${fam(tl)}`
    ambiguous[k] = (ambiguous[k] ?? 0) + 1
    if (ambEx.length < 12) ambEx.push([f.sf, f.tn, list.join(" | "), first])
  }
}
console.log({ exact, noExact, unique, ambiguous, none })
console.log("ambiguous examples:")
for (const e of ambEx) console.log("  ", JSON.stringify(e))
