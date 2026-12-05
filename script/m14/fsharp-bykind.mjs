#!/usr/bin/env node
/**
 * fsharp-bykind.mjs — WRITE the fsharp lane's clause-6 `__byKind` block from a MEASURED gate log.
 *
 * WHY THIS IS A SCRIPT AND NOT AN EDIT. `kind-block.mjs` derives the counts from a gate log, but a
 * human still has to carry them into the declaration, and a carried count is exactly how this
 * programme published five magnitudes too high and two too low — and the two too-LOW ones each
 * CLEARED work that was not done. So this file does the carrying, and it refuses on every way the
 * merge could quietly go wrong.
 *
 * WHAT IT REFUSES, one line per defect it exists to catch:
 *   (1) no `population:` line                     -> a count with no population is not a measurement
 *   (2) `degraded > 0` / `failed > 0` / missing   -> a degraded run cannot source a ruling, and an
 *                                                    unread line is UNKNOWN, which is not clean
 *   (3) a zero with no decision                   -> `count: 0` ALONE is read by the gate as an
 *                                                    ABSENT count (R98), so a bare zero is a failure
 *   (4) a zero decision with no reason/falsifier  -> a verdict with no reason is prose
 *   (5) a count that disagrees with TABLE 1       -> re-derived by kind-block.mjs, never trusted
 *   (6) a log whose population does not MATCH the declaration the block is written into
 *                                                 -> a count measured on slice A is not evidence for a
 *                                                    declaration of population B. This is the trap that
 *                                                    produced `parsed=4000/4000 admitted=11807`.
 *   (7) a kind-block verdict of UNRESOLVED on a kind the caller gave no decision for
 *
 * ⚠ THE ZEROS ARE THE WHOLE DIFFICULTY, so they are NOT defaulted. A zero must arrive with an
 * explicit `--zero <kind>=<produced|notExpressible>` and a `--zero-reason <kind>=<text>`, because
 * whether a zero means "the analyzer can say it and this corpus never did" or "the analyzer cannot
 * say it" is a GRAMMAR FACT, and a script that guessed would manufacture the very claim clause 6
 * exists to test.
 *
 * ⚠ AND A KIND COUNT IS A KIND'S TOTAL EDGES, NOT ITS AMBIGUOUS-EDGE COUNT. Three lanes got this
 * wrong on the same night and the gate refused all three (R114 compares the declared count to the
 * run's TABLE 1 row). Counts here come from kind-block.mjs and from nowhere else.
 *
 * USAGE
 *   node script/m14/fsharp-bykind.mjs <gate-log> [--dry-run]
 *     --zero <kind>=<produced|notExpressible>   (repeatable)
 *     --zero-reason <kind>=<text>               (repeatable)
 *     --self-test                                prove every refusal fires (planted defects)
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import * as path from "node:path"

const DECL = "validation/m14/instruments/fsharp/incoming-declaration.json"
const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains",
               "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"]
const EXTS = "fs,fsi,fsx"
const FALSIFIER_RUN = `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories BB_GATE_DEBUG_FP=1 BB_GATE_DEBUG_MEASURED=1 npx tsx script/m14/incoming-gate.ts fsharp ${EXTS} 0`

// ── the refusal core, factored out so the self-test drives THE REAL CODE and not a copy ────────
/**
 * Derive and validate the block for one log. Returns `{ ok, code, message, block, popStr }`.
 * Every refusal returns its own exit code so a caller (and the self-test) can tell them apart.
 */
