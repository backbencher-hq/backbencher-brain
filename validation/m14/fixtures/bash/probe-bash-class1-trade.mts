/**
 * CLASS 1 — what would a bare-identifier external claim actually COST, at the full ARM population?
 *
 * WHY THIS EXISTS. `probe-bash-wide-marker-cost.mts` measured the trade on a 60-file STRIDE
 * (`--nf 60`) and got 443 verified / 75 refuted. A stride is a sample, and the fleet's standing rule
 * is that a sample is never reported as a population. This runs the same question over EVERY dumped
 * class-1 edge at HEAD and reports the trade in the shape the fsharp and powershell lanes settled:
 *
 *     X newly claimed and VERIFIED · Y newly claimed and REFUTED · Z uncheckable
 *
 * and it prices SEVERAL candidate rules, not one, because "a blanket rule is unsafe" is only useful
 * with the narrowing that makes it safe. Every verdict is computed by the ARBITER'S OWN
 * `classifyEdge`, imported rather than re-spelled — a second copy of a counting rule is a second rule.
 *
 * THE CLAIM SHAPE. bash has no namespaces and no dotted owners, so the claim is the generic
 * external marker (`isExternal: true`), which `externalClaimOf` reads as `{kind:"owner"}` and
 * `verifyExternalClaim` then checks by looking the TARGET up in the project key space. That is
 * production's own rule and it is falsifiable in both directions: a name the project declares is
 * REFUTED, a name it does not is VERIFIED.
 *
 * Usage: npx tsx validation/m14/fixtures/bash/probe-bash-class1-trade.mts <dump-file>
 */
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { classifyEdge, externalClaimOf } from "../../../../script/m14/incoming-rule.ts"

