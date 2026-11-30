/**
 * THE `calls` AMBIGUITY SUB-STRUCTURE — the last big number in the kotlin lane.
 *
 * ## The question
 *
 * `calls` carries 41,131 non-resolved rows on Exposed and 32,748 of them are B1 "declared, ambiguous".
 * `calls` has NO analyzer-defect class (B2 = "declared, single declaration, bind failed" = 0 rows),
 * so the only thing that could ever move the ambiguous half is a RECEIVER TYPE. This instrument
 * answers the one question that decides whether building such a channel could ever pay:
 *
 *   of the ambiguous rows, how many are ambiguous across DIFFERENT OWNERS — i.e. the leaf is declared
 *   as a member of N>1 distinct types, so naming the receiver's type WOULD separate them —
 *   versus the leaf being the SAME member reachable from many types (an extension on a common
 *   receiver, or an inherited member), where no written receiver type separates anything?
 *
 * ## Why the split is measured rather than asserted
 *
 * For each ambiguous target name, the census collects the set of DISTINCT OWNERS that declare it. A
 * name declared by N distinct owners is separable by a receiver type in principle. A name declared by
 * ONE owner in many files, or inherited into many types from one declaration, is NOT separable that
 * way — the same declaration answers it, so a receiver type adds nothing.
 *
 * This is deliberately an UPPER BOUND on what a receiver channel could reach: it counts a row as
 * "separable" when the DECLARATIONS differ, which is the most generous possible reading. Any real
 * channel also needs the receiver type WRITTEN IN THE FILE (kotlin's per-file model has no
 * inference), so the true reachable set is a subset of the separable set. Publishing the upper bound
 * is the honest direction: it cannot flatter the channel.
 *
 * USAGE
 *   BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
 *     npx tsx script/m14/tmp/kotlin-calls-ambiguity-structure.ts [repo] [outPath]
 */
import { parseFile } from "../../../src/ast/pool-worker"
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import * as path from "node:path"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv[2] ?? "Exposed"
const outPath =
  process.argv[3] ?? `validation/m14/measurements/kotlin-calls-ambiguity-${repo}-2026-11-29.json`
const dir = path.join(CR, repo)
const dumpPath = `validation/m14/measurements/kotlin-calls-dump-exposed-2026-11-29.txt`

