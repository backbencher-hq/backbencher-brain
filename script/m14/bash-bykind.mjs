#!/usr/bin/env node
/**
 * bash-bykind.mjs — WRITE the bash lane's clause-6 `__byKind` block from a MEASURED gate log.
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
 *                                                    declaration of population B.
 *   (7) a kind-block verdict of UNRESOLVED on a kind the caller gave no decision for
 *   (8) a `notExpressible` verdict that the language's OWN grammar REFUTES
 *                                                 -> the refuter runs first (script/m14/bash-vocab-probe.ts)
 *                                                    and a refused claim is not carried into the file.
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
 *   node script/m14/bash-bykind.mjs <gate-log> [--dry-run]
 *     --zero <kind>=<produced|notExpressible>   (repeatable)
 *     --zero-reason <kind>=<text>               (repeatable)
 *     --self-test                                prove every refusal fires (planted defects)
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import * as path from "node:path"

const DECL = "validation/m14/instruments/bash/incoming-declaration.json"
const VOCAB = "validation/m14/measurements/bash-kind-2026-12-04/vocab-probe.json"
const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains",
               "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"]
const EXTS = "sh,bash,zsh"
const FALSIFIER_RUN = `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories npx tsx script/m14/incoming-gate.ts bash ${EXTS} 0`

/** The refuter's verdict per kind, read from the probe's own committed output. */
function refutableKinds() {
  try {
    const j = JSON.parse(readFileSync(VOCAB, "utf8"))
    const m = new Map()
    for (const row of j.kinds ?? []) m.set(String(row.kind), row.refutable === true)
    return m
  } catch {
    return null
  }
}

// ── the refusal core, factored out so the self-test drives THE REAL CODE and not a copy ────────
/**
 * Derive and validate the block for one log. Returns `{ ok, code, message, block, popStr }`.
 * Every refusal returns its own exit code so a caller (and the self-test) can tell them apart.
 */
