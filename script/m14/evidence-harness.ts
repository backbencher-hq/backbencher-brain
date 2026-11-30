/**
 * M14.0.F2 — Evidence Harness v2
 *
 * The ONLY sanctioned way to write validation/m14/results/*.json.
 * Agents write code; this harness writes evidence. Hand-edited results are
 * invalid by definition (drift test regenerates and compares bytes).
 *
 * Honesty properties enforced here (docs/M14-HONESTY-CONTRACT.md):
 *   - canonical schema: missing required fields => rejected
 *   - claimLevel is the strict L0-L5 enum — no synonyms, no "done", no "green"
 *   - limitations[] must be non-empty OR carry an explicit justification
 *   - banned-vocabulary lint over every string in the artifact (contract §1)
 *   - deterministic output: sorted keys + commit-time timestamp =>
 *     regeneration at the same HEAD is byte-identical (drift = tampering)
 *   - MEASUREMENT_RECORDS: a NAMED allowlist of canonical results files that are live MEASUREMENT
 *     REGISTERS with consumers rather than schemaVersion-2 claims. They are validated as parseable
 *     JSON only, listed by name in `validate` output, and never treated as claims. The list is
 *     exported so any reader can audit it; adding a file requires naming its role and consumer.
 *
 * CLI:
 *   bun run script/m14/evidence-harness.ts validate            # gate all results
 *   bun run script/m14/evidence-harness.ts selftest            # prove rejections work
 */
import * as fs from "fs"
import * as os from "os"
import * as path from "path"
import { execSync } from "child_process"
import { canonicalizeKeys, sealFor } from "../lib/evidence.ts"

const ROOT = process.env.BB_M14_ROOT ? path.resolve(process.env.BB_M14_ROOT) : path.resolve((import.meta as any).dirname ?? path.dirname(Bun?.main ?? process.argv[1] ?? "."), "..", "..")
const RESULTS_DIR = path.join(ROOT, "validation", "m14", "results")

export const CLAIM_LEVELS = ["L0", "L1", "L2", "L3", "L4", "L5"] as const
export type ClaimLevel = (typeof CLAIM_LEVELS)[number]

/**
 * MEASUREMENT_RECORDS — the NAMED allowlist of canonical `validation/m14/results/*.json` files that
 * are MEASUREMENT REGISTERS, not schemaVersion-2 claims.
 *
 * The gate's contract is "claims only": every schemaVersion-2 artifact is written by `emitEvidence`
 * and carries an issueId/claimLevel/checks/limitations envelope. Some records live in the same
 * directory because a LIVE CONSUMER reads or writes them at this canonical path (a lane declaration,
 * the fleet guard, the docs gate, a merge source), so relocating them breaks the consumer, and
 * inventing a claim envelope around a measurement would fabricate the claim. They are listed here
 * BY BASENAME with the role, the consumer and why they are not claims; `validateFile` accepts them
 * as parseable JSON only (shape-free), and `validate` prints each one by name and counts it valid.
 * This is a visible adjudicated allowlist, never a silent skip: deleting an entry turns that file
 * back into a schemaVersion error, and adding one requires writing its reason here.
 */
export const MEASUREMENT_RECORDS: Record<string, string> = {
  "M14.0.F5.lane-measurements.json":
    "per-lane differential verdict record written by differential.ts (a scoped run MERGES into it) and read by verify-fleet.ts to decide every lane's differential status; missing/unexplained counts + pin disposition, no claim envelope.",
  "analyzer-docs.json":
    "repo-wide analyzer-doc coverage measurement written by verify-analyzer-docs.ts (audit:analyzer-docs) and quoted by docs/analyzers; per-page section/cell counts, no claim envelope.",
  "inbound-fleet.json":
    "per-lane inbound census memory written by verify-fleet.ts; the partition of declared edges per lane, a measurement, not a claim.",
  "mutants-fleet.json":
    "fleet mutation-battery result (per-lane caught/survived/survivor ids) written by the battery and read by verify-fleet.ts; a count record, no claim envelope.",
  "go-baseline-chunks.json":
    "per-chunk go-population baseline measurements + aggregate written by go-baseline-driver.ts; a row record, no claim envelope.",
  "fsharp-error-repro.json":
    "the 24 minimal fsharp reproducers written by the lane's record instrument and read by script/m60/fsharp-0312-repro-battery.ts as its test input; measurement input, not a claim.",
  "go-whole-population-closure.json":
    "go whole-population arm closure (slice list + eleven-term arithmetic) written by merge-arm-slices.ts via go-arm-runner.sh and read by go-declaration.ts; a measurement, not a claim.",
  "kotlin-whole-population-closure.json":
    "kotlin whole-population arm closure written by merge-arm-slices.ts via kotlin-arm-runner.sh and read by kotlin-declaration.ts; a measurement, not a claim.",
  "json-whole-population-closure.json":
    "json whole-population arm closure written by merge-arm-slices.ts via finish-populations.sh; a measurement, not a claim.",
  "cpp-whole-population-closure.json":
    "cpp whole-population arm closure written by merge-arm-slices.ts via finish-populations.sh; a measurement, not a claim.",
}

