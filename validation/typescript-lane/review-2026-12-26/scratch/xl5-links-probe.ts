import Database from "better-sqlite3"
const db = new Database(".ts-store-r5/projects/839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9/brain.db", { readonly: true })
process.env.BB_DATA_DIR = ".ts-store-r5"
process.env.BB_NO_AUTO_REFRESH = "1"
const { pairBridgeFacts } = await import("../../../../src/ast/bridge-contract.ts")
const rows = db.prepare(`SELECT id, mechanism, role, evidence_kind, certainty, contract_key, from_kind, from_name, from_file, from_line, from_method, to_kind, to_name, to_file, to_line, to_method, witness, line, source_file, source_language, target_language FROM brain_bridge_fact WHERE project_id=?`).all("839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9") as any[]
const census = new Set((db.prepare("SELECT relative_path p FROM brain_file WHERE project_id=?").all("839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9") as any[]).map(r => r.p as string))
const mapped = rows.map(r => ({ id: r.id, language: r.source_language ?? null, fact: { mechanism: r.mechanism, role: r.role, evidenceKind: r.evidence_kind, certainty: r.certainty, contractKey: r.contract_key ?? undefined, from: { kind: r.from_kind, name: r.from_name, file: r.from_file ?? undefined, line: r.from_line ?? undefined, method: r.from_method ?? undefined }, to: { kind: r.to_kind, name: r.to_name, file: r.to_file ?? undefined, line: r.to_line ?? undefined, method: r.to_method ?? undefined }, witness: r.witness ?? undefined, line: r.line ?? undefined, sourceLanguage: r.source_language ?? undefined, targetLanguage: r.target_language ?? undefined } as any }))
const pairings = pairBridgeFacts(mapped as any, { knownFiles: census })
console.log("stored facts", rows.length, "pairings with census", pairings.length)
const byLang: Record<string, number> = {}
for (const p of pairings) { const k = `${p.defineLanguage}->${p.requestLanguage}`; byLang[k] = (byLang[k] ?? 0) + 1 }
console.log("pairings by lang", byLang)
const sample = pairings.filter(p => p.defineLanguage === "vue").slice(0, 5).map(p => { const f = rows.find(r => r.id === p.defineFactId); return [f?.source_file, f?.to_name, f?.to_file] })
console.log("vue->ts sample", sample)
// Could extension expansion add links?
const EXTS = [".ts", ".tsx", ".vue", ".js", ".jsx", ".mjs", ".cjs", ".json", ".scss", ".css", ".sass", ".less", ".d.ts"]
const IDX = ["/index.ts", "/index.tsx", "/index.vue", "/index.js", "/index.jsx", "/index.d.ts"]
const resolve = (raw: string): string | null => {
  let r = raw.replace(/^\.\//, "")
  if (census.has(r)) return r
  for (const e of EXTS) if (census.has(r + e)) return r + e
  for (const e of IDX) if (census.has(r + e)) return r + e
  if (/\.(js|jsx|mjs|cjs)$/.test(r)) { const base = r.replace(/\.[^.]+$/, ""); for (const e of [".ts", ".tsx", ".vue", ".d.ts"]) if (census.has(base + e)) return base + e }
  return null
}
const fam = (x: string | null | undefined) => { const l = String(x ?? "").toLowerCase(); if (l === "tsx" || l === "mts" || l === "cts") return "typescript"; if (l === "jsx" || l === "mjs" || l === "cjs") return "javascript"; return l }
const langOf = new Map((db.prepare("SELECT relative_path p, COALESCE(language,'') l FROM brain_file WHERE project_id=?").all("839b8bf3567d6d209e59b0a0555b0d7f82eaa0e9") as any[]).map(r => [r.p as string, (r.l as string).toLowerCase()]))
const existing = new Set(pairings.map(p => { const f = rows.find(r => r.id === p.defineFactId); return f?.source_file + "|" + f?.to_file }))
let added = 0; const addBy: Record<string, number> = {}; const addEx: string[][] = []
for (const r of rows) {
  if (r.mechanism !== "import-path") continue
  if (existing.has(r.source_file + "|" + r.to_file)) continue
  const t = resolve(r.to_file ?? "")
  if (!t) continue
  const sl = langOf.get(r.source_file) ?? r.source_language
  const tl = langOf.get(t) ?? ""
  if (fam(sl) && fam(tl) && fam(sl) !== fam(tl)) { added++; const k = `${fam(sl)}->${fam(tl)}`; addBy[k] = (addBy[k] ?? 0) + 1; if (addEx.length < 10) addEx.push([r.source_file, r.to_name, t, fam(sl), fam(tl)]) }
}
console.log("MISSED cross-family links if extension expansion applied:", added, addBy)
console.log(addEx)