const ROOT = path.resolve(import.meta.dirname, "..", "..", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const DUMP = process.argv[2]
if (!DUMP) {
  console.error("usage: probe-bash-class1-trade.mts <dump-file>")
  process.exit(2)
}

const fileOf = (f: string): string => {
  const i = f.lastIndexOf(":")
  const bare = i > 0 && /^\d+$/.test(f.slice(i + 1)) ? f.slice(0, i) : f
  const rel = path.relative(path.resolve(CR), path.resolve(bare))
  return rel.startsWith("..") ? bare : rel.split(path.sep).join("/")
}

type Row = { label: string; outcome: string; tgt: string; file: string }
const rows: Row[] = []
for (const l of readFileSync(DUMP, "utf8").split("\n")) {
  if (!l.startsWith("DUMP\t")) continue
  const c = l.split("\t")
  if (c[1] === "BOUND") continue
  rows.push({ label: c[1], outcome: c[2], tgt: c[3] ?? "", file: c[4] ?? "" })
}

const repos = new Set<string>()
for (const r of rows) repos.add(fileOf(r.file).split("/")[0])

const { parseFile } = await import(`${ROOT}/src/ast/pool-worker.ts`)
const declCount = new Map<string, Map<string, number>>()
const kinds = new Map<string, Map<string, Set<string>>>()
const ownFile = new Map<string, Set<string>>()
for (const repo of [...repos].sort()) {
  const dir = path.join(CR, repo)
  const m = new Map<string, number>()
  const k = new Map<string, Set<string>>()
  declCount.set(repo, m); kinds.set(repo, k)
  let tracked: string[] = []
  try {
    execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" })
    tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
  } catch { continue }
  for (const rel of tracked) {
    if (!/\.(sh|bash|zsh)$/i.test(rel)) continue
    const abs = path.join(dir, rel)
    try { if (statSync(abs).size > 1048576) continue } catch { continue }
    let r: any
    try { r = await parseFile(abs, repo, { projectRoot: repo } as any) } catch { continue }
    const names = new Set<string>()
    for (const s of r?.symbols ?? []) {
      const n = String(s?.name ?? ""); if (!n) continue
      m.set(n, (m.get(n) ?? 0) + 1); names.add(n)
      const kk = k.get(n) ?? new Set<string>(); kk.add(String(s.kind ?? "")); k.set(n, kk)
      const q = String((s as any)?.qualifiedName ?? "")
      if (q.length > 0 && q !== n) { m.set(q, (m.get(q) ?? 0) + 1); names.add(q) }
    }
    ownFile.set(`${repo}/${rel}`, names)
  }
}

// ── the class-1 population: `calls` edges that name a bare identifier the project does not declare
const isPath = (t: string): boolean => t.includes("/") || t.includes("\\")
const isDynamic = (t: string): boolean => t.includes("$") || /[\s{}`<>"']/.test(t)
const SHELL_ID = (t: string): boolean => {
  if (t.length === 0) return false
  const c0 = t.charCodeAt(0)
  if (!((c0 >= 97 && c0 <= 122) || (c0 >= 65 && c0 <= 90) || c0 === 95)) return false
  for (let i = 1; i < t.length; i++) {
    const c = t.charCodeAt(i)
    if ((c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95) continue
    return false
  }
  return true
}
const class1 = rows.filter((r) => {
  if (r.label !== "calls") return false
  const t = r.tgt
  if (isPath(t) || isDynamic(t) || t.includes(":") || t.includes(".")) return false
  const repo = fileOf(r.file).split("/")[0]
  return (declCount.get(repo)?.get(t) ?? 0) === 0
})
console.log(`class-1 population: ${class1.length} \`calls\` edges naming a bare identifier their project does not declare`)
console.log(`  distinct targets: ${new Set(class1.map((r) => r.tgt)).size}   repos: ${repos.size}`)
console.log("")

/**
 * THE SCORE IS OVER EVERY DUMPED \`calls\` ROW, NOT OVER THE CLASS-1 SET.
 *
 * The first version of this function scored only \`class1\`, and that set was DEFINED as "the project
 * declares this name 0 times" — which is the same predicate \`verifyExternalClaim\` uses. So it
 * reported 27,254 verified and 0 refuted, and the result was a CHECK THAT COULD NOT FAIL: a rule
 * scored against the definition that selected its own population can only agree with itself.
 * Recorded rather than quietly fixed, because this is the exact trap the programme's rule-book names.
 *
 * The real trade is over every dumped \`calls\` edge: a shape rule is emitted by the ANALYZER, which
 * cannot see the project, so it lands on edges whose names the project DOES declare as well.
 */
const score = (name: string, claimable: (tgt: string) => boolean): void => {
  let verified = 0, refuted = 0, uncheckable = 0, skipped = 0, lostResolution = 0, stillBad = 0
  for (const r of rows) {
    if (r.label !== "calls") continue
    if (!claimable(r.tgt)) { skipped++; continue }
    const repo = fileOf(r.file).split("/")[0]
    const own = ownFile.get(`${repo}/${fileOf(r.file)}`)
    const base = classifyEdge(declCount.get(repo)!, kinds.get(repo)!, r.tgt, null, undefined, false, own)
    const withClaim = classifyEdge(declCount.get(repo)!, kinds.get(repo)!, r.tgt, { kind: "owner" as const }, undefined, false, own)
    if (withClaim.outcome === "externalRefuted") { refuted++; continue }
    if (withClaim.outcome === "externalVerified") {
      // A claim that turns an edge the project had ALREADY answered into an external is a LOSS,
      // and it is counted separately from a refutation because it is a different defect.
      if (base.outcome === "resolved" || base.outcome === "ambDeclOnly" || base.outcome === "ambBoth") lostResolution++
      else verified++
      continue
    }
    if (withClaim.outcome === "externalUnverified") uncheckable++
    else stillBad++
  }
  console.log(`${name}`)
  console.log(`    VERIFIED ${String(verified).padStart(6)} · REFUTED ${String(refuted).padStart(6)} · uncheckable ${String(uncheckable).padStart(5)} · DISPLACED-a-real-answer ${String(lostResolution).padStart(5)} · still-non-resolved ${String(stillBad).padStart(6)} · left unmarked ${skipped}`)
}
score("R0  baseline: nothing claimed (today)", () => false)
score("R1  every class-1 bare identifier", () => true)
score("R2  only shell-identifier spellings (no dot/colon/sigil)", SHELL_ID)