// Contract §1 — banned verdict vocabulary. Word-boundary matched, case-insensitive.
export const BANNED_TERMS = [
  "perfect", "perfection", "complete", "fully done", "production-ready",
  "bulletproof", "rock-solid", "battle-tested",
  "extensively tested", "thoroughly reviewed",
  "should work", "expected to pass",
  "100% coverage", "100% verified",
]

export interface Check {
  id: string
  description: string
  /** `retired` is for a finding that is DECIDED rather than outstanding: a mutant
   *  that cannot be made fixtureable any more, retired with a written-down reason
   *  and its transform kept so restoring it is a one-line change. It stays VISIBLE in
   *  the artifact so nothing is hidden, and it is excluded from any failure count —
   *  filing a decision as a defect is what makes a register lie. Additive: every
   *  existing artifact uses only `pass`/`fail` and remains valid. */
  status: "pass" | "fail" | "retired"
  detail?: string
}
export interface Limitation {
  description: string
  justification?: string // required if this evidence claims L4+ with no other limitations? always recommended
}
/** A limitation as an emitter may write it: the object form above, or plain
 *  prose. Both shapes are already on disk — measured over the 335 JSONs in
 *  `validation/**` that carry a `limitations` array, 304 contain at least one
 *  STRING entry (826 string entries against 84 object entries), and 4 of this
 *  harness's own 69 schemaVersion-2 artifacts carry strings. The harness has
 *  always TOLERATED both at runtime (`l?.description ?? ""` reads an absent
 *  description as empty); rejecting the prose shape at the type level only
 *  pushed authors into `as any`. The array is now typed as what the callers
 *  actually pass, and the banned-vocabulary lint below reads BOTH shapes so a
 *  string limitation is a claim in exactly the same sense an object one is. */
export type LimitationInput = string | Limitation
export interface EvidenceInput {
  issueId: string
  title: string
  claimLevel: ClaimLevel
  layers: string[]
  checks: Check[]
  limitations: LimitationInput[]
  reviewers?: string[]
  /** repo -> commit SHA, OR the wider per-lane pin ROW shape. Two committed artifacts in
   *  `validation/m14/results` (and the results/archive it is beside) carry rows
   *  (`M14.0.F14.json` = {repo, lang, files, draw}; `results/archive/yaml-f5-differential.json`
   *  = {corpus, pin, available, drawn, stride}) and the
   *  harness has always spread whatever it is given into the artifact unchanged — the
   *  declaration named only the object form, so those two producers had to be wrong. */
  corpusPins?: Record<string, string> | Array<Record<string, string | number>>
  mutationLog?: { mutant: string; injectedAt: string; caughtBy: string }[]
  data?: Record<string, unknown> // tool-specific payload (sorted deterministically)
}

export interface Validation {
  ok: boolean
  errors: string[]
  warnings: string[]
}

// ---------- deterministic serialization ----------
function stableStringify(value: unknown): string {
  return JSON.stringify(sortValue(value), null, 2)
}
function sortValue(v: unknown): any {
  if (Array.isArray(v)) return v.map(sortValue)
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {}
    for (const k of Object.keys(v as any).sort()) out[k] = sortValue((v as any)[k])
    return out
  }
  return v
}
function gitCommit(): string {
  return execSync("git rev-parse HEAD", { cwd: ROOT }).toString().trim()
}
function gitCommitTime(): string {
  return execSync("git log -1 --format=%cI", { cwd: ROOT }).toString().trim()
}

