/**
 * IS THE `causeOK` CHANNEL STRUCTURALLY REACHABLE FOR CSS?
 *
 * The lead reports causeOK = 0 and notes dart and ruby emit `baseBeyondRunScope` and read
 * non-zero. The question is not whether to copy them — it is whether the CLAIM can verify on
 * this lane's targets at all, because `classifyEdge` (script/m14/incoming-rule.ts) verifies a
 * cause with TWO spelling checks:
 *
 *     const shaped   = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(claim.base)
 *     const owner    = targetOwner(tgt)          // everything before the LAST "."
 *     const consistent = shaped && owner === claim.base
 *     return { outcome: consistent ? "causeDeclared" : "causeRefuted", ... }
 *
 * `targetOwner` splits on "." and returns null when there is no dot. So a BARE target can never
 * carry a consistent cause: `owner` is null, `claim.base` is a string, and the row is REFUTED —
 * which is `causeFAIL`, a column counted AGAINST the lane. Emitting the claim on a bare name
 * would therefore not price anything; it would manufacture 150 refutations.
 *
 * This probe measures the PREMISE instead of assuming it: how many targets in this lane's
 * population are dotted at all, i.e. how many rows COULD carry a verifying cause.
 */
import { existsSync, readdirSync, statSync } from "node:fs"
import { execFileSync } from "node:child_process"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = ["css", "less", "sass"]
const CAP = 1024 * 1024
const LIMIT = Number(process.argv[2] ?? 0)

const all: { repo: string; abs: string; rel: string }[] = []
for (const repo of readdirSync(CR).sort()) {
  const rd = path.join(CR, repo)
  let rs: any
  try { rs = statSync(rd) } catch { continue }
  if (!rs.isDirectory()) continue
  let tracked: string[]
  try { tracked = execFileSync("git", ["-C", rd, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  for (const rel of tracked) {
    const low = rel.toLowerCase()
    if (!EXTS.some((e) => low.endsWith(`.${e}`))) continue
    const abs = path.join(rd, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    all.push({ repo, abs, rel })
  }
}
all.sort((a, b) => (a.repo < b.repo ? -1 : a.repo > b.repo ? 1 : a.rel < b.rel ? -1 : 1))
const stride = LIMIT === 0 ? 1 : Math.max(1, Math.floor(all.length / LIMIT))
const picked: typeof all = []
for (let i = 0; i < all.length && (LIMIT === 0 || picked.length < LIMIT); i += stride) picked.push(all[i])

// targetOwner, transcribed from script/m14/incoming-rule.ts:1248 — the arbiter's own rule.
const targetOwner = (tgt: string): string | null => { const d = tgt.lastIndexOf("."); return d <= 0 ? null : tgt.slice(0, d) }

let rows = 0, dotted = 0, bare = 0, dottedOwnerShaped = 0, offsetByIdent = 0
const dottedExamples: string[] = []
for (const f of picked) {
  let r: any
  try { r = await parseFile(f.abs, f.repo, { projectRoot: path.join(CR, f.repo) } as any) } catch { continue }
  if (!r) continue
  for (const x of (r.relationships ?? []) as any[]) {
    rows++
    const t = String(x.target ?? "")
    const owner = targetOwner(t)
    if (owner === null) { bare++; continue }
    dotted++
    if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(owner)) dottedOwnerShaped++
    if (dottedExamples.length < 8) dottedExamples.push(`${f.repo}/${f.rel}  ${x.type} ${x.source} -> ${t}   owner=${owner}`)
  }
}

console.log(`css cause-channel reachability census`)
console.log(`population: ${picked.length} of ${all.length} files, ${rows} relationship rows`)
console.log(``)
console.log(`rows with a DOTTED target (an owner exists)   ${dotted}`)
console.log(`  ...of which the owner is identifier-shaped  ${dottedOwnerShaped}   <- the only rows a cause claim could verify on`)
console.log(`rows with a BARE target (targetOwner = null)  ${bare}   <- a cause claim here is REFUTED by construction`)
console.log(``)
for (const e of dottedExamples) console.log(`  ${e}`)
console.log(``)
console.log(dotted === 0
  ? "VERDICT: the cause channel is STRUCTURALLY UNREACHABLE for this lane — no target has an owner."
  : `VERDICT: ${dotted} rows COULD carry a verifying cause; the channel is reachable in principle.`)