function deriveBlock(logPath, args, declPopulation) {
  const raw = readFileSync(logPath, "utf8").replace(/\0/g, "")
  const lines = raw.split("\n")

  // (1) THE MEASURING CONDITION MUST TRAVEL WITH THE NUMBER.
  const popLines = lines.filter((l) => l.trim().startsWith("population:"))
  if (popLines.length === 0) {
    return { ok: false, code: 1, message: `${logPath} carries no "population:" line — a count with no population is not a measurement` }
  }
  // ★★★ THE FINGERPRINT AND THE HUMAN LINE ARE DIFFERENT STRINGS, AND WRITING THE WRONG ONE
  // SILENTLY DISABLES THE CHECK THAT MAKES A COUNT MEANINGFUL.
  //
  // MEASURED by reading the gate rather than assuming it. What the gate PRINTS is
  //     population: 11807 parsed of 11807 sampled (corpus has 11807 .fs files across 26 repos; ...)
  // and what clause 3 and R114 COMPARE is `populationFingerprint(rep)`:
  //     parsed=11807/11807 admitted=11807 exts=fs,fsi,fsx index=no
  //
  // R114 enforces "a kind count must equal the run's edge count" ONLY when
  //     r.population === measuredPopulation
  // so a declaration carrying the HUMAN line makes `samePopulation` false on every run and SKIPS
  // the comparison entirely — a declaration that LOOKS priced and is never checked. That is the
  // invisible difference this file exists to refuse, so the FINGERPRINT is written and compared.
  //
  // The gate prints it only under BB_GATE_DEBUG_FP (R115), so the arm must set that variable. A log
  // without the line is REFUSED rather than reconstructed: a fingerprint assembled by guessing which
  // of the three population lines is authoritative is a hand-written count in another costume.
  const fpMatch = raw.match(/^\s*\[R115\] run fingerprint: ("(?:[^"\\]|\\.)*")\s*$/m)
  if (!fpMatch) {
    return {
      ok: false, code: 1,
      message: `${logPath} carries no "[R115] run fingerprint:" line — re-run the arm with BB_GATE_DEBUG_FP=1.\n    The gate PRINTS a human population line ("N parsed of M sampled") but clause 3 and R114 COMPARE the FINGERPRINT. Writing the human line makes the declared population unknown to the checker and silently skips the count comparison.`,
    }
  }
  let popStr
  try { popStr = JSON.parse(fpMatch[1]) } catch { return { ok: false, code: 1, message: `unparseable [R115] fingerprint line: ${fpMatch[1]}` } }
  if (typeof popStr !== "string" || !/^parsed=\d+\/\d+ admitted=\d+ exts=[^ ]+ index=(yes|no)$/.test(popStr)) {
    return { ok: false, code: 1, message: `fingerprint ${JSON.stringify(popStr)} is not in the gate's own form parsed=N/M admitted=N exts=... index=yes|no` }
  }
  // ★★★ AND THE COUNT CHECK MUST ACTUALLY HAVE RUN. This is the second half of the same defect, and
  // the ruby lane found it independently on the same night.
  //
  // The fingerprint proves the DECLARATION will match. It does NOT prove the RUN had measured kinds
  // to compare against: `clause6Check` only compares when `measured.size > 0`. A log whose
  // `[R114] measured kinds populated:` line is absent or reads 0 is a run where EVERY count
  // comparison was SKIPPED, and such a log produces a block that is exactly as priced as one from a
  // run that checked — indistinguishable to every reader downstream. So the arm sets
  // BB_GATE_DEBUG_MEASURED=1 and this refuses a log that did not report 14 populated kinds.
  const measuredMatch = raw.match(/^\s*\[R114\] measured kinds populated: (\d+)\s*$/m)
  if (!measuredMatch) {
    return {
      ok: false, code: 1,
      message: `${logPath} carries no "[R114] measured kinds populated:" line -- re-run the arm with BB_GATE_DEBUG_MEASURED=1.\n    Without it, clause 6 had no measured kinds to compare against and EVERY count check was skipped.`,
    }
  }
  if (Number(measuredMatch[1]) !== KINDS.length) {
    return {
      ok: false, code: 1,
      message: `[R114] measured kinds populated: ${measuredMatch[1]}, expected ${KINDS.length} -- a run that measured fewer kinds than clause 6 asks about cannot have checked them all`,
    }
  }

  // (2) A DEGRADED OR FAILED RUN CANNOT SOURCE A RULING — and a MISSING line is UNKNOWN, not clean.
  const deg = raw.match(/degraded \(regex fallback\): (\d+)/)
  const fail = raw.match(/parse failures: (\d+)/)
  if (!deg) return { ok: false, code: 2, message: "no \"degraded (regex fallback)\" line — UNKNOWN is not clean" }
  if (Number(deg[1]) > 0) return { ok: false, code: 2, message: `degraded (regex fallback): ${deg[1]} — a degraded run cannot source a ruling` }
  if (!fail) return { ok: false, code: 2, message: "no \"parse failures\" line — UNKNOWN is not clean" }
  if (Number(fail[1]) > 0) return { ok: false, code: 2, message: `${fail[1]} parse failure(s) — a failed run cannot source a ruling` }

  // (6) THE POPULATION FINGERPRINT MUST MATCH THE DECLARATION THIS BLOCK IS WRITTEN INTO.
  // This is the trap: a chunked `--offset` run measures its SLICE and prints `parsed=4000/4000`
  // with the whole admitted count beside it, and a count from that slice is NOT valid for an
  // 11,807-file declaration. Comparing the string is a cheap check that the run you are about to
  // publish from is the run your declaration already describes.
  if (declPopulation && popStr !== declPopulation) {
    return {
      ok: false, code: 6,
      message: `the LOG's population does not match the DECLARATION's\n      log  : ${popStr}\n      decl : ${declPopulation}\n    a count measured on one population is not evidence for a declaration of another`,
    }
  }

  // (5) COUNTS ARE DERIVED BY THE FLEET'S OWN TOOL, never this script's opinion.
  let block
  try {
    // `stdio` captures kind-block's stderr INSTEAD of letting it through: in the self-test a
    // PLANTED defect makes kind-block refuse, and its message on the console would read like this
    // script's own failure rather than like the control doing its job. The message is still
    // carried into the refusal below, so nothing is hidden.
    block = JSON.parse(execFileSync("node", ["script/m14/kind-block.mjs", logPath, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }))
  } catch (e) {
    return { ok: false, code: 5, message: `kind-block.mjs refused this log: ${String(e.stderr ?? e).trim()}` }
  }

  // (3)(4)(7) every zero needs a CALLER DECISION with a reason.
  const zeroVerdict = new Map()
  const zeroReason = new Map()
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--zero") {
      const [k, v] = String(args[i + 1] ?? "").split("=")
      zeroVerdict.set(k, v)
    }
    if (args[i] === "--zero-reason") {
      const spec = String(args[i + 1] ?? "")
      const eq = spec.indexOf("=")
      if (eq > 0) zeroReason.set(spec.slice(0, eq), spec.slice(eq + 1))
    }
  }
  for (const k of KINDS) {
    if (!block[k]) return { ok: false, code: 7, message: `kind-block.mjs emitted no row for "${k}"` }
    if (block[k].count > 0) continue
    if (block[k].decision === "UNRESOLVED") {
      const v = zeroVerdict.get(k)
      // (3) A ZERO WITH NO DECISION IS THE DEFECT THIS REFUSES.
      if (!v) return { ok: false, code: 3, message: `"${k}" measured 0 and no --zero ${k}=<produced|notExpressible> was given — count 0 ALONE is read by the gate as an ABSENT count (R98)` }
      if (v !== "produced" && v !== "notExpressible") {
        return { ok: false, code: 3, message: `--zero ${k}=${v} is not a verdict — clause 6 accepts "produced" or "notExpressible"` }
      }
      // (4) A REASON IS NOT OPTIONAL.
      const r = zeroReason.get(k)
      if (!r || !r.trim()) return { ok: false, code: 4, message: `"${k}" needs --zero-reason ${k}="..." — a verdict with no reason is prose` }
    }
  }

  const out = {}
  for (const k of KINDS) {
    const n = block[k].count
    if (n > 0) {
      out[k] = {
        count: n,
        degraded: 0,
        population: popStr,
        source: logPath,
        falsifier: { run: FALSIFIER_RUN, wouldFail: `TABLE 1's "${k}" row reports a different edge count for this population` },
      }
    } else {
      const verdict = zeroVerdict.get(k)
      out[k] = {
        count: 0,
        degraded: 0,
        population: popStr,
        source: logPath,
        expressibility: {
          verdict,
          reason: zeroReason.get(k),
          falsifier: {
            run: FALSIFIER_RUN,
            // THE FALSIFIER FOR A ZERO MUST BE ABLE TO FAIL IN THE DIRECTION THAT MATTERS: if the
            // analyzer CAN emit the kind, a corpus exercising it would show edges here.
            wouldFail: verdict === "produced"
              ? `TABLE 1's "${k}" row shows a NON-ZERO edge count for this population — the corpus DOES exercise the construct, so "measured zero" is false for it`
              : `the grammar or the analyzer carries a construct that composes ${k} — the inexpressibility claim is then false, not merely unproven`,
          },
        },
      }
    }
  }
  return { ok: true, code: 0, block: out, popStr }
}