// ---------- lint ----------
export function lintBanned(text: string): string[] {
  const hits: string[] = []
  for (const term of BANNED_TERMS) {
    const re = new RegExp(`\\b${term.replace(/[-]/g, "\\-")}\\b`, "i")
    if (re.test(text)) hits.push(term)
  }
  return hits
}

/**
 * The strings contract §1 lints, for one parsed artifact: the agent-authored
 * CLAIM fields, and nothing else. Exported because a second gate
 * (`script/m14/verify-honesty.ts`) has to enforce the same rule over the same
 * files, and a rule spelled twice is a rule that can drift into two rules.
 *
 * The exclusion of everything else is the point, not an oversight: an artifact's
 * data payload quotes the corpus it measured ("_comp_complete_longopt",
 * "AutoCompleteAtCursorImpl"), and a gate that reads those as verdicts cannot be
 * satisfied by honest work at all.
 */
export function claimFields(a: any): string[] {
  // A payload's SHAPE must never decide whether the lint runs. Every list below is
  // read as a list or not read at all: `validation/m14/fixtures/xml/residual-true-population.json`
  // carries `limitations` as an object map (name -> prose), and
  // `(... ?? []).flatMap` on it is a TypeError that killed the honesty gate
  // outright — a crash, not a verdict, so the gate said nothing at all about the
  // 2,133 files it exists to read. A non-array limitation is now flattened to the
  // strings it holds (more prose linted, never less), and the two other lists are
  // guarded so a future fixture cannot re-create the same death.
  const list = (v: unknown): any[] => (Array.isArray(v) ? v : [])
  return [
    a?.title ?? "",
    ...list(a?.checks).map((c: any) => `${c?.description ?? ""} ${c?.detail ?? ""}`),
    // A string limitation is prose and therefore a claim: lint it as itself, not
    // as an object with no fields (which read as the empty string and was
    // invisible to the lint). Measured before this change: 0 of the 69 harness
    // artifacts that carry string limitations trip a banned term, so tightening
    // the lint here changes no existing verdict.
    ...(Array.isArray(a?.limitations)
      ? a.limitations.flatMap((l: any) =>
          typeof l === "string" ? [l] : [l?.description ?? "", l?.justification ?? ""])
      : a?.limitations && typeof a.limitations === "object"
        ? collectStrings(a.limitations)
        : a?.limitations === undefined || a?.limitations === null
          ? []
          : [String(a.limitations)]),
    ...list(a?.mutationLog).map((m: any) => `${m?.description ?? ""} ${m?.detail ?? ""}`),
  ]
}
function collectStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === "string") out.push(v)
  else if (Array.isArray(v)) v.forEach(x => collectStrings(x, out))
  else if (v && typeof v === "object") Object.values(v).forEach(x => collectStrings(x, out))
  return out
}

