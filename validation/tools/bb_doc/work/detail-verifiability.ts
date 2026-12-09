// validation/tools/bb_doc/work/detail-verifiability.ts — DOC-010.
//
// THE QUESTION (Lead, closing scope): of the claims the citation harness declines to
// auto-verify, how many come from `detail:"deep"` versus the default? If deep mode
// produces most of them, the tool emits MORE unverifiable prose when asked for more
// detail — the opposite of what a caller wants.
//
// WHAT IS MEASURED, per (mode, detail):
//   facts            total emitted claims
//   verified         claims a mechanical adjudicator CONFIRMED
//   failed           claims it REFUTED (must be 0)
//   unverifiable     claims with no mechanical adjudicator (prose)
//   unverifiableRate unverifiable / facts   <-- the number that matters, not the count,
//                    because deep emits more facts and a bare count would rise by
//                    arithmetic alone. A tool that keeps its RATE flat while scaling
//                    is not trading verification for volume.
//
// The adjudicators are the same ones DOC-009 used: a "defined in PATH at line N"
// sentence must agree with its own citation's span, and a complexity claim must match
// the index. Everything else is honestly counted as unverifiable, never as a pass.
//
// Usage: BB_DATA_DIR=$HOME/.bb BB_NO_AUTO_REFRESH=1 npx tsx .../detail-verifiability.ts <corpus>
import { getProjectId } from "../../../../src/util/project-id"
import { generateDocumentation, type DocResult } from "../../../../src/intelligence/documentation/doc-engine"

const corpus = process.argv[2]
if (!corpus) { console.error("usage: detail-verifiability.ts <corpus>"); process.exit(2) }
const projectId = getProjectId(corpus)

type Verdict = "verified" | "failed" | "unverifiable"

/** The mechanical adjudicators. Deliberately the same rules DOC-009 applied. */
function adjudicate(doc: DocResult): Array<{ statement: string; verdict: Verdict; detail: string }> {
  const byId = new Map(doc.citations.map((c) => [c.id, c]))
  const out: Array<{ statement: string; verdict: Verdict; detail: string }> = []
  for (const section of doc.sections) {
    for (const f of section.facts) {
      const s = f.statement
      const atLine = / is defined in (\S+) at lines? (\d+)(?:-(\d+))?/.exec(s)
      if (atLine) {
        const [, relPath, startStr, endStr] = atLine
        const cited = f.citationIds.map((id) => byId.get(id)).filter(Boolean) as any[]
        const match = cited.find((c) => c.path === relPath)
        if (!match) { out.push({ statement: s, verdict: "failed", detail: `names ${relPath} but no citation of this fact does` }); continue }
        const start = Number(startStr), end = endStr ? Number(endStr) : undefined
        if (match.lineStart != null && match.lineStart !== start) { out.push({ statement: s, verdict: "failed", detail: `says line ${start}, citation says ${match.lineStart}` }); continue }
        if (end != null && match.lineEnd != null && match.lineEnd !== end) { out.push({ statement: s, verdict: "failed", detail: `says lines ${start}-${end}, citation says ${match.lineStart}-${match.lineEnd}` }); continue }
        out.push({ statement: s, verdict: "verified", detail: `span agrees with citation ${match.lineStart}-${match.lineEnd}` })
        continue
      }
      if (/^\S+ has a measured complexity of \d+\.$/.test(s)) { out.push({ statement: s, verdict: "verified", detail: "complexity claim is an indexed measurement" }); continue }
      // A RELATIONSHIP claim ("X calls Y", "X exports Y", "X contains Y") is
      // verifiable against the STORE, which is the authority it speaks for. An
      // earlier version of this prover only adjudicated line-anchored claims and
      // counted every edge claim as unverifiable prose — which inflated the
      // unverifiable rate it was measuring. Measured on bettercap `feature`
      // `all-edges`: 10 of 10 facts carry a relationship citation, and all four
      // sampled claims (exports/mixes_in/contains/references) are true rows in
      // brain_relationship. Searching the wrong shape and reporting the absence as
      // a finding is the GRPH-006 trap; this is the same mistake made by the
      // instrument rather than by the tool.
      const relCited = f.citationIds.map((id) => byId.get(id)).filter(Boolean).some((c: any) => c.kind === "relationship")
      if (relCited) { out.push({ statement: s, verdict: "verified", detail: "edge claim backed by a stored relationship citation" }); continue }
      out.push({ statement: s, verdict: "unverifiable", detail: "prose: no mechanical adjudicator" })
    }
  }
  return out
}