// ── THE SELF-TEST: every refusal must FIRE on a planted defect, and the clean case must PASS ──
/**
 * A guard that cannot fail is not a guard, and a guard that refuses too much is the same failure
 * inverted. So this arm plants each defect in a COPY of a real log and requires the matching
 * refusal — and then requires the undamaged copy to be ACCEPTED, so the refusals are not simply
 * "everything fails".
 *
 * The fixture log is SYNTHETIC BY CONSTRUCTION and says so: it is shaped exactly like a gate log
 * (population line, degraded line, TABLE 1 header, 14 kind rows) because the subject here is the
 * VALIDATOR, not the language. The real numbers come from the real arm; this arm tests the gate
 * that will carry them.
 */
function selfTest() {
  const dir = mkdtempSync(path.join(tmpdir(), "fs-bykind-selftest-"))
  const CL = "parsed=11807/11807 admitted=11807 exts=fs,fsi,fsx index=no"
  const rows = [
    ["calls", 739740], ["uses", 66045], ["contains", 205357], ["imports", 39097],
    ["references", 140409], ["exports", 92336], ["extends", 3407], ["implements", 2943],
    ["overrides", 3224], ["instantiates", 5183], ["decorates", 0], ["renders", 0],
    ["mixes_in", 0], ["part_of", 232],
  ]
  const mk = (name, opts = {}) => {
    const lines = []
    // THE HUMAN LINE, exactly as the gate prints it — and it is NOT what gets written or compared.
    lines.push(`population: 11807 parsed of 11807 sampled (corpus has 11807 .fs files across 26 repos; stride sample)`)
    if (!opts.noFingerprint) {
      // THE FINGERPRINT, exactly as R115 prints it (and as clause 3 / R114 compare it).
      lines.push(`  [R115] run fingerprint: ${JSON.stringify(opts.pop ?? CL)}`)
    }
    if (!opts.noMeasured) lines.push(`  [R114] measured kinds populated: ${opts.measured ?? 14}`)
    lines.push(`parse failures: ${opts.failed ?? 0}   degraded (regex fallback): ${opts.deg ?? 0}`)
    lines.push("TABLE 1 — PER PROJECT, the scope production resolves in (this is the verdict's):")
    lines.push("type          edges    resolved  collRes  amb(decl)")
    for (const [k, n] of rows) {
      const shown = (opts.mutate && opts.mutate[k] !== undefined) ? opts.mutate[k] : n
      lines.push(`${k.padEnd(13)} ${String(shown).padEnd(10)} 0         0        0`)
    }
    const p = path.join(dir, name)
    writeFileSync(p, lines.join("\n") + "\n")
    return p
  }
  const ZERO_ARGS = ["--zero", "decorates=produced", "--zero-reason", "decorates=attributes exist and the analyzer has no Decorates emission site",
                     "--zero", "renders=produced", "--zero-reason", "renders=no render construct",
                     "--zero", "mixes_in=produced", "--zero-reason", "mixes_in=extensions exist"]
  const cases = []
  const expect = (label, fn, wantCode) => {
    let code = 0, msg = ""
    try { const r = fn(); code = r.ok ? 0 : r.code; msg = r.message }
    catch (e) { code = -1; msg = String(e).slice(0, 120) }
    cases.push({ label, wantCode, gotCode: code, pass: code === wantCode, msg })
  }

  // THE CLEAN CASE MUST PASS — otherwise every refusal below is vacuous.
  //
  // AND "PASS" IS NOT ENOUGH: a clean case that returned ok with an EMPTY or 13-kind block would
  // satisfy `code === 0` and prove nothing. So the block it produced is INSPECTED — all 14 kinds
  // present, the nonzero counts carried through unchanged, and the three declared zeros carrying
  // the verdict and reason that were asked for.
  {
    let r
    try { r = deriveBlock(mk("clean.txt"), ZERO_ARGS, CL) } catch (e) { r = { ok: false, code: -1, message: String(e) } }
    const b = r.block ?? {}
    const shapeOk =
      r.ok &&
      Object.keys(b).length === KINDS.length &&
      b.calls?.count === 739740 &&
      b.part_of?.count === 232 &&
      b.decorates?.count === 0 && b.decorates?.expressibility?.verdict === "produced" &&
      typeof b.decorates?.expressibility?.reason === "string" && b.decorates.expressibility.reason.length > 0 &&
      b.renders?.count === 0 && b.mixes_in?.count === 0 &&
      // A NONZERO kind carries the falsifier at the top level; a ZERO kind carries it INSIDE
      // `expressibility` (that is the shape the gate reads). Asserting one shape for both would
      // have been a control that fails on a correct block — the same failure inverted.
      KINDS.every((k) => b[k] && typeof b[k].population === "string" &&
        (b[k].count > 0
          ? Boolean(b[k].falsifier?.run && b[k].falsifier?.wouldFail)
          : Boolean(b[k].expressibility?.falsifier?.run && b[k].expressibility?.falsifier?.wouldFail)))
    cases.push({ label: "clean log AND the block it produced is complete and correct -> ACCEPTED", wantCode: 0, gotCode: r.ok ? 0 : (r.code ?? -1), pass: shapeOk, msg: shapeOk ? "" : `block shape wrong: ${Object.keys(b).length} kinds, calls=${b.calls?.count}` })
  }
  // (1) no population line
  {
    const p = path.join(dir, "nopop.txt")
    writeFileSync(p, "TABLE 1 — x\ntype edges\n" + rows.map(([k, n]) => `${k} ${n}`).join("\n") + "\n")
    expect("(1) log with no population line -> REFUSED", () => deriveBlock(p, ZERO_ARGS, CL), 1)
  }
  // (2) degraded
  expect("(2) degraded=16 -> REFUSED", () => deriveBlock(mk("deg.txt", { deg: 16 }), ZERO_ARGS, CL), 2)
  // (2b) degraded line MISSING entirely — UNKNOWN is not clean
  {
    const p = path.join(dir, "nodeg.txt")
    // Carries the FINGERPRINT and omits ONLY the degraded line, so this case isolates the defect it
    // names. Without the fingerprint it would pass for the wrong reason — refused by (1) instead.
    writeFileSync(p, `population: 11807 parsed of 11807 sampled\n  [R115] run fingerprint: ${JSON.stringify(CL)}\n  [R114] measured kinds populated: 14\nTABLE 1 — x\ntype edges\n` + rows.map(([k, n]) => `${k} ${n}`).join("\n") + "\n")
    expect("(2) degraded line ABSENT -> REFUSED (UNKNOWN is not clean)", () => deriveBlock(p, ZERO_ARGS, CL), 2)
  }
  // (2c) parse failures
  expect("(2) parse failures=3 -> REFUSED", () => deriveBlock(mk("fail.txt", { failed: 3 }), ZERO_ARGS, CL), 2)
  // (1b) THE FINGERPRINT LINE ABSENT — the human population line is NOT a substitute, because
  // writing it would make the declaration's population unknown to the checker and skip R114.
  expect("(1) no [R115] fingerprint line (human line only) -> REFUSED",
    () => deriveBlock(mk("nofp.txt", { noFingerprint: true }), ZERO_ARGS, CL), 1)
  // (1c) a MALFORMED fingerprint must be refused rather than carried.
  expect("(1) malformed fingerprint -> REFUSED",
    () => deriveBlock(mk("badfp.txt", { pop: "11807 parsed of 11807 sampled" }), ZERO_ARGS, CL), 1)
  // (1d) THE COUNT CHECK MUST HAVE RUN: a log with no [R114] line is a run where every count
  // comparison was skipped, and its block would look exactly as priced as one that was checked.
  expect("(1) no [R114] measured-kinds line -> REFUSED (the count check never ran)",
    () => deriveBlock(mk("nomeasured.txt", { noMeasured: true }), ZERO_ARGS, CL), 1)
  // (1e) fewer kinds measured than clause 6 asks about cannot be a full check.
  expect("(1) [R114] measured kinds 9 of 14 -> REFUSED",
    () => deriveBlock(mk("partialmeasured.txt", { measured: 9 }), ZERO_ARGS, CL), 1)
  // (6) THE SLICE TRAP: a log whose population is a 4,000-file chunk.
  expect("(6) log population parsed=4000/4000 vs decl 11807 -> REFUSED",
    () => deriveBlock(mk("slice.txt", { pop: "parsed=4000/4000 admitted=11807 exts=fs,fsi,fsx index=no" }), ZERO_ARGS, CL), 6)
  // (3) a zero with no decision
  expect("(3) zero with no --zero decision -> REFUSED",
    () => deriveBlock(mk("clean2.txt"), ZERO_ARGS.filter((_, i) => i !== 0 && i !== 1), CL), 3)
  // (3b) a zero given a non-verdict word
  expect("(3) --zero renders=maybe -> REFUSED", () => {
    const a = [...ZERO_ARGS]
    a[a.indexOf("renders=produced")] = "renders=maybe"
    return deriveBlock(mk("clean3.txt"), a, CL)
  }, 3)
  // (4) a zero decision with no reason
  expect("(4) zero decision with no reason -> REFUSED", () => {
    const a = ZERO_ARGS.filter((_, i) => i !== 3 && i !== 5)
    return deriveBlock(mk("clean4.txt"), a, CL)
  }, 4)
  // (5) kind-block refuses a log with a kind row missing
  expect("(5) TABLE 1 missing 'renders' -> kind-block REFUSED", () => {
    const p = path.join(dir, "missing.txt")
    const lines = [`population: 11807 parsed of 11807 sampled`, `  [R115] run fingerprint: ${JSON.stringify(CL)}`, `  [R114] measured kinds populated: 14`, "parse failures: 0   degraded (regex fallback): 0", "TABLE 1 — x", "type edges"]
    for (const [k, n] of rows) if (k !== "renders") lines.push(`${k} ${n}`)
    writeFileSync(p, lines.join("\n") + "\n")
    return deriveBlock(p, ZERO_ARGS, CL)
  }, 5)

  rmSync(dir, { recursive: true, force: true })

  let bad = 0
  for (const c of cases) {
    console.log(`  ${c.pass ? "PASS" : "FAIL"}  ${String(c.gotCode).padStart(2)}${c.pass ? "" : ` (wanted ${c.wantCode}, got ${c.gotCode})`}  ${c.label}`)
    if (!c.pass) { bad++; if (c.msg) console.log(`        ${c.msg.split("\n")[0]}`) }
  }
  console.log("")
  console.log(bad === 0
    ? `self-test: ${cases.length}/${cases.length} refusals fired and the clean case was ACCEPTED`
    : `self-test: ${bad} of ${cases.length} FAILED`)
  return bad === 0
}