// ---------- emit ----------
export function emitEvidence(input: EvidenceInput, resultsDir = RESULTS_DIR): string {
  const artifact = {
    schemaVersion: 2,
    issueId: input.issueId,
    title: input.title,
    governance: "docs/M14-HONESTY-CONTRACT.md",
    commit: gitCommit(),
    committedAt: gitCommitTime(),
    runtime: `node ${process.version}`,
    claimLevel: input.claimLevel,
    layers: input.layers,
    checks: input.checks,
    limitations: input.limitations.length ? input.limitations : [{ description: "__NONE__" }],
    ...(input.reviewers ? { reviewers: input.reviewers } : {}),
    ...(input.corpusPins ? { corpusPins: input.corpusPins } : {}),
    ...(input.mutationLog ? { mutationLog: input.mutationLog } : {}),
    ...(input.data ? { data: input.data } : {}),
  }
  const validation = validateArtifact(artifact)
  if (!validation.ok) {
    throw new Error(`Refusing to emit invalid evidence for ${input.issueId}:\n` + validation.errors.join("\n"))
  }
  fs.mkdirSync(resultsDir, { recursive: true })
  const file = path.join(resultsDir, `${input.issueId}.json`)
  // M49 #761 (process gate): evidence files are shared across agents/laptops —
  // a mid-write crash (or a killed parallel run) previously left TRUNCATED
  // evidence that read as empty baselines, and stale evidence could masquerade
  // as fresh at an unrelated HEAD. Writes are now ATOMIC (tmp+rename: readers
  // never see a partial file) and every artifact carries its lineage
  // (regeneratedAtCommit + timestamp) so gate consumers can detect staleness.
  const lineage = {
    ...artifact,
    regeneratedAtCommit: gitCommit(),
    // COMMIT time, not wall clock — see the seal note below. Two re-emissions at the same HEAD
    // must be byte-identical: that is this harness's determinism claim (checked by the F2 probe,
    // which emits twice into a temp dir and compares), it is what makes the sealed digest stable
    // for a reader who re-runs a producer, and it is what the M49 lineage gate needs (a parseable
    // date, which a commit time is). A wall-clock stamp here ALSO differed between the two
    // emissions, and because the seal digests the whole record it dragged `contentSha256` with
    // it: measured 2026-10-12, emitting F2's probe payload twice gave two different digests whose
    // only textual difference was this line. Readers that displayed it as "when the artifact was
    // produced" now display the commit it describes, which is the more useful fact and the one
    // `regeneratedAtCommit` already carries.
    regeneratedAt: gitCommitTime(),
  }
  // M61 D-1 (the seal law) — THIS WRITER IS 42 SCRIPTS' ONLY WRITE PATH, and it
  // used to stamp RAW JSON. Every m14 record it wrote therefore carried no
  // `bbSeal`: the seal machinery could never verify them, and a re-run
  // SILENTLY DE-SEALED records that a one-shot M61 refresh had sealed
  // (validation/m14/results/M14.0.SPEC.json is the measured instance — the M61
  // seal register recorded its digest, then a lane re-measure here rewrote the
  // file raw and the register no longer matched any seal in the record). The
  // seal is computed over the CANONICALIZED record — the same sorted-key shape
  // `stableStringify` writes — so a verifier that parses the file, drops the
  // envelope and re-serializes recomputes exactly the digest sealed here
  // (script/lib/evidence.ts verifySeal). Key order is load-bearing for that
  // recomputation: sealing the unsorted in-memory object while writing sorted
  // bytes would produce a record whose own seal reads as `tampered`.
  const canonical = canonicalizeKeys(lineage)
  // The seal's `sealedAt` is the COMMIT time, not the wall clock, and that is load-bearing
  // rather than cosmetic (found 2026-10-12 by re-emitting F2 after the sealing fix landed):
  // this harness's own determinism claim is "sorted keys + commit-time timestamp => regeneration
  // at the same HEAD is byte-identical (drift = tampering)", and `Object.keys`-sorted bytes with a
  // `new Date()` seal inside them are not byte-identical across two runs — so the sealed write path
  // broke the property it was added to serve. The F2 gate measures exactly this (emit twice into a
  // temp dir, compare after stripping the lineage timestamp), and it read `pass` for two days only
  // because F2's committed artifact was emitted BEFORE sealing existed. `sealedAt` is not part of
  // the sealed content (`sealFor` digests the record without the envelope), so nothing already on
  // disk loses validity: re-sealing a legacy record keeps its old `sealedAt`, which is honest.
  const seal = sealFor(canonical, new Date(gitCommitTime()))
  const payload = stableStringify({ ...(canonical as Record<string, unknown>), bbSeal: seal }) + "\n"
  // ── CHECK-ONLY MODE (BB_EVIDENCE_CHECK) ──────────────────────────────────────────────────────
  //
  // THIS WRITER IS A SIDE EFFECT OF READING, and that has repeatedly cost lanes their evidence.
  // `validation/m14/results/M14.0.SPEC.json` is the measured instance: a SCOPED run
  // (`--lang erlang`) reads the shared ledger to merge its row, and the same call then REWRITES the
  // whole file — so measuring one language silently substitutes every other language's row with the
  // current run's view of it. Four lanes this round had to restore the file with
  // `git show HEAD:path > path` after an inventory run, and one of those restores was nearly missed.
  //
  // A caller checking whether a lane's record is current does not intend to publish. With
  // `BB_EVIDENCE_CHECK=1` the artifact is computed, VALIDATED and SEALED exactly as a real run
  // would, then compared against what is on disk and NOT written:
  //
  //     BB_EVIDENCE_CHECK=1  ->  exit 0 identical · exit 2 would-change (a diff is printed)
  //
  // The comparison is byte-level on the sealed payload, so it answers "would this run change the
  // record?" rather than "is the record valid?" — a distinction a lane needs before it decides to
  // commit, and one that was previously obtainable only by making the change and inspecting git.
  //
  // It is an ENV VAR, following `BB_DIFFERENTIAL` and `BB_LIST_FILES` in this codebase: no existing
  // invocation changes behaviour, and the default path below is untouched.
  if (process.env.BB_EVIDENCE_CHECK) {
    let onDisk = ""
    try { onDisk = fs.readFileSync(file, "utf8") } catch { /* absent is a difference */ }
    if (onDisk === payload) {
      console.log(`[check] ${input.issueId}: identical — ${path.relative(process.cwd(), file)}`)
      return file
    }
    console.log(`[check] ${input.issueId}: WOULD CHANGE — ${path.relative(process.cwd(), file)} (nothing written)`)
    if (process.env.BB_EVIDENCE_CHECK_DIFF) {
      const a = onDisk.split("\n"), b = payload.split("\n")
      let shown = 0
      for (let i = 0; i < Math.max(a.length, b.length) && shown < 20; i++) {
        if (a[i] !== b[i]) { console.log(`  line ${i + 1}:`); console.log(`   - ${(a[i] ?? "(absent)").slice(0, 160)}`); console.log(`   + ${(b[i] ?? "(absent)").slice(0, 160)}`); shown++ }
      }
    }
    process.exitCode = 2
    return file
  }
  const tmp = `${file}.tmp-${process.pid}`
  fs.writeFileSync(tmp, payload)
  fs.renameSync(tmp, file)
  return file
}