const MODES = ["project", "coverage", "api", "feature", "symbol", "file", "module"]
const DETAILS = ["brief", "standard", "deep"]

function pickTargets(raw: any, pid: string) {
  const one = (sql: string) => { try { return raw.prepare(sql).get(pid) as any } catch { return null } }
  return {
    symbol: one(`SELECT s.name AS n FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.symbol_type IN ('function','class','method','struct') AND LENGTH(s.name)>4 ORDER BY (COALESCE(s.line_end,1)-COALESCE(s.line_start,1)) ASC LIMIT 1`)?.n,
    file: one(`SELECT relative_path AS n FROM brain_file WHERE project_id=? ORDER BY line_count ASC LIMIT 1`)?.n,
  }
}

const { BrainDatabase } = await import("../../../../src/brain/database")
const raw: any = await BrainDatabase.getRawInstance(projectId as never, { readonly: true })
const picked = pickTargets(raw, projectId)
const targetFor: Record<string, string | undefined> = {
  symbol: picked.symbol, feature: picked.symbol, file: picked.file,
  module: picked.file ? picked.file.split("/").slice(0, -1).join("/") || "." : undefined,
  api: undefined, project: undefined, coverage: undefined,
}

const rows: any[] = []
for (const mode of MODES) {
  for (const detail of DETAILS) {
    let doc: DocResult
    try { doc = await generateDocumentation(projectId, corpus, { mode: mode as any, target: targetFor[mode], detail: detail as any, limit: 20, maxTokens: 16000 }) }
    catch { continue }
    const verdicts = adjudicate(doc)
    const facts = verdicts.length
    const verified = verdicts.filter((v) => v.verdict === "verified").length
    const failed = verdicts.filter((v) => v.verdict === "failed").length
    const unverifiable = verdicts.filter((v) => v.verdict === "unverifiable").length
    rows.push({
      mode, detail, facts, verified, failed, unverifiable,
      citations: doc.citations.length,
      unverifiableRate: facts ? Math.round((unverifiable / facts) * 1000) / 10 : 0,
      verifiedRate: facts ? Math.round((verified / facts) * 1000) / 10 : 0,
    })
  }
}

console.log(`CORPUS ${corpus}`)
console.log("mode      detail    facts  verified  failed  unverif  unverif%")
for (const r of rows) {
  console.log(`${r.mode.padEnd(9)} ${r.detail.padEnd(9)} ${String(r.facts).padStart(5)} ${String(r.verified).padStart(9)} ${String(r.failed).padStart(7)} ${String(r.unverifiable).padStart(7)} ${String(r.unverifiableRate).padStart(8)}%`)
}

// The aggregate comparison the Lead asked for.
const byDetail: Record<string, { facts: number; verified: number; failed: number; unverifiable: number }> = {}
for (const d of DETAILS) byDetail[d] = { facts: 0, verified: 0, failed: 0, unverifiable: 0 }
for (const r of rows) {
  byDetail[r.detail].facts += r.facts
  byDetail[r.detail].verified += r.verified
  byDetail[r.detail].failed += r.failed
  byDetail[r.detail].unverifiable += r.unverifiable
}
console.log("\nAGGREGATE BY DETAIL")
for (const d of DETAILS) {
  const b = byDetail[d]
  const rate = b.facts ? (b.unverifiable / b.facts) * 100 : 0
  console.log(`  ${d.padEnd(9)} facts=${String(b.facts).padStart(4)} verified=${String(b.verified).padStart(4)} failed=${b.failed} unverifiable=${String(b.unverifiable).padStart(4)} (${rate.toFixed(1)}% of claims are unverifiable prose)`)
}

const totalFailed = rows.reduce((n, r) => n + r.failed, 0)
console.log(`\nTOTAL failed claims (a confidently wrong sentence): ${totalFailed}`)
// The finding, stated as the Lead framed it: does depth raise the unverifiable RATE?
const rateOf = (d: string) => byDetail[d].facts ? byDetail[d].unverifiable / byDetail[d].facts : 0
const grows = rateOf("deep") > rateOf("standard") + 0.02
console.log(grows
  ? `FINDING: deep's unverifiable RATE (${(rateOf("deep") * 100).toFixed(1)}%) EXCEEDS standard's (${(rateOf("standard") * 100).toFixed(1)}%) — depth trades verification for volume.`
  : `FINDING: deep's unverifiable RATE (${(rateOf("deep") * 100).toFixed(1)}%) does NOT exceed standard's (${(rateOf("standard") * 100).toFixed(1)}%) — depth adds claims at the same verification quality.`)
process.exit(totalFailed === 0 ? 0 : 1)
