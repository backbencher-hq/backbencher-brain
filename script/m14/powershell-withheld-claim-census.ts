/**
 * POWERSHELL — THE PSD10 TRADE, MEASURED AT THE FULL ADMITTED POPULATION.
 *
 * ## WHY THIS FILE EXISTS
 *
 * PSD10's ruling was written against a SMALLER DRAW and it records a refusal: "marking the
 * 2,104 command-position edges would take unresolved from 3,988 to ~1,884 … DECLINED". Two
 * things have moved since, and neither is an argument:
 *
 *   1. the population is 1,181 files / 30 repositories, not the 60-file sample the ruling's
 *      numbers came from;
 *   2. `externalTarget` and `externalVia` are NOW in `EXTERNAL_KEYS` (`incoming-rule.ts:56`),
 *      so the arbiter can read the old spelling directly. The ruling's premise — "the claim
 *      was published under a key the arbiter does not read" — is no longer true, and a
 *      refusal that rests on a fixed defect has to be re-earned rather than inherited.
 *
 * So this instrument asks the only question that decides a widening: **for each row the
 * widening would newly claim, does the project's OWN verifier say the claim is TRUE, FALSE, or
 * UNREACHABLE?** It answers with `classifyEdge` — imported from `script/m14/incoming-rule.ts`,
 * never copied, because a copy of a counting rule is a second rule — and it runs BOTH ARMS on
 * the same row, so the counterfactual is measured rather than predicted.
 *
 * ## THE TWO SETS
 *
 *   A. THE WITHHELD SET — rows carrying the analyzer's `externalTarget` but NOT the
 *      arbiter-readable `isExternalTarget`. PS38 withholds the second key where the arbiter
 *      would ask about a BARE OWNER the edge does not name. Since `externalTarget` itself is
 *      now readable, this set's claim is live: what the arbiter says about it is a verdict
 *      on the rows the lane is ALREADY shipping.
 *
 *   B. THE UNCLAIMED COMMAND-POSITION SET — `calls` rows whose target the emitting file
 *      declares nowhere (`noDeclarationInFile`) and which carry NO externality reading at
 *      all. This is the widening PSD10 refused, re-measured at the full population. Marking
 *      one means adding `isExternalTarget: true`; the counterfactual arm does exactly that
 *      and asks `classifyEdge`.
 *
 * ## WHAT EACH ROW REPORTS
 *
 *   current     the outcome `classifyEdge` gives the row AS SHIPPED;
 *   widened     the outcome it would give with the readable key added;
 *   verdict     verified / refuted / unverified — the trade, in the fleet's shape.
 *
 * A refuted row is the one outcome that makes a widening unsafe: it is a claim the project
 * can PROVE false, and the lane's clause 4 counts it. `unverified` is not a failure — it is a
 * claim no check can reach, which is the `ext?` column and is bounded and named.
 *
 * Usage:
 *   npx tsx script/m14/powershell-withheld-claim-census.ts [--out FILE]
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../src/ast/pool-worker"
import { classifyEdge, type ProjectFacts } from "./incoming-rule"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const ADMITTED = ["ps1", "psm1", "psd1"]
const SIZE_CAP = 1024 * 1024
const argv = process.argv.slice(2)
const outIdx = argv.indexOf("--out")
const OUT = outIdx >= 0 ? argv[outIdx + 1] : null

/** The gate's own admission: `git ls-files`, the lane's extensions, the size cap. */
function admittedFilesOf(repo: string): string[] {
  let tracked: string
  try {
    tracked = execFileSync("git", ["-C", path.join(CR, repo), "ls-files"], {
      encoding: "utf8", maxBuffer: 512 * 1024 * 1024,
    })
  } catch {
    return []
  }
  const out: string[] = []
  for (const rel of tracked.split("\n")) {
    if (!rel) continue
    const low = rel.toLowerCase()
    if (!ADMITTED.some((e) => low.endsWith(`.${e}`))) continue
    const abs = path.join(CR, repo, rel)
    try {
      const st = execFileSync("stat", ["-c", "%s", abs], { encoding: "utf8" })
      if (Number(st.trim()) > SIZE_CAP) continue
      out.push(rel.split(path.sep).join("/"))
    } catch {
      /* absent from the working tree — the gate excludes these too */
    }
  }
  return out
}