// ---------- validate ----------
export function validateArtifact(a: any): Validation {
  const errors: string[] = []
  const warnings: string[] = []

  const req: [string, boolean][] = [
    ["schemaVersion", typeof a?.schemaVersion === "number"],
    ["issueId", typeof a?.issueId === "string" && /^M14\./.test(a.issueId)],
    ["title", typeof a?.title === "string" && a.title.length > 0],
    ["governance", a?.governance === "docs/M14-HONESTY-CONTRACT.md"],
    ["commit", typeof a?.commit === "string" && /^[0-9a-f]{40}$/.test(a.commit)],
    ["committedAt", typeof a?.committedAt === "string"],
    ["claimLevel", CLAIM_LEVELS.includes(a?.claimLevel)],
    ["layers", Array.isArray(a?.layers)],
    ["checks", Array.isArray(a?.checks) && a.checks.length > 0],
    ["limitations", Array.isArray(a?.limitations)],
  ]
  for (const [name, ok] of req) if (!ok) errors.push(`missing/invalid required field: ${name}`)

  if (a?.limitations?.length === 1 && a.limitations[0]?.description === "__NONE__") {
    warnings.push("limitations explicitly empty — justification REQUIRED for dynamic languages (contract §3)")
    if (typeof a?.data?.limitationsJustification !== "string" || !a.data.limitationsJustification) {
      errors.push("empty limitations without data.limitationsJustification is dishonest (contract §3)")
    }
  }
  if (a?.claimLevel === "L4" || a?.claimLevel === "L5") {
    if (!Array.isArray(a?.mutationLog) || a.mutationLog.length < 3) {
      errors.push(`${a?.claimLevel} requires >=3 mutationLog entries (contract closure #3)`)
    }
  }
  for (const c of a?.checks ?? []) {
    if (!c?.id || !c?.description || !["pass", "fail", "retired"].includes(c?.status)) {
      errors.push(`malformed check entry: ${JSON.stringify(c)?.slice(0, 80)}`)
    }
  }

  // Banned-vocabulary lint over AGENT-AUTHORED claim fields only. Arbitrary
  // data payloads (corpus source lines, quoted file content, targets) are
  // EVIDENCE, not claims - a corpus comment saying 'complete the loop' must
  // not fail the gate. Claim fields are exactly where an agent could inject
  // a verdict. The set itself lives in `claimFields` so the honesty gate can
  // enforce the same rule without spelling it a second time.
  const banned = new Set<string>()
  for (const s of claimFields(a)) for (const hit of lintBanned(s)) banned.add(hit)
  if (banned.size) errors.push(`banned vocabulary present (contract §1): ${[...banned].join(", ")}`)

  return { ok: errors.length === 0, errors, warnings }
}

