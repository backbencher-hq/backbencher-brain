// TYPESCRIPT LANE — CORPUS DRIFT AGAINST THE DECLARATION'S RECORDED MANIFEST.
//
// WHY THIS EXISTS: the lane's residual is a number over a POPULATION, and a population that moved
// under it makes every earlier number a statement about a tree that no longer exists. This measures
// the drift directly — admitted set NOW vs the recorded `validation/m14/instruments/typescript/
// corpus-manifest.json` — so a re-run can say whether it measured the declared population or a
// different one.
//
// It does NOT produce a residual. It produces the DENOMINATOR the residual would be measured over.
//
// Usage: BB_CORPUS_ROOT=$HOME/bb_tests/repositories bun run script/m14/ts-r1-corpus-drift.ts [--json]
import { readFileSync } from "node:fs"
import { admitCorpus } from "./ts-corpus"

const ROOT = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"
const EXTS = [".ts", ".tsx", ".mts", ".cts"]
const MANIFEST = "validation/m14/instruments/typescript/corpus-manifest.json"

const now = admitCorpus(ROOT, EXTS)
const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as {
  totals: { admitted: number; repos: number; populationDigest: string }
  repos: Array<{ repo: string; gitHead: string; trackedTsFamily: number; admitted: number }>
}

const byRepo = new Map<string, number>()
for (const f of now.files) {
  const rel = f.slice(ROOT.length + 1)
  const repo = rel.split("/")[0]
  byRepo.set(repo, (byRepo.get(repo) ?? 0) + 1)
}

const declared = new Map(manifest.repos.map((r) => [r.repo, r]))
/**
 * ★⇒⇒⇒ THE MANIFEST'S OWN COLUMNS DO NOT ADD UP, AND THAT IS MEASURED RATHER THAN ASSUMED.
 *
 * `totals.admitted` is 17,366, but summing the per-repo `admitted` column gives **20,258** — a
 * 2,892-file gap that no reader could see without adding the column up. Two repos carry an
 * `admitted` ABOVE their own `trackedTsFamily` (gql-graphql 4,152 of 1,678 tracked; graphql-js
 * 836 of 418 — exactly 2x each), which is arithmetically impossible: a repo cannot admit more
 * files than it tracks under the lane's own extension set.
 *
 * ⇒ THE HONEST READING IS THAT `admitted` IN THAT COLUMN IS NOT A COUNTER OF THIS WALK. The
 * comparison below therefore uses `trackedTsFamily` — the column that measures what it names —
 * and the inconsistency is REPORTED, not silently corrected here: re-deriving the manifest is a
 * master action (the canonical arm writes it), and this instrument may not write its own input.
 */
const declaredSumAdmitted = manifest.repos.reduce((n, r) => n + r.admitted, 0)
const declaredSumTracked = manifest.repos.reduce((n, r) => n + r.trackedTsFamily, 0)
const manifestInconsistent =
  declaredSumAdmitted !== manifest.totals.admitted || declaredSumTracked !== manifest.totals.admitted
const changed: Array<{ repo: string; declared: number; now: number }> = []
for (const [repo, n] of [...byRepo].sort((a, b) => a[0] < b[0] ? -1 : 1)) {
  const d = declared.get(repo)
  if (!d) { changed.push({ repo, declared: 0, now: n }); continue }
  if (d.trackedTsFamily !== n) changed.push({ repo, declared: d.trackedTsFamily, now: n })
}
for (const [repo, d] of declared) {
  if (!byRepo.has(repo)) changed.push({ repo, declared: d.admitted, now: 0 })
}

const out = {
  instrument: "ts-r1-corpus-drift.ts",
  root: ROOT,
  extensions: EXTS,
  declared: {
    admitted: manifest.totals.admitted,
    repos: manifest.totals.repos,
    populationDigest: manifest.totals.populationDigest,
    from: MANIFEST,
  },
  now: {
    admitted: now.files.length,
    repos: now.repos.size,
    reposSeen: now.reposSeen,
    absent: now.absent,
    overCap: now.overCap,
    overCapLargest: now.overCapLargest,
  },
  drift: now.files.length - manifest.totals.admitted,
  // ★ THE MANIFEST CONTRADICTS ITSELF and this run says so rather than picking the column that
  // agrees with it. `admittedSum` 20,258 vs `totals.admitted` 17,366 is a 2,892-file gap; the
  // comparison above therefore uses `trackedTsFamily`, which is the column that measures what it
  // names. Re-deriving the manifest is the canonical arm's action, not this instrument's.
  manifestConsistency: {
    admittedColumnSum: declaredSumAdmitted,
    trackedTsFamilySum: declaredSumTracked,
    totalsAdmitted: manifest.totals.admitted,
    consistent: !manifestInconsistent,
    note: manifestInconsistent
      ? `the per-repo \`admitted\` column sums to ${declaredSumAdmitted} against \`totals.admitted\` ${manifest.totals.admitted}; two repos carry an \`admitted\` ABOVE their own \`trackedTsFamily\` (impossible), so this comparison uses \`trackedTsFamily\` and the inconsistency is REPORTED rather than corrected`
      : "the per-repo columns sum to totals.admitted",
  },
  changedRepos: changed,
  verdict: changed.length === 0 ? "SAME POPULATION" : "DRIFTED — the declared residual was measured over a DIFFERENT admitted set",
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(out, null, 2))
} else {
  console.log(`corpus drift — typescript, ${EXTS.join("/")}`)
  console.log(`declared : ${out.declared.admitted} admitted across ${out.declared.repos} repos (digest ${out.declared.populationDigest.slice(0, 16)}…)`)
  console.log(`now      : ${out.now.admitted} admitted across ${out.now.repos} repos (${out.now.reposSeen} seen, ${out.now.absent} absent, ${out.now.overCap} over cap)`)
  console.log(`drift    : ${out.drift > 0 ? "+" : ""}${out.drift} file(s)`)
  for (const c of changed) console.log(`  ${c.repo.padEnd(22)} declared ${String(c.declared).padStart(5)}  now ${String(c.now).padStart(5)}  (${c.now - c.declared > 0 ? "+" : ""}${c.now - c.declared})`)
  const mc = out.manifestConsistency
  console.log(`manifest : admitted column sums to ${mc.admittedColumnSum}, trackedTsFamily sums to ${mc.trackedTsFamilySum}, totals.admitted says ${mc.totalsAdmitted} — ${mc.consistent ? "CONSISTENT" : "INCONSISTENT"}`)
  if (!mc.consistent) console.log(`  ${mc.note}`)
  console.log(`VERDICT: ${out.verdict}`)
}