function deriveBlock(logPath, args, declPopulation, refutable = null) {
  const raw = readFileSync(logPath, "utf8").replace(/\0/g, "")
  const lines = raw.split("\n")

  // (1) THE MEASURING CONDITION MUST TRAVEL WITH THE NUMBER.
  const popLines = lines.filter((l) => l.trim().startsWith("population:"))
  if (popLines.length === 0) {
    return { ok: false, code: 1, message: `${logPath} carries no "population:" line — a count with no population is not a measurement` }
  }
  const popStr = popLines[0].trim().replace(/^population:\s*/, "")

  // (2) A DEGRADED OR FAILED RUN CANNOT SOURCE A RULING — and a MISSING line is UNKNOWN, not clean.
  const deg = raw.match(/degraded \(regex fallback\): (\d+)/)
  const fail = raw.match(/parse failures: (\d+)/)
  if (!deg) return { ok: false, code: 2, message: "no \"degraded (regex fallback)\" line — UNKNOWN is not clean" }
  if (Number(deg[1]) > 0) return { ok: false, code: 2, message: `degraded (regex fallback): ${deg[1]} — a degraded run cannot source a ruling` }
  if (!fail) return { ok: false, code: 2, message: "no \"parse failures\" line — UNKNOWN is not clean" }
  if (Number(fail[1]) > 0) return { ok: false, code: 2, message: `${fail[1]} parse failure(s) — a failed run cannot source a ruling` }

  // ★ A 0-BYTE LOG UNDER EXIT 0 IS UNMEASURED, NEVER A ZERO. The brief for this lane says it in
  // those words because it happened twice tonight: a run that writes nothing and exits cleanly
  // reads as "0 degraded, 0 failed" to every check downstream. A table with no EDGE rows is the
  // same defect one step later, and kind-block.mjs catches that; this catches the earlier one.
  const edgeRow = lines.find((l) => /^(calls|uses|contains)\s+\d/.test(l.trim()))
  if (!edgeRow) return { ok: false, code: 2, message: `${logPath} has no per-kind edge rows at all — an EMPTY log under exit 0 is UNMEASURED, never a zero` }

  // (6) THE POPULATION FINGERPRINT MUST MATCH THE DECLARATION THIS BLOCK IS WRITTEN INTO.
  // The gate PRINTS a human line ("N parsed of M sampled (corpus has ...)") but clause 3 and R114
  // COMPARE a fingerprint of the form `parsed=N/M admitted=N exts=... index=no`. If the log carries
  // that exact fingerprint (the R115 line), it is used; otherwise the human line is NORMALISED into
  // the fingerprint form and the normalisation is required to be lossless — `parsed == admitted`
  // and a known extension set — or the log is REFUSED rather than reconstructed by guesswork.
  let fp = popStr
  const fpMatch = raw.match(/^\s*\[R115\] run fingerprint: ("(?:[^"\\]|\\.)*")\s*$/m)
  if (fpMatch) {
    try { fp = JSON.parse(fpMatch[1]) } catch { return { ok: false, code: 1, message: `unparseable [R115] fingerprint line: ${fpMatch[1]}` } }
  } else {
    const m = popStr.match(/^(\d+) parsed of (\d+) sampled/)
    if (!m) {
      return {
        ok: false, code: 1,
        message: `population line ${JSON.stringify(popStr)} is in neither the R115 fingerprint form nor the gate's "N parsed of M sampled" form — refusing to reconstruct a fingerprint by guessing`,
      }
    }
    const parsed = Number(m[1])
    const sampled = Number(m[2])
    if (parsed !== sampled) {
      return {
        ok: false, code: 6,
        message: `the log parsed ${parsed} of ${sampled} — a run that did not parse its whole sample is a SAMPLE, and a count from a sample is not evidence for a whole-population declaration`,
      }
    }
    fp = null   // resolved below from the log's own admitted count, which must equal the declaration
  }

  // (5) COUNTS ARE DERIVED BY THE FLEET'S OWN TOOL, never this script's opinion.
  let block
  try {
    block = JSON.parse(execFileSync("node", ["script/m14/kind-block.mjs", logPath, "--json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }))
  } catch (e) {
    return { ok: false, code: 5, message: `kind-block.mjs refused this log: ${String(e.stderr ?? e).trim()}` }
  }

  // THE FINGERPRINT IS TAKEN FROM THE MEASUREMENT ITSELF, so a log can never describe a population
  // other than the one it counted: `admitted` is printed by the gate, `parsed` is the file count it
  // actually walked, and the extension set is the one kind-block's caller declared.
  if (fp === null) {
    const admitted = raw.match(/corpus has (\d+) \./)
    if (!admitted) return { ok: false, code: 1, message: `cannot read the log's admitted count from its population line` }
    const parsed = Number(popStr.match(/^(\d+) parsed/)[1])
    fp = `parsed=${parsed}/${parsed} admitted=${Number(admitted[1])} exts=${EXTS} index=no`
  }
  // (6) THE LOG'S POPULATION MUST MATCH THE DECLARATION'S — but a mismatch has TWO honest causes and
  // this script refuses to guess which one it is looking at:
  //
  //   (a) THE LOG IS A SAMPLE. A stride run reports `parsed=N/M` with M > N, or a chunk reports its
  //       own slice bounds. A count from that is not evidence for a whole-population declaration.
  //       Caught above by `parsed !== sampled` and by the admitted count, and NOTHING can override it.
  //   (b) THE DECLARATION IS STALE. The corpus genuinely shrank (files deleted upstream), so today's
  //       whole-population run legitimately admits fewer files than the declaration says. This is
  //       real: an independent `git ls-files` walk of this corpus found 3,761 tracked .sh/.bash/.zsh,
  //       394 absent from the working tree (symlinks to files that are not there), 0 over the 1 MiB
  //       cap — 3,367 admitted, which is what the HEAD run prints and what a 2026-10-31 declaration
  //       calling itself 3,479 no longer describes.
  //
  // ⇒ REFUSING BOTH WOULD BE A GUARD THAT REFUSES TOO MUCH (the failure inverted). ACCEPTING BOTH
  //   SILENTLY WOULD LET A SLICE SOURCE A WHOLE-POPULATION COUNT. So (b) is accepted ONLY on an
  //   explicit `--re-pin-population` from the caller, and the old population is KEPT beside the new
  //   one as `_superseded_population` rather than overwritten — 3,479 was true of the corpus it
  //   measured, and a programme that deletes its own history cannot audit it.
  if (declPopulation && fp !== declPopulation && !args.includes("--re-pin-population")) {
    return {
      ok: false, code: 6,
      message: `the LOG's population does not match the DECLARATION's\n      log  : ${fp}\n      decl : ${declPopulation}\n    a count measured on one population is not evidence for a declaration of another.\n    If the corpus genuinely changed, pass --re-pin-population: this script will then write the new\n    population and KEEP the old one as _superseded_population rather than overwriting it.`,
    }
  }

  // (3)(4)(7)(8) every zero needs a CALLER DECISION with a reason, and must survive the refuter.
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
    const v = zeroVerdict.get(k)
    // (3) A ZERO WITH NO DECISION IS THE DEFECT THIS REFUSES.
    if (!v) return { ok: false, code: 3, message: `"${k}" measured 0 and no --zero ${k}=<produced|notExpressible> was given — count 0 ALONE is read by the gate as an ABSENT count (R98)` }
    if (v !== "produced" && v !== "notExpressible") {
      return { ok: false, code: 3, message: `--zero ${k}=${v} is not a verdict — clause 6 accepts "produced" or "notExpressible"` }
    }
    // (4) A REASON IS NOT OPTIONAL.
    const r = zeroReason.get(k)
    if (!r || !r.trim()) return { ok: false, code: 4, message: `"${k}" needs --zero-reason ${k}="..." — a verdict with no reason is prose` }
    // (8) A `notExpressible` CLAIM THE GRAMMAR REFUTES IS NOT CARRIED INTO THE FILE.
    // The gate would refuse it (R109); refusing it HERE means the declaration never holds a claim
    // that is already known to be refuted, and the message names the candidate nodes.
    if (v === "notExpressible" && refutable && refutable.get(k) === true) {
      return {
        ok: false, code: 8,
        message: `"${k}" is declared notExpressible, but this language's OWN GRAMMAR carries a candidate node for it — REFUTED,\n    so the kind is EXPRESSIBLE and the honest verdict is "produced" (or the analyzer's emission site is missing, which is a finding rather than a ruling)`,
      }
    }
  }

  const out = {}
  for (const k of KINDS) {
    const n = block[k].count
    if (n > 0) {
      out[k] = {
        count: n,
        degraded: 0,
        population: fp,
        source: logPath,
        falsifier: { run: FALSIFIER_RUN, wouldFail: `TABLE 1's "${k}" row reports a different edge count for this population` },
      }
    } else {
      const verdict = zeroVerdict.get(k)
      out[k] = {
        count: 0,
        degraded: 0,
        population: fp,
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
  return { ok: true, code: 0, block: out, popStr: fp }
}

// ── THE SELF-TEST: every refusal must FIRE on a planted defect, and the clean case must PASS ──
function selfTest() {
  const dir = mkdtempSync(path.join(tmpdir(), "bash-bykind-selftest-"))
  const CL = "parsed=3479/3479 admitted=3479 exts=sh,bash,zsh index=no"
  // A SYNTHETIC TABLE whose shape is that of a bash gate log. The numbers are bash-shaped (contains
  // is the biggest kind, imports is zero) because the subject here is the VALIDATOR, not the
  // language; the real numbers come from the real arm and from nowhere else.
  const rows = [
    ["calls", 47309], ["uses", 70336], ["contains", 33769], ["imports", 0],
    ["references", 614], ["exports", 1719], ["extends", 0], ["implements", 0],
    ["overrides", 87], ["instantiates", 0], ["decorates", 0], ["renders", 0],
    ["mixes_in", 0], ["part_of", 517],
  ]
  const mk = (name, opts = {}) => {
    const lines = []
    lines.push(`population: ${opts.pop ?? "3479 parsed of 3479 sampled (corpus has 3479 .sh,bash,zsh files across 118 repos; stride sample)"}`)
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
  // The refuter's map, as the probe reported it: these five ARE refutable, the rest are not.
  const REFUTABLE = new Map(KINDS.map((k) => [k, ["uses", "references", "contains", "exports", "part_of"].includes(k)]))
  const ZERO_ARGS = [
    "--zero", "imports=notExpressible", "--zero-reason", "imports=source is part_of per BD16",
    "--zero", "extends=notExpressible", "--zero-reason", "extends=bash has no inheritance",
    "--zero", "implements=notExpressible", "--zero-reason", "implements=no interfaces",
    "--zero", "instantiates=notExpressible", "--zero-reason", "instantiates=no construction",
    "--zero", "decorates=notExpressible", "--zero-reason", "decorates=no decorator syntax",
    "--zero", "renders=notExpressible", "--zero-reason", "renders=no rendering construct",
    "--zero", "mixes_in=notExpressible", "--zero-reason", "mixes_in=source splices text",
  ]
  const cases = []
  const expect = (label, fn, wantCode) => {
    let code = 0, msg = ""
    try { const r = fn(); code = r.ok ? 0 : r.code; msg = r.message }
    catch (e) { code = -1; msg = String(e).slice(0, 120) }
    cases.push({ label, wantCode, gotCode: code, pass: code === wantCode, msg })
  }

  // THE CLEAN CASE MUST PASS — otherwise every refusal below is vacuous.
  {
    let r
    try { r = deriveBlock(mk("clean.txt"), ZERO_ARGS, CL, REFUTABLE) } catch (e) { r = { ok: false, code: -1, message: String(e) } }
    const b = r.block ?? {}
    const shapeOk =
      r.ok &&
      Object.keys(b).length === KINDS.length &&
      b.calls?.count === 47309 &&
      b.part_of?.count === 517 &&
      b.imports?.count === 0 && b.imports?.expressibility?.verdict === "notExpressible" &&
      typeof b.imports?.expressibility?.reason === "string" && b.imports.expressibility.reason.length > 0 &&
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
    expect("(1) log with no population line -> REFUSED", () => deriveBlock(p, ZERO_ARGS, CL, REFUTABLE), 1)
  }
  // (1b) A 0-BYTE LOG UNDER EXIT 0 IS UNMEASURED.
  {
    const p = path.join(dir, "empty.txt")
    writeFileSync(p, "")
    expect("(1) 0-BYTE log under exit 0 -> REFUSED (UNMEASURED, never a zero)", () => deriveBlock(p, ZERO_ARGS, CL, REFUTABLE), 1)
  }
  // (2) degraded
  expect("(2) degraded=16 -> REFUSED", () => deriveBlock(mk("deg.txt", { deg: 16 }), ZERO_ARGS, CL, REFUTABLE), 2)
  // (2b) degraded line MISSING entirely — UNKNOWN is not clean
  {
    const p = path.join(dir, "nodeg.txt")
    writeFileSync(p, `population: 3479 parsed of 3479 sampled (corpus has 3479 .sh,bash,zsh files across 118 repos)\nTABLE 1 — x\ntype edges\n` + rows.map(([k, n]) => `${k} ${n}`).join("\n") + "\n")
    expect("(2) degraded line ABSENT -> REFUSED (UNKNOWN is not clean)", () => deriveBlock(p, ZERO_ARGS, CL, REFUTABLE), 2)
  }
  // (2c) parse failures
  expect("(2) parse failures=3 -> REFUSED", () => deriveBlock(mk("fail.txt", { failed: 3 }), ZERO_ARGS, CL, REFUTABLE), 2)
  // (2d) a population line present but NO edge rows — the empty table
  {
    const p = path.join(dir, "notable.txt")
    writeFileSync(p, `population: 3479 parsed of 3479 sampled (corpus has 3479 .sh,bash,zsh files)\nparse failures: 0   degraded (regex fallback): 0\nTABLE 1 — x\n`)
    expect("(2) population + degraded but NO edge rows -> REFUSED", () => deriveBlock(p, ZERO_ARGS, CL, REFUTABLE), 2)
  }
  // (6) THE SLICE TRAP: a log whose population is a 3,367-file stride sample.
  expect("(6) log population 3367 vs decl 3479 -> REFUSED",
    () => deriveBlock(mk("slice.txt", { pop: "3367 parsed of 3367 sampled (corpus has 3367 .sh,bash,zsh files across 118 repos; stride sample)" }), ZERO_ARGS, CL, REFUTABLE), 6)
  // (6b) THE SAME LOG IS ACCEPTED WHEN THE CALLER SAYS THE CORPUS CHANGED.
  //      This is the over-refusal guard: (6) above must not become a wall that refuses a genuine
  //      re-measure, and the ONLY way through is an explicit flag from a human, never a default.
  {
    const p = mk("repin.txt", { pop: "3367 parsed of 3367 sampled (corpus has 3367 .sh,bash,zsh files across 118 repos)" })
    const withFlag = deriveBlock(p, [...ZERO_ARGS, "--re-pin-population"], CL, REFUTABLE)
    // AND THE FLAG MUST NOT SOFTEN THE SAMPLE REFUSALS: a `parsed=2000/3367` run is still refused,
    // because there the LOG counted less than the population it names — which the flag cannot fix.
    const sampled = mk("sampled.txt", { pop: "2000 parsed of 3367 sampled (corpus has 3367 .sh,bash,zsh files across 118 repos)" })
    const stillRefused = deriveBlock(sampled, [...ZERO_ARGS, "--re-pin-population"], CL, REFUTABLE)
    const ok = withFlag.ok && withFlag.popStr === "parsed=3367/3367 admitted=3367 exts=sh,bash,zsh index=no" && !stillRefused.ok && stillRefused.code === 6
    cases.push({
      label: "(6) a genuine re-measure passes ONLY with --re-pin-population, and a part-parsed run is STILL refused",
      wantCode: 0, gotCode: ok ? 0 : (withFlag.ok ? -1 : withFlag.code), pass: ok,
      msg: ok ? "" : `withFlag.ok=${withFlag.ok} fp=${withFlag.popStr} partialRefused=${!stillRefused.ok}(${stillRefused.code})`,
    })
  }
  // (3) a zero with no decision
  expect("(3) zero with no --zero decision -> REFUSED",
    () => deriveBlock(mk("clean2.txt"), ZERO_ARGS.slice(4), CL, REFUTABLE), 3)
  // (3b) a zero given a non-verdict word
  expect("(3) --zero renders=maybe -> REFUSED", () => {
    const a = [...ZERO_ARGS]
    a[a.indexOf("renders=notExpressible")] = "renders=maybe"
    return deriveBlock(mk("clean3.txt"), a, CL, REFUTABLE)
  }, 3)
  // (4) a zero decision with no reason.
  // ★ THIS CONTROL WAS WRONG ON ITS FIRST RUN AND THE FIX IS THE POINT: it spliced out the VERDICT
  // and the `--zero-reason` FLAG together, which left `--zero` consuming the reason text as a
  // verdict — so it fired code 3 (not a verdict) and the test failed. The defect it was supposed to
  // plant is "a decision with no reason", so only the reason ARGUMENT is removed here and the
  // decision is left standing. A control that fires the wrong refusal is not evidence for the right
  // one, and the self-test is what caught it.
  expect("(4) zero decision with no reason -> REFUSED", () => {
    const a = [...ZERO_ARGS]
    const i = a.indexOf("--zero-reason")
    a.splice(i, 2)   // drop the flag and its reason, keeping `imports=notExpressible`
    return deriveBlock(mk("clean4.txt"), a, CL, REFUTABLE)
  }, 4)
  // (5) kind-block refuses a log with a kind row missing
  expect("(5) TABLE 1 missing 'renders' -> kind-block REFUSED", () => {
    const p = path.join(dir, "missing.txt")
    const lines = [`population: 3479 parsed of 3479 sampled (corpus has 3479 .sh,bash,zsh files)`, "parse failures: 0   degraded (regex fallback): 0", "TABLE 1 — x", "type edges"]
    for (const [k, n] of rows) if (k !== "renders") lines.push(`${k} ${n}`)
    writeFileSync(p, lines.join("\n") + "\n")
    return deriveBlock(p, ZERO_ARGS, CL, REFUTABLE)
  }, 5)
  // (8) A `notExpressible` CLAIM THE GRAMMAR REFUTES — planted on `contains`, which the vocabulary
  //     refutes (10 `_body` node types). If this arm does not fire, the refuter is not wired in.
  expect("(8) notExpressible on a grammar-refutable kind ('contains') -> REFUSED", () => {
    const a = [...ZERO_ARGS, "--zero", "contains=notExpressible", "--zero-reason", "contains=planted"]
    return deriveBlock(mk("clean5.txt", { mutate: { contains: 0 } }), a, CL, REFUTABLE)
  }, 8)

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
  console.error("usage: bash-bykind.mjs <gate-log> [--dry-run] [--zero k=verdict --zero-reason k=text]...")
  console.error("       bash-bykind.mjs --self-test")
  process.exit(2)
}
if (!existsSync(logPath)) { console.error(`REFUSED: ${logPath} does not exist`); process.exit(2) }

const decl = JSON.parse(readFileSync(DECL, "utf8"))
const declPopulation = decl?.meta?.population
const refutable = refutableKinds()
if (!refutable) {
  console.error(`REFUSED: ${VOCAB} is unreadable — the grammar refuter did not run, and UNCHECKED is not passed`)
  process.exit(2)
}
const r = deriveBlock(logPath, args, declPopulation, refutable)
if (!r.ok) {
  console.error(`REFUSED (${r.code}): ${r.message}`)
  process.exit(r.code)
}
if (DRY) {
  console.log(`[dry-run] would write ${KINDS.length} kinds into ${DECL}`)
  for (const k of KINDS) console.log(`  ${k.padEnd(13)} ${String(r.block[k].count).padStart(9)}${r.block[k].count === 0 ? "  (zero: " + r.block[k].expressibility.verdict + ")" : ""}`)
  process.exit(0)
}
// THE SIX PRE-EXISTING CAUSE RULINGS MUST SURVIVE. They are clause 3's and are not this script's
// to overwrite; only `__byKind` is written, and the file is checked for its own before/after.
const beforeCauses = Object.keys(decl.causeRulings ?? {}).filter((k) => k !== "__byKind")
decl.causeRulings = decl.causeRulings ?? {}
decl.causeRulings.__byKind = r.block
const afterCauses = Object.keys(decl.causeRulings).filter((k) => k !== "__byKind")
if (beforeCauses.join("\u0000") !== afterCauses.join("\u0000")) {
  console.error(`REFUSED: the write would have changed clause 3's cause rulings (${beforeCauses.length} -> ${afterCauses.length})`)
  process.exit(9)
}
// ★ THE RE-PIN, AND IT IS A ONE-WAY MARKER ON PURPOSE. When `--re-pin-population` let a log whose
// population differs from the declaration's through, the OLD population is written into
// `meta._superseded_population` before `meta.population` moves — so a reader can always tell a
// declaration that was re-measured from one that was quietly rewritten. Nothing is deleted: 3,479
// was true of the corpus that measured it, and this programme keeps its history beside its verdicts.
// A `_superseded_population` that ALREADY exists is not overwritten by a second re-pin either — the
// first history entry is the one that says what the declaration looked like before anyone touched it.
if (declPopulation && r.popStr !== declPopulation) {
  if (!decl.meta._superseded_population) {
    decl.meta._superseded_population = declPopulation
    decl.meta._superseded_population_note =
      "HISTORY, NOT A RIVAL COUNT: this declaration's population before the 2026-12-04 re-measure. " +
      "It was true of the corpus that measured it; the corpus changed upstream (files deleted from the " +
      "working tree), and a count is only valid for the population it was measured over."
  }
  decl.meta.population = r.popStr
  console.log(`RE-PINNED meta.population: ${declPopulation} -> ${r.popStr}`)
  console.log(`  the old population is KEPT at meta._superseded_population, not overwritten`)
}
writeFileSync(DECL, JSON.stringify(decl, null, 2) + "\n")
console.log(`wrote ${KINDS.length} kinds into ${DECL} (clause 3's ${beforeCauses.length} cause rulings untouched)`)
console.log(`population: ${r.popStr}`)
for (const k of KINDS) console.log(`  ${k.padEnd(13)} ${String(r.block[k].count).padStart(9)}${r.block[k].count === 0 ? "  (zero: " + r.block[k].expressibility.verdict + ")" : ""}`)