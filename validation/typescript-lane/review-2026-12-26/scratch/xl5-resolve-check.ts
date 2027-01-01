import Database from "better-sqlite3"
const db = new Database(".ts-store-r5/projects/839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9/brain.db", { readonly: true })
const rows = db.prepare("SELECT source_file sf, to_file tf FROM brain_bridge_fact WHERE mechanism='import-path'").all() as any[]
const census = new Set((db.prepare("SELECT relative_path p FROM brain_file").all() as any[]).map(r => r.p as string))
const EXTS = [".ts", ".tsx", ".vue", ".js", ".jsx", ".mjs", ".cjs", ".json", ".scss", ".css", ".sass", ".less", ".d.ts"]
const IDX = ["/index.ts", "/index.tsx", "/index.vue", "/index.js", "/index.jsx", "/index.d.ts"]
const cands = (raw: string): string[] => {
  const r = raw.replace(/^\.\//, "")
  const out = [r]
  for (const e of EXTS) out.push(r + e)
  for (const e of IDX) out.push(r + e)
  return out
}
let hit = 0, byExt: Record<string, number> = {}, tsEsm = 0
for (const r of rows) {
  if (!r.tf || census.has(r.tf)) continue
  const c = cands(r.tf).find(x => census.has(x))
  if (c) { hit++; const e = c.slice(r.tf.length); byExt[e] = (byExt[e] ?? 0) + 1 }
  if (/\.(js|jsx|mjs|cjs)$/.test(r.tf)) {
    const base = r.tf.replace(/\.[^.]+$/, "")
    const m = [".ts", ".tsx", ".vue", ".d.ts"].find(e => census.has(base + e))
    if (m) tsEsm++
  }
}
console.log({ hit, byExt, tsEsm })