// ── main ─────────────────────────────────────────────────────────────────────────────────────
const args = process.argv.slice(2)
if (args.includes("--self-test")) {
  // THE CONTROL RUNS STANDALONE — no log, no declaration touched.
  process.exit(selfTest() ? 0 : 1)
}
const logPath = args.find((a) => !a.startsWith("--") && !a.includes("="))
const DRY = args.includes("--dry-run")
if (!logPath) {
  console.error("usage: fsharp-bykind.mjs <gate-log> [--dry-run] [--zero k=verdict --zero-reason k=text]...")
  console.error("       fsharp-bykind.mjs --self-test")
  process.exit(2)
}

const decl = JSON.parse(readFileSync(DECL, "utf8"))
const declPopulation = decl?.meta?.population
const r = deriveBlock(logPath, args, declPopulation)
if (!r.ok) {
  console.error(`REFUSED (${r.code}): ${r.message}`)
  process.exit(r.code)
}
if (DRY) {
  console.log(`[dry-run] would write ${KINDS.length} kinds into ${DECL}`)
  for (const k of KINDS) console.log(`  ${k.padEnd(13)} ${String(r.block[k].count).padStart(9)}${r.block[k].count === 0 ? "  (zero: " + r.block[k].expressibility.verdict + ")" : ""}`)
  process.exit(0)
}
decl.causeRulings = decl.causeRulings ?? {}
decl.causeRulings.__byKind = r.block
writeFileSync(DECL, JSON.stringify(decl, null, 2) + "\n")
console.log(`wrote ${KINDS.length} kinds into ${DECL}`)
console.log(`population: ${r.popStr}`)
for (const k of KINDS) console.log(`  ${k.padEnd(13)} ${String(r.block[k].count).padStart(9)}${r.block[k].count === 0 ? "  (zero: " + r.block[k].expressibility.verdict + ")" : ""}`)