async function main(): Promise<void> {
  // ── the residual rows and which ones are the ambiguous half ────────────────────────────────────
  const dump = readFileSync(dumpPath, "utf8")
    .split("\n")
    .filter((l) => l.startsWith("DUMP\t") && !l.includes("\tBOUND\t") && !l.startsWith("DUMP TRUNCATED"))
    .map((l) => {
      const p = l.split("\t")
      return { outcome: p[2] ?? "", target: p[3] ?? "", loc: p[4] ?? "" }
    })
  const ambiguous = dump.filter((r) => r.outcome === "ambDeclOnly" || r.outcome === "ambBoth")
  const unresolved = dump.filter((r) => r.outcome === "unresolved")

  // ── the declaration census: target name -> distinct OWNERS that declare it ─────────────────────
  const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
    .split("\0")
    .filter((f) => f.endsWith(".kt") || f.endsWith(".kts"))
  /** name -> set of owner spellings ("" for a top-level declaration, which no receiver can name) */
  const ownersByName = new Map<string, Set<string>>()
  /** name -> number of declaration sites, to distinguish "one owner, many files" from "many owners" */
  const sitesByName = new Map<string, number>()

  for (const f of files) {
    let r: any
    try {
      r = await (parseFile as any)(path.join(dir, f), dir)
    } catch {
      continue
    }
    if (!r || r.fallback) continue
    for (const s of r.symbols ?? []) {
      const n = String(s?.name ?? "")
      if (!n) continue
      sitesByName.set(n, (sitesByName.get(n) ?? 0) + 1)
      const owner = s?.ownerName ? String(s.ownerName) : ""
      let set = ownersByName.get(n)
      if (!set) ownersByName.set(n, (set = new Set()))
      set.add(owner)
    }
  }

  // ── classify every ambiguous row ───────────────────────────────────────────────────────────────
  const SEPARABLE_TYPE = "D1a. declared by N>1 distinct TYPE owners — a written receiver type COULD separate these"
  const SEPARABLE_PKG = "D1b. declared by N>1 owners but only ONE is a TYPE (the rest are PACKAGES) — no receiver type separates these"
  const SEPARABLE = "D1. declared by N>1 DISTINCT OWNERS — a written receiver type could separate these"
  const TOP_LEVEL = "D2. declared by ONE top-level owner — there is no receiver to write, so no channel can reach it"
  const SAME_OWNER = "D3. declared by ONE owner at MANY sites — one declaration answers it; a receiver type adds nothing"
  const ABSENT = "D4. not in the census (a name the dump saw that the symbol walk did not)"

  const buckets = new Map<string, { rows: number; distinct: Set<string>; examples: Map<string, number> }>()
  const bump = (k: string, t: string) => {
    let b = buckets.get(k)
    if (!b) buckets.set(k, (b = { rows: 0, distinct: new Set(), examples: new Map() }))
    b.rows++
    b.distinct.add(t)
    b.examples.set(t, (b.examples.get(t) ?? 0) + 1)
  }

  /** the separable rows, and whether the receiver type is WRITTEN in the calling file */
  const separableRows: typeof ambiguous = []
  for (const r of ambiguous) {
    const owners = ownersByName.get(r.target)
    if (!owners) {
      bump(ABSENT, r.target)
      continue
    }
    if (owners.size > 1) {
      bump(SEPARABLE, r.target)
      // THE DECISIVE REFINEMENT, and it changes the answer. An "owner" in this lane's payload is the
      // enclosing TYPE for a member, but the PACKAGE for a top-level declaration (measured: 99.8% of
      // symbols carry an ownerName and a top-level function's is its dotted package). A receiver type
      // can only name a TYPE, so two declarations owned by two PACKAGES are two top-level functions —
      // there is no receiver to write and NO channel can separate them, however many owners there are.
      // Counting a lowercase/dotted owner as separable would inflate the upper bound with rows no
      // channel could ever reach, which is the one direction this instrument must not err in.
      const typeOwners = [...owners].filter((o) => o.length > 0 && /^[A-Z]/.test(o))
      if (typeOwners.length > 1) bump(SEPARABLE_TYPE, r.target)
      else bump(SEPARABLE_PKG, r.target)
      if (typeOwners.length > 1) separableRows.push(r)
      continue
    }
    const only = [...owners][0]!
    if (only === "") bump(TOP_LEVEL, r.target)
    else bump(SAME_OWNER, r.target)
  }

  // ── of the separable rows, how many call sites write a receiver with a DECLARED TYPE? ──────────
  // An upper bound needs no inference, so this half is only an indicative read: it asks whether the
  // CALLING FILE declares some type that owns the leaf, which is the weakest possible evidence that a
  // receiver-typing channel would have something to bind to.
  const separableByFile = new Map<string, Set<string>>()
  for (const r of separableRows) {
    let s = separableByFile.get(r.loc)
    if (!s) separableByFile.set(r.loc, (s = new Set()))
    s.add(r.target)
  }
  /** per calling file: which of its ambiguous leaves are separated by the file's OWN declared types? */
  let rowsWhoseOwnerIsDeclaredInTheCallingFile = 0
  let filesWithAny = 0
  for (const [loc, names] of separableByFile) {
    let r: any
    try {
      r = await (parseFile as any)(loc, dir)
    } catch {
      continue
    }
    if (!r || r.fallback) continue
    const localTypes = new Set<string>()
    for (const s of r.symbols ?? []) {
      const k = String(s?.kind ?? "")
      if (k === "class" || k === "interface" || k === "enum" || k === "object" || k === "type") {
        if (s?.name) localTypes.add(String(s.name))
      }
    }
    let hit = 0
    for (const n of names) {
      const owners = ownersByName.get(n)
      if (!owners) continue
      for (const o of owners) if (localTypes.has(o)) { hit++; break }
    }
    if (hit > 0) filesWithAny++
    rowsWhoseOwnerIsDeclaredInTheCallingFile += hit
  }

  const out = {
    at: new Date().toISOString(),
    instrument: "script/m14/tmp/kotlin-calls-ambiguity-structure.ts",
    repo,
    dumpPath,
    residualRows: dump.length,
    ambiguousRows: ambiguous.length,
    unresolvedRows: unresolved.length,
    declaredNamesCensus: ownersByName.size,
    question:
      "of the ambiguous rows, how many are ambiguous across DIFFERENT OWNERS (a receiver type could separate) " +
      "vs the SAME declaration reachable many ways (no receiver type adds anything)?",
    buckets: Object.fromEntries(
      [...buckets.entries()]
        .sort((a, b) => b[1].rows - a[1].rows)
        .map(([k, v]) => [
          k,
          {
            rows: v.rows,
            distinct: v.distinct.size,
            shareOfAmbiguous: +(v.rows / Math.max(1, ambiguous.length)).toFixed(4),
            top: [...v.examples.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n, c]) => `${n}(${c})`),
          },
        ]),
    ),
    /** UPPER BOUND on what a receiver-typing channel could reach. Cannot flatter the channel. */
    upperBound: {
      separableRows: separableRows.length,
      shareOfAmbiguous: +(separableRows.length / Math.max(1, ambiguous.length)).toFixed(4),
      shareOfResidual: +(separableRows.length / Math.max(1, dump.length)).toFixed(4),
      filesWithAnySeparableRow: separableByFile.size,
      /** the weakest possible evidence a channel would have something to bind to */
      rowsWhoseOwnerTypeIsDeclaredInTheCallingFile: rowsWhoseOwnerIsDeclaredInTheCallingFile,
      filesWithAny,
      note:
        "This is an UPPER BOUND by construction: it counts a row separable when the DECLARATIONS differ, " +
        "which is the most generous reading. A real channel additionally needs the receiver type WRITTEN " +
        "in the file (this lane's per-file model has no inference), so the true reachable set is smaller.",
    },
  }
  writeFileSync(outPath, JSON.stringify(out, null, 2))
  console.log(`repo ${repo} · residual ${dump.length} · ambiguous ${ambiguous.length} · unresolved ${unresolved.length}`)
  console.log(`census: ${ownersByName.size} declared names`)
  for (const [k, v] of Object.entries(out.buckets)) {
    console.log(`${String(v.rows).padStart(6)}  ${(v.shareOfAmbiguous * 100).toFixed(1).padStart(5)}% of ambiguous  ${k}`)
    console.log(`              ${v.top.join(" ")}`)
  }
  console.log(`\nUPPER BOUND for a receiver-typing channel:`)
  console.log(`  separable rows ${separableRows.length} = ${(out.upperBound.shareOfAmbiguous * 100).toFixed(1)}% of ambiguous, ${(out.upperBound.shareOfResidual * 100).toFixed(1)}% of the whole calls residual`)
  console.log(`  rows whose owner type is DECLARED IN THE CALLING FILE: ${rowsWhoseOwnerIsDeclaredInTheCallingFile}`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