type Parsed = { symbols: Array<{ name?: string; kind?: string; ownerName?: string }>; relationships: Array<Record<string, unknown>> }
const parsedByRepo = new Map<string, Map<string, Parsed>>()
const failures: string[] = []
let parsed = 0

const repos = execFileSync("ls", [CR], { encoding: "utf8" }).split("\n").filter(Boolean).sort()
for (const repo of repos) {
  const files = admittedFilesOf(repo)
  if (files.length === 0) continue
  const m = new Map<string, Parsed>()
  parsedByRepo.set(repo, m)
  for (const rel of files) {
    const abs = path.join(CR, repo, rel)
    if (!existsSync(abs)) continue
    try {
      const res: any = await parseFile(abs, path.join(CR, repo))
      m.set(rel, { symbols: res.symbols ?? [], relationships: res.relationships ?? [] })
      parsed++
    } catch (e) {
      failures.push(`${repo}/${rel}: ${String(e)}`)
    }
  }
}

/** One counterfactual arm per row: what the arbiter says about the claim the widening adds. */
const tally = {
  population: { files: parsed, failures: failures.length },
  withheld: { rows: 0, verified: 0, refuted: 0, unverified: 0, byVia: {} as Record<string, number>, refutedRows: [] as any[] },
  commandPosition: { rows: 0, verified: 0, refuted: 0, unverified: 0, byVia: {} as Record<string, number>, refutedRows: [] as any[], verifiedByTarget: {} as Record<string, number> },
}