export function validateFile(file: string): Validation {
  let parsed: any
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch (e) {
    return { ok: false, errors: [`unparseable JSON: ${(e as Error).message}`], warnings: [] }
  }
  // REGISTERED MEASUREMENT RECORD: a live consumer reads/writes this canonical path, so it cannot be
  // relocated; it is also not a claim (no issueId/claimLevel/checks/limitations envelope). Shape-free
  // by design — the only requirement is parseable JSON — but NAMED here so the exception is visible.
  const registration = MEASUREMENT_RECORDS[path.basename(file)]
  if (registration) {
    return { ok: true, errors: [], warnings: [`registered measurement record, not evidence: ${registration}`] }
  }
  // legacy schema (schemaVersion 1, e.g. pre-harness F1 output) is rejected: migrate
  if (parsed?.schemaVersion !== 2) {
    return { ok: false, errors: [`unsupported schemaVersion (${parsed?.schemaVersion}) — regenerate via harness v2`], warnings: [] }
  }
  return validateArtifact(parsed)
}

// ---------- selftest: prove the validator rejects dishonesty ----------
export function selftest(): boolean {
  const base: EvidenceInput = {
    issueId: "M14.9.SELFTEST",
    title: "harness selftest artifact",
    claimLevel: "L2",
    layers: ["grammar-conformance"],
    checks: [{ id: "s1", description: "synthetic check", status: "pass" }],
    limitations: [{ description: "selftest fixture limitation" }],
  }
  // The scratch dir is /tmp/opencode when that exists (the harness's historical convention on the
  // development host) and the OS temp dir otherwise — a selftest that cannot run because a scratch
  // directory was cleaned is not a passing selftest, and it proves nothing about the validator.
  const tmp = fs.mkdtempSync(path.join(fs.existsSync("/tmp/opencode") ? "/tmp/opencode" : os.tmpdir(), "m14-selftest-"))

  // 1. valid artifact passes
  const goodFile = path.join(tmp, "good.json")
  fs.writeFileSync(goodFile, stableStringify(buildArtifact(base)))
  const rGood = validateFile(goodFile)

  // 2. determinism: same input => byte-identical
  const goodFile2 = path.join(tmp, "good2.json")
  fs.writeFileSync(goodFile2, stableStringify(buildArtifact(base)))

  // 3. missing fields rejected
  const bad1 = { ...buildArtifact(base) } as any
  delete bad1.claimLevel

  // 4. fake claim level rejected
  const bad2 = { ...buildArtifact(base), claimLevel: "PERFECT" }

  // 5. banned vocabulary rejected
  const bad3input = { ...base, title: "this makes the analyzer bulletproof and complete" }
  const bad3 = buildArtifact(bad3Input(bad3input))

  // 6. empty limitations without justification rejected
  const bad4 = buildArtifact({ ...base, limitations: [] } as any)

  // 7. L5 without mutationLog rejected
  const bad5 = buildArtifact({ ...base, claimLevel: "L5" })

  // 8. a REGISTERED measurement record is accepted shape-free (it is not a claim), and a registered
  //    record that is not parseable JSON is still rejected — registration waives the CLAIM envelope,
  //    never the JSON requirement.
  const registeredFile = path.join(tmp, "analyzer-docs.json")
  fs.writeFileSync(registeredFile, '{"any":"shape"}\n')
  const rRegistered = validateFile(registeredFile)
  const badRegisteredFile = path.join(tmp, "mutants-fleet.json")
  fs.writeFileSync(badRegisteredFile, "this is not json")
  const rBadRegistered = validateFile(badRegisteredFile)

  const results: [string, Validation][] = [
    ["valid artifact accepted", rGood],
    ["determinism (byte-identical)", { ok: fs.readFileSync(goodFile, "utf8") === fs.readFileSync(goodFile2, "utf8"), errors: [], warnings: [] }],
    ["missing claimLevel rejected", invert(validateArtifact(bad1))],
    ["fake claim level rejected", invert(validateArtifact(bad2))],
    ["banned vocabulary rejected", invert(validateArtifact(bad3))],
    ["empty limitations rejected", invert(validateArtifact(bad4))],
    ["L5 without mutations rejected", invert(validateArtifact(bad5))],
    ["registered measurement record accepted shape-free", rRegistered],
    ["unparseable registered record rejected", invert(rBadRegistered)],
  ]
  let allOk = true
  for (const [name, r] of results) {
    console.log(`${r.ok ? "PASS" : "FAIL"}  selftest: ${name}`)
    if (!r.ok) { allOk = false; r.errors.forEach(e => console.log("      ", e)) }
  }
  fs.rmSync(tmp, { recursive: true, force: true })
  return allOk

  function buildArtifact(inp: EvidenceInput): any {
    return JSON.parse(stableStringify(assemble(inp)))
  }
  function bad3Input(i: any): EvidenceInput { return i as EvidenceInput }
  function assemble(inp: EvidenceInput): any {
    return {
      schemaVersion: 2,
      issueId: inp.issueId,
      title: inp.title,
      governance: "docs/M14-HONESTY-CONTRACT.md",
      commit: gitCommit(),
      committedAt: gitCommitTime(),
      runtime: `node ${process.version}`,
      claimLevel: inp.claimLevel,
      layers: inp.layers,
      checks: inp.checks,
      limitations: inp.limitations.length ? inp.limitations : [{ description: "__NONE__" }],
      ...(inp.data ? { data: inp.data } : {}),
    }
  }
  function invert(r: Validation): Validation {
    return { ok: !r.ok, errors: r.ok ? ["expected rejection but artifact passed"] : [], warnings: [] }
  }
}

