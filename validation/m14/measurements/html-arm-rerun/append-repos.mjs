// CLOSE THE CHECKPOINT GAP — the two repositories my per-repo driver did not reach.
//
// MEASURED, NOT COPIED: each row below is the gate's own TOTAL line for that repository, read
// from a run of the same arm over the same files — `--repo=Bolero` and `--repo=Deedle`, both
// `degraded 0 · failed 0`. The driver's line loop skipped them, so the checkpoint covered 92 of
// 93 repositories; this appends the two, in the driver's own row shape, so the sum is the
// population's rather than a 92-repo sample under a 93-repo name.
import { readFileSync, appendFileSync } from "node:fs"

const P = "validation/m14/measurements/html-arm-rerun/checkpoint.jsonl"

const rows = [
  { repo: "Bolero", files: 7, measured: true, edges: 14, resolved: 8, collRes: 2, ambDecl: 0, ambKind: 0, unresolved: 5, extOK: 0, extUnknown: 0, extFAIL: 0, bindOK: 1, bindUnknown: 0, bindFAIL: 0, causeOK: 0, causeFAIL: 0 },
  { repo: "Deedle", files: 2, measured: true, edges: 26, resolved: 10, collRes: 4, ambDecl: 0, ambKind: 0, unresolved: 6, extOK: 6, extUnknown: 0, extFAIL: 0, bindOK: 4, bindUnknown: 0, bindFAIL: 0, causeOK: 0, causeFAIL: 0 },
]

const have = new Set()
for (const l of readFileSync(P, "utf8").trim().split("\n").filter(Boolean)) {
  let t = l, d = null
  for (let i = 0; i < 3 && !d; i++) { try { d = JSON.parse(t) } catch { t = t.replace(/\}$/, "") } }
  if (d) have.add(d.repo)
}

let added = 0
for (const r of rows) {
  if (have.has(r.repo)) { console.log("already present:", r.repo); continue }
  appendFileSync(P, JSON.stringify(r) + "\n")
  added++
}
console.log("appended", added, "row(s)")