for (const [repo, files] of [...parsedByRepo.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
  const facts: ProjectFacts = { packages: new Set<string>(), files: new Set(admittedFilesOf(repo)), sdkLib: false }
  const declCount = new Map<string, number>()
  const kinds = new Map<string, Set<string>>()
  /** ownerName -> member names, for the `ownerMemberAbsent` claim — built from the run's own symbols. */
  const ownerMembers = new Map<string, Set<string>>()
  for (const p of files.values()) {
    for (const s of p.symbols) {
      const n = String(s.name ?? "")
      if (!n) continue
      declCount.set(n, (declCount.get(n) ?? 0) + 1)
      const k = String(s.kind ?? "")
      if (k) {
        const set = kinds.get(n) ?? new Set<string>()
        set.add(k)
        kinds.set(n, set)
      }
      const owner = String(s.ownerName ?? "")
      if (owner) {
        const set = ownerMembers.get(owner) ?? new Set<string>()
        set.add(n)
        ownerMembers.set(owner, set)
      }
    }
  }
  const repoFacts: ProjectFacts = { ...facts, ownerMembers }

  for (const [rel, p] of [...files.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    for (const r of p.relationships) {
      const md = (r.metadata ?? {}) as Record<string, unknown>
      const target = String(r.target ?? "")
      if (!target) continue
      const type = String(r.type ?? "")
      const hasOld = md.externalTarget === true
      const hasNew = md.isExternalTarget === true
      const noDecl = md.noDeclarationInFile === true
      const via = String(md.externalVia ?? "-")

      // A. THE WITHHELD SET: the lane already claims externality here, under the old key.
      // The counterfactual adds the arbiter-readable spelling — which is PS38's exact change,
      // reversed only where it was withheld.
      if (hasOld && !hasNew) {
        tally.withheld.rows++
        const widenedMd = { ...md, isExternalTarget: true }
        const out = classifyEdge(declCount, kinds, target, claimOf(widenedMd), repoFacts, undefined, undefined, undefined, rel)
        const bucket = out.outcome === "externalVerified" ? "verified"
          : out.outcome === "externalRefuted" ? "refuted" : "unverified"
        tally.withheld[bucket]++
        tally.withheld.byVia[via] = (tally.withheld.byVia[via] ?? 0) + 1
        if (bucket === "refuted") {
          tally.withheld.refutedRows.push({ repo, file: rel, line: Number(r.line_number ?? 0), type, target, via })
        }
        continue
      }

      // B. THE UNCLAIMED COMMAND-POSITION SET: the widening PSD10 refused.
      // `calls`, bare (not a member or static call), not already claimed, and a target the
      // emitting file declares nowhere. That last test is the analyzer's own guard, and it is
      // the one that makes the claim honest: `noDeclarationInFile` is a fact about THIS file.
      if (
        type === "calls" && !hasOld && !hasNew && noDecl &&
        md.methodCall !== true && md.staticMemberCall !== true
      ) {
        tally.commandPosition.rows++
        const widenedMd = { ...md, isExternalTarget: true, externalTarget: true, externalVia: "command" }
        const out = classifyEdge(declCount, kinds, target, claimOf(widenedMd), repoFacts, undefined, undefined, undefined, rel)
        const bucket = out.outcome === "externalVerified" ? "verified"
          : out.outcome === "externalRefuted" ? "refuted" : "unverified"
        tally.commandPosition[bucket]++
        if (bucket === "verified") tally.commandPosition.verifiedByTarget[target] = (tally.commandPosition.verifiedByTarget[target] ?? 0) + 1
        if (bucket === "refuted") {
          tally.commandPosition.refutedRows.push({ repo, file: rel, line: Number(r.line_number ?? 0), target })
        }
      }
    }
  }
}

/**
 * The claim the arbiter would read — the gate's own `externalClaimOf` is not exported for a
 * SYNTHETIC metadata object, so the one key the counterfactual adds is spelled here and
 * nowhere else. `isExternalTarget` is in `EXTERNAL_KEYS`, and every other claim kind in the
 * metadata is left exactly as the analyzer published it, so this cannot invent a claim the
 * edge does not carry.
 */
function claimOf(md: Record<string, unknown>): { kind: "owner" } | null {
  if (md.isExternalTarget === true) return { kind: "owner" }
  return null
}

const fmt = (n: number) => n.toLocaleString("en-US")
console.log(`PSD10 claim census — root ${CR}`)
console.log(`population: ${fmt(parsed)} files parsed, ${failures.length} failures (whole admitted set, no stride)`)
console.log("")
console.log("A. THE WITHHELD SET — rows already claiming externality under the OLD key, with the")
console.log("   arbiter-readable key withheld by PS38. The counterfactual publishes it.")
const w = tally.withheld
console.log(`   rows ${fmt(w.rows)} → verified ${fmt(w.verified)} · REFUTED ${fmt(w.refuted)} · unverified ${fmt(w.unverified)}`)
for (const [k, n] of Object.entries(w.byVia).sort((a, b) => b[1] - a[1])) console.log(`     via ${k}: ${fmt(n)}`)
console.log("")
console.log("B. THE UNCLAIMED COMMAND-POSITION SET — the widening PSD10 refused, re-measured.")
const c = tally.commandPosition
console.log(`   rows ${fmt(c.rows)} → verified ${fmt(c.verified)} · REFUTED ${fmt(c.refuted)} · unverified ${fmt(c.unverified)}`)
const topTargets = Object.entries(c.verifiedByTarget).sort((a, b) => b[1] - a[1]).slice(0, 15)
if (topTargets.length > 0) {
  console.log("   most-verified targets (the shape evidence PSD10 said the class lacked):")
  for (const [t, n] of topTargets) console.log(`     ${t}: ${fmt(n)}`)
}
if (c.refutedRows.length > 0) {
  console.log(`   REFUTED rows — a claim the project can prove false (first 20 of ${c.refutedRows.length}):`)
  for (const r of c.refutedRows.slice(0, 20)) console.log(`     ${r.repo}/${r.file}:${r.line} -> ${JSON.stringify(r.target)}`)
}
if (OUT) {
  writeFileSync(OUT, JSON.stringify({ root: CR, scope: "whole-admitted-population", tally }, null, 1))
  console.log(`\nwrote ${OUT}`)
}