// ---------- CLI ----------
if (import.meta.main) {
  const cmd = process.argv[2]
  if (cmd === "selftest") {
    process.exit(selftest() ? 0 : 2)
  } else if (cmd === "validate") {
    const files = fs.existsSync(RESULTS_DIR)
      ? fs.readdirSync(RESULTS_DIR).filter(f => f.endsWith(".json")).map(f => path.join(RESULTS_DIR, f))
      : []
    if (!files.length) { console.error("no evidence files found"); process.exit(2) }
    let failed = 0
    let registeredCount = 0
    let registeredFailed = 0
    let claimFailed = 0
    for (const f of files) {
      const base = path.basename(f)
      const registration = MEASUREMENT_RECORDS[base]
      const r = validateFile(f)
      if (registration) {
        // NAMED, VISIBLE, COUNTED: registered measurement records are not claims and are not schema
        // checked, but they are listed by name with their reason and counted in the N/N total.
        registeredCount++
        console.log(`${r.ok ? "PASS" : "FAIL"}  ${base}  (registered measurement record, not evidence)`)
        if (!r.ok) { failed++; registeredFailed++; r.errors.forEach(e => console.log("      ", e)) }
        else console.log(`      why registered: ${registration}`)
        continue
      }
      console.log(`${r.ok ? "PASS" : "FAIL"}  ${base}${r.warnings.length ? "  (warnings: " + r.warnings.length + ")" : ""}`)
      if (!r.ok) { failed++; claimFailed++; r.errors.forEach(e => console.log("      ", e)) }
      else r.warnings.forEach(w => console.log("   warn:", w))
    }
    const claims = files.length - registeredCount
    console.log(`\nregistered measurement records: ${registeredCount} of ${files.length} (listed by basename in MEASUREMENT_RECORDS; parseable JSON, not claims)`)
    console.log(`${files.length - failed}/${files.length} evidence files valid (${registeredCount - registeredFailed} registered measurement record(s) + ${claims - claimFailed} schemaVersion-2 claim artifact(s))`)
    process.exit(failed ? 3 : 0)
  } else {
    console.log("usage: evidence-harness.ts validate|selftest")
    process.exit(1)
  }
}
