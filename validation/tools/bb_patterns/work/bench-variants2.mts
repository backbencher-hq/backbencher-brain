import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const tp: Record<string,string> = {}
const tl = USAGE.map((t,i)=>{tp[`t${i}`]=t; return `@t${i}`}).join(",")
const BIND = { projectId, minConf: 0.7, ...tp }
const GATE = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN = `${GATE} IS NULL`
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const COV = "INDEXED BY brain_rel_pattern_cover_idx"
const T: Array<[string,number,string]> = []
const time = (l: string, extra: string, fn: ()=>any) => { const t0=performance.now(); const r=fn(); T.push([l, performance.now()-t0, extra]); return r }
const cnt = (l:string, sql:string) => { const r = time(l, "", () => db.prepare(sql).get(BIND)) as any; return Object.values(r)[0] as number }

const usageRows = cnt("count-usage-rows", `SELECT COUNT(*) c FROM brain_relationship r ${COV} WHERE ${uf}`)
const cleanRows = cnt("count-clean-rows", `SELECT COUNT(*) c FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN}`)
const extRows = cnt("count-clean-ext-nonnull", `SELECT COUNT(*) c FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL`)
const anchoredCleanExt = cnt("count-anchored-clean-ext", `SELECT COUNT(*) c FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN} AND r.source_symbol_id IS NOT NULL AND r.target_external IS NOT NULL`)
const unanchoredClean = cnt("count-unanchored-clean-nonnull-ext", `SELECT COUNT(*) c FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN} AND r.source_symbol_id IS NULL AND r.target_external IS NOT NULL`)
console.log({usageRows, cleanRows, extRows, anchoredCleanExt, unanchoredClean})

const rawFetch = time("Q3raw-fetch-no-distinct", "", () => db.prepare(`SELECT r.target_external AS ext FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL`).all(BIND)) as any[]
const distinctCov = time("Q3distinct-cover", "", () => db.prepare(`SELECT DISTINCT r.target_external AS ext FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL`).all(BIND)) as any[]
const distinctExtIdx = time("Q3distinct-targext-idx", "", () => db.prepare(`SELECT DISTINCT r.target_external AS ext FROM brain_relationship r WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL`).all(BIND)) as any[]
console.log("rows raw", rawFetch.length, "distinct cov", distinctCov.length)
// how many RAW externals are actually needed: leaf name in the reported-name universe
const names = new Set((db.prepare(`SELECT DISTINCT name FROM brain_symbol WHERE project_id=? AND symbol_type IN ('function','method','class','interface','struct','enum')`).all(projectId) as any[]).map((r:any)=>r.name))
console.log("reported distinct names:", names.size)
const uniq = new Set(rawFetch.map((r:any)=>r.ext))
const leaves = new Set<string>()
for (const e of uniq) { const a = e.includes(":") ? e.slice(e.lastIndexOf(":")+1) : e; const d = a.lastIndexOf("."); leaves.add(d>0?a.slice(d+1):a) }
const needed = [...leaves].filter((l)=>names.has(l))
console.log("distinct ext", uniq.size, "distinct leaves", leaves.size, "leaves that can match a reported name", needed.length)

// would an index with (project_id, relationship_type, target_external) help? measure DISTINCT via that shape by sorting in JS instead
const t0 = performance.now(); const seen = new Set<string>(); for (const r of rawFetch) seen.add(r.ext); const jsDedupe = performance.now()-t0
T.push(["Q3-js-dedupe-of-raw", jsDedupe, ""])
for (const [l,ms,e] of T) console.log(`${ms.toFixed(0).padStart(8)} ms  ${l.padEnd(34)} ${e}`)
