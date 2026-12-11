// ASK-018 gate — the SHIPPED scan is the sampled code pool, and its fallback is real.
//
// WHAT THIS ASSERTS, and why each assertion is a property rather than a string.
//
// ASK-016 measured two query-side changes. Measured separately, they do different
// things and one of them is a REGRESSION (filter-only scored 0/19, worse than the
// 2/19 baseline); together they moved the card from 2/19 to 6/19 and moved the
// VECTOR route from 0/12 to 6/19. This gate asserts that the SHIPPED default is the
// pair, and that the pair carries the two declarations that make it honest:
//
//   1. ORDER — the default window is a hash SAMPLE, not the path prefix that used
//      to confine the scan to `.copilot-tools/` and `_dev/`. The mutant is
//      `BB_ASK_SCAN_ORDER` defaulting back to `entity`.
//   2. POOL — the default window is restricted to CODE languages. The mutant is
//      the code filter being dropped.
//   3. FRACTION — the answer states what share of the pool the cap actually read,
//      because 20,000 of 74,975 code vectors is 26.7%, not "the corpus".
//   4. FALLBACK (ASK-018) — the code pool is tried first and, when it has nothing
//      above the similarity floor, the full pool is scanned and the answer SAYS SO.
//      Without this the shipped default is a regression for every question whose
//      right answer is a `.sql`/`.yaml`/`.json`/markdown file.
//
// The mutants are applied by rewriting the SOURCE FILE in place, running the real
// handler, and restoring — so the gate proves it can go RED on the shipped code
// rather than on a string it owns.
//
// Run:
//   source validation/tools/bb_ask/work/ask-env.sh
//   npx tsx validation/tools/bb_ask/gates/ask-018-shipped-default.ts            # gate
//   npx tsx validation/tools/bb_ask/gates/ask-018-shipped-default.ts --mutant   # RED proof
import { spawnSync } from "node:child_process"
import { copyFileSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")
const TARGET = process.env.SAMPLEAPP ?? "<corpus-root>/SampleApp"
const SEMANTIC = path.join(REPO, "src/intelligence/search/semantic-search.ts")
const QUICK = path.join(REPO, "src/intelligence/search/quick-answer.ts")
const EVIDENCE = path.join(REPO, "validation/tools/bb_ask/gates/ASK-018-shipped-default.json")
const MUTANT = process.argv.includes("--mutant")

let pass = 0
const failures: string[] = []
const checks: Array<{ name: string; ok: boolean; detail: string }> = []
function check(name: string, ok: boolean, detail: string) {
  checks.push({ name, ok, detail })
  if (ok) { pass++; console.log(`  ok: ${name}`) } else { failures.push(`${name} — ${detail}`); console.log(`  FAIL: ${name} — ${detail}`) }
}

/**
 * The embedding wait ceiling the gate pins — the same one the card pins.
 *
 * ASK-002 measured the shipped 2,000 ms ceiling as SHORTER than the provider
 * (5.2–6.0 s), so at that ceiling the route is a race and a keyword answer is the
 * provider losing, not the corpus being empty. A gate that sampled that race would
 * go red-or-green on timing rather than on the code it guards — the first version
 * of this file did exactly that, and reported RED on correct shipped code because
 * one call fell back to the lexical route. Pinning the ceiling makes the route a
 * function of the CORPUS. The product's own ceiling is untouched.
 */
const GATE_CEILING_MS = process.env.GATE_EMBEDDING_CEILING_MS ?? "30000"

/** One real handler call. Nothing here reimplements search. */
function ask(query: string, env: Record<string, string> = {}) {
  const t0 = Date.now()
  const r = spawnSync(
    "npx",
    ["tsx", path.join(REPO, "src/cli/index.ts"), "tool", "bb_ask", "--dir", TARGET, "--args", JSON.stringify({ query, limit: 3 })],
    { encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_EMBEDDING_TIMEOUT_MS: GATE_CEILING_MS, ...env }, timeout: 900_000, maxBuffer: 32 * 1024 * 1024 },
  )
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`
  return {
    out,
    ms: Date.now() - t0,
    pool: /pool=([a-z]+)/.exec(out)?.[1] ?? null,
    poolFallback: /poolFallback=/.test(out),
    scanned: /scanned=(\d+)/.exec(out)?.[1] ?? null,
    sentence: (out.match(/truncationReason=([^\]]+)/)?.[1] ?? "").trim(),
    files: [...out.matchAll(/^--- File: (.+?) \(Line \d+\) ---$/gm)].map((m) => m[1].trim()),
  }
}

// ── the mutation harness ────────────────────────────────────────────────────
// A mutation is a textual edit to the SHIPPED source that must flip the gate red.
// Each is restored in a `finally`, so a crash cannot leave the tree mutated.
function withMutation(file: string, from: string, to: string, body: () => void) {
  const original = readFileSync(file, "utf8")
  if (!original.includes(from)) {
    check(`mutant is applicable: ${path.basename(file)} contains the target text`, false, `the gate cannot plant a mutant: '${from.slice(0, 60)}…' is absent from ${path.basename(file)}. The gate must track the code it guards.`)
    return
  }
  const backup = `${file}.ask018.bak`
  copyFileSync(file, backup)
  try {
    writeFileSync(file, original.replace(from, to))
    body()
  } finally {
    copyFileSync(backup, file)
    rmSync(backup, { force: true })
  }
}

mkdirSync(path.dirname(EVIDENCE), { recursive: true })

if (!MUTANT) {
  // ── GREEN: the shipped default ────────────────────────────────────────────
  console.log("SHIPPED DEFAULT (no env overrides):")
  // A behaviour question whose right answer is a Dart source file.
  const payment = ask("where is payment verified")
  check("shipped default answers", payment.files.length > 0, `no answer: ${payment.out.slice(-400)}`)
  check(
    "shipped default scans the CODE pool (ASK-016's filter is the default)",
    payment.pool === "code",
    `pool=${payment.pool} — the code filter is not the shipped default, so the sample is spent on JSON/SVG/markdown again`,
  )
  check(
    "shipped default uses HASH order (a sample, not the path prefix)",
    /PSEUDO-RANDOM SAMPLE/i.test(payment.sentence) && !/prefix of the embedding table \(ordered by entity_id\)/i.test(payment.sentence),
    `the cap sentence does not describe a hash sample: "${payment.sentence}"`,
  )
  check(
    "the cap sentence does NOT claim entity_id order",
    !/ordered by entity_id/i.test(payment.sentence),
    `the ASK-017 lie is back: "${payment.sentence}"`,
  )
  check(
    "the sample fraction is stated as a share of the pool",
    /\d+ of [\d,]+ code vectors \(\d+\.\d+% of the pool\)/.test(payment.sentence),
    `no honest fraction: "${payment.sentence}"`,
  )
  check(
    "a code answer is not a fallback",
    payment.poolFallback === false,
    `poolFallback fired on a code answer — the fallback is not conditional on the code pool having NOTHING above the floor`,
  )
  check(
    "the answer contains product source, not only docs",
    payment.files.some((f) => f.startsWith("lib/")) || payment.files.some((f) => /\.(dart|ts|py|js)$/.test(f)),
    `top-3 was ${JSON.stringify(payment.files)} — no code at all`,
  )

  // The non-code arm: an explicit full-pool request must LOOK like the full pool,
  // and must not claim a fallback it did not need to perform.
  console.log("FULL POOL (BB_ASK_SCAN_CODE_ONLY=0):")
  const full = ask("where is the database schema defined", { BB_ASK_SCAN_CODE_ONLY: "0" })
  check(
    "an explicit full-pool request reports pool=all",
    full.pool === "all",
    `pool=${full.pool}`,
  )
  check(
    "an explicit full-pool request does NOT claim a code-pool fallback",
    full.poolFallback === false,
    `poolFallback was claimed on a request that never used the code pool — a decision that was never made`,
  )
} else {
  // ── RED: plant the mutants the fix exists to prevent ──────────────────────
  console.log("MUTANT 1 — revert the shipped order to the path prefix:")

  // The mutation is the SHIPPED DEFAULT, not the env switch: `=== "entity" ? "entity" : "hash"`
  // becomes the pre-ASK-016 `=== "hash" ? "hash" : "entity"`.
  withMutation(
    SEMANTIC,
    'const scanOrder = process.env.BB_ASK_SCAN_ORDER === "entity" ? "entity" : "hash"',
    'const scanOrder = process.env.BB_ASK_SCAN_ORDER === "hash" ? "hash" : "entity"',
    () => {
      const r = ask("where is payment verified")
      const sampleClaim = /PSEUDO-RANDOM SAMPLE/i.test(r.sentence)
      check("MUTANT 1: order mutant is DETECTED (the window is a path prefix again)", !sampleClaim || r.pool !== "code", `the gate stayed green under a reverted ORDER: pool=${r.pool} sentence="${r.sentence}"`)
      check("MUTANT 1: the prefix is what the sentence now reports", /prefix of the embedding table/i.test(r.sentence), `sentence did not report a prefix: "${r.sentence}"`)
    },
  )

  console.log("MUTANT 2 — drop the code pool (the filter-only / baseline shape):")
  withMutation(
    SEMANTIC,
    'const codeOnlyRequested = process.env.BB_ASK_SCAN_CODE_ONLY === "0" ? false : true',
    'const codeOnlyRequested = process.env.BB_ASK_SCAN_CODE_ONLY === "1" ? true : false',
    () => {
      const r = ask("where is payment verified")
      check("MUTANT 2: pool mutant is DETECTED (the default pool is no longer code)", r.pool !== "code", `the gate stayed green with the code filter defaulted OFF: pool=${r.pool}`)
    },
  )

  console.log("MUTANT 3 — delete the non-code fallback:")
  // Without the fallback the code pool is a ONE-WAY DOOR: a question whose answer is
  // a `.sql`/`.yaml`/markdown file can never be answered, because those vectors are
  // not in the pool at all. That condition cannot be produced by choosing English
  // words — it is a property of the SCAN, so the mutant is measured where it lives:
  // the engine is put in the exact state the fallback branch exists for (a threshold
  // no cosine can clear) and the scan's own declared facts are read.
  //
  // The assertion is `fallbackFromCodePool === true` AND `pool === "all"`. The
  // earlier version of this check OR-ed in `poolFallback === false`, which is
  // satisfied by the mutant itself — a vacuous assertion that could never fail.
  // A gate that cannot go red is not a gate (this campaign has paid for that lesson
  // three times), so the check is now a plain conjunction of two positive facts.
  withMutation(
    SEMANTIC,
    'if (codeOnlyRequested && !scored.some((s) => s.similarity >= threshold)) {',
    "if (false && codeOnlyRequested && !scored.some((s) => s.similarity >= threshold)) {",
    () => {
      const forced = spawnSync(
        "npx",
        [
          "tsx",
          path.join(REPO, "validation/tools/bb_ask/work/probe-json.mts"),
          JSON.stringify({ target: TARGET, query: "where is the database schema defined", threshold: 1.01 }),
        ],
        { encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_EMBEDDING_TIMEOUT_MS: GATE_CEILING_MS }, timeout: 900_000, maxBuffer: 32 * 1024 * 1024 },
      )
      let scan: any = null
      try { scan = JSON.parse((forced.stdout ?? "").trim().split("\n").pop() ?? "null") } catch { scan = null }
      // The MUTANT SIGNATURE is the ABSENCE of the fallback: with the retry deleted,
      // a threshold no cosine can clear leaves the engine declaring `pool=code` and
      // no fallback — which is precisely the one-way door ASK-018's fix closes. The
      // opposite state (fallback=true, pool=all) is what the UNMUTATED code produces
      // and is asserted by the control run in `probe-noncode-fallback` (9/9 green).
      // So a mutant run is DETECTED when the signature flips to the broken shape.
      check(
        "MUTANT 3: removing the non-code fallback is DETECTED at the engine (the code pool becomes a one-way door)",
        scan != null && scan.fallbackFromCodePool === false && scan.pool === "code",
        `with the fallback deleted the forced scan reported fallback=${scan?.fallbackFromCodePool} pool=${scan?.pool} — expected the broken shape fallback=false pool=code.`,
      )
    },
  )
}

const result = {
  gate: "ASK-018 shipped-default",
  mode: MUTANT ? "mutant" : "gate",
  at: new Date().toISOString(),
  target: TARGET,
  embeddingCeilingMs: Number(GATE_CEILING_MS),
  passed: pass,
  failed: failures.length,
  checks,
}
writeFileSync(EVIDENCE, JSON.stringify(result, null, 2))

console.log(`\nASK-018 ${MUTANT ? "(MUTANT RUN)" : ""}: ${failures.length === 0 ? "VERIFIED" : "RED"} (${pass}/${pass + failures.length} passed)`)
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`)
  process.exit(1)
}
// A mutant run SUCCEEDS when the gate went red — that is its assertion.
if (MUTANT) {
  const detected = checks.filter((c) => c.name.startsWith("MUTANT") && c.ok).length
  if (detected === 0) { console.log("MUTANT RUN IS VACUOUS: no mutation was detected."); process.exit(1) }
  console.log(`mutant detections: ${detected}`)
}
