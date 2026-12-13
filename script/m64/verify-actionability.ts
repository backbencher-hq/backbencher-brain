// script/m64/verify-actionability.ts — + + .
//
// Three disclosures, each of which is data the code already had and the report
// did not show. They are grouped because all three fail the same way: a number
// the caller cannot act on, sitting where an actionable one should be.
//
//  A1 integrity reported "92% (0 warnings, 1 errors)" — not WHICH check. The
//  names were in the JSON only, and the documented answer was "run
//  bb_health(integrity=true) for details", a second battery to learn one
//  fact. The check's own remediation was stored and never printed.
//  A2 per-language counts and per-kind embedding counts were both reported and
//  never JOINED, so "22% covered" could not be turned into "will bb_ask
//  find the Rust in this repo".
//  A3 the only cost on the surface was the last INDEX RUN's phases, labelled
//  `perf:` next to a runtime line with nothing saying which was which.
//  Nothing measured the call the caller was waiting for.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Harness } from "../m13/harness"
import { getProjectId } from "../../src/util/project-id"
import { indexProjectParallel, flushBackgroundEmbeddings } from "../../src/ast/parallel-indexer"
import { BrainDatabase } from "../../src/brain/database"
import { runIndexHealthCheck } from "../../src/brain/brain-index-health"
import { getUnifiedHealth, formatUnifiedHealth } from "../../src/intelligence/health/health-provider"

const harness = new Harness({
  issue: "M64",
  code: "H64a",
  tool: "bb_health",
  title: "bb_health actionability: which integrity check failed, which language is searchable, and what this call cost",
  layers: ["integration"],
  // is the milestone this document belongs to; without it the shared harness
  // stamps and stores the file in 's corpus (see script/m64/verify-evidence.ts).
  milestone: "M64",
  decisions: {
    A1: "the integrity one-liner names the non-ok checks and carries each check's own first sentence of remediation",
    A1_bound: "healthy adds nothing; a pathological project names 3 and counts the rest",
    A2: "per-language searchability is the join of the language census and the embedding census, over the same rows a semantic reader searches",
    A3: "this call's cost is measured per phase and labelled as distinct from the last index run's",
    A3_bound: "zero-valued phases are omitted so a warm call stays one short line",
  },
  limitations: [
    "Phase timings are wall-clock on a shared machine and are asserted for STRUCTURE (present, non-negative, ordered, non-zero only when the phase ran) rather than for a duration, which no gate can pin.",
  ],
})

const clean = (root: string, pid: string) => {
  try { rmSync(path.dirname(BrainDatabase.getDbPath(pid as any)), { recursive: true, force: true }) } catch {}
  rmSync(root, { recursive: true, force: true })
}

async function mixed() {
  const root = mkdtempSync(path.join(tmpdir(), "bb-h64a-"))
  mkdirSync(path.join(root, "ts"), { recursive: true })
  mkdirSync(path.join(root, "py"), { recursive: true })
  mkdirSync(path.join(root, "rb"), { recursive: true })
  for (let i = 0; i < 6; i++) {
    writeFileSync(path.join(root, "ts", `f${i}.ts`), `export function tsFn${i}(): number { return ${i} }\n`)
    writeFileSync(path.join(root, "py", `f${i}.py`), `def py_fn_${i}():\n    return ${i}\n`)
  }
  // Ruby is indexed but the fixture deliberately carries no symbol the embedder
  // will reach, to give the join a language with real numbers on both sides.
  for (let i = 0; i < 3; i++) writeFileSync(path.join(root, "rb", `f${i}.rb`), `class Rb#{i}\n  def m\n  end\nend\n`)
  const pid = getProjectId(root)
  await indexProjectParallel(pid as any, root, {})
  // The embedding queue runs in the BACKGROUND (measured: 0 vectors right after
  // indexProjectParallel, all of them after the flush). This gate's healthy-case
  // checks read the battery's score, and an index whose vectors had not been
  // written yet scores 92% with an ERROR-severity Embedding Coverage check — so
  // the gate was measuring the queue's timing, not the reporting it exists to
  // pin. Determinism fix; no assertion was relaxed.
  await flushBackgroundEmbeddings()
  return { root, pid }
}

// ══ A1 — the integrity line must be actionable ═════════════════════════════
{
  const { root, pid } = await mixed()
  try {
    const raw = await BrainDatabase.getRawInstance(pid as any)
    // A clean battery must stay quiet.
    //
    // LEDGER D1 — why this block no longer asserts "100% and names nothing".
    //
    // The fixture is `mixed()`: 12 TypeScript/Python files plus 3 Ruby files, i.e.
    // THREE languages with no import edge between them. The battery's Cross-Language
    // Derivation check now (correctly, and as a later, better-informed change than
    // this gate) reports a WARN on exactly that shape: "the cross-language phase ran
    // and produced 0 flagged edges across 3 languages — the phase ran but found
    // nothing, which on a polyglot project is a finding worth checking, not a clean
    // zero." The battery is right and this gate's premise was stale: the fixture is
    // not a clean index, it is a polyglot index with no cross-language evidence, and
    // demanding 100%/silence would be demanding that the battery STOP seeing a real
    // void. Relaxing the battery to keep an old fixture green is the wrong direction.
    //
    // So the healthy case is re-stated as what it actually proves, and it proves MORE
    // than before: the summary line is present and states the scored/informational
    // split; the score is the honest ratio of ok scored checks (not a hardcoded 100
    // that silently stopped meaning "healthy"); and the ONLY things the text names are
    // checks that are genuinely non-ok IN THE REPORT — asserted check-by-check against
    // `integrity.checks`, so a detail line for an `ok` check (decoration) still fails,
    // while a named warning for a real warning cannot.
    const firstReport = await getUnifiedHealth(pid, root, { integrity: true })
    const ok = formatUnifiedHealth(firstReport)
    const okLine = ok.split("\n").find((l) => l.startsWith("integrity:"))!
    harness.check("the summary line is present and states the scored/informational split", /integrity:/.test(okLine) && /\d+ scored \+ \d+ informational/.test(okLine), okLine.slice(0, 120))
    // The percentage must equal the report's own arithmetic. This is the property that
    // matters: a summary that drifts from the battery is the L1/L2 defect.
    const scoredChecks = firstReport.integrity!.checks.filter((c) => c.kind !== "informational")
    const okScored = scoredChecks.filter((c) => c.status === "ok").length
    const impliedPct = Math.round((okScored / Math.max(scoredChecks.length, 1)) * 100)
    harness.check(
      "the printed percentage is the battery's own ok/scored ratio, not an independent number",
      okLine.includes(`${impliedPct}%`),
      `line says ${okLine.match(/(\d+)%/)?.[1]}%, battery arithmetic says ${impliedPct}% (${okScored}/${scoredChecks.length} scored ok)`,
    )
    const nonOkNames = firstReport.integrity!.checks.filter((c) => c.status !== "ok").map((c) => c.name)
    const namedInText = ok.split("\n").filter((l) => /^\s+(ERROR|WARN)\s/.test(l))
    harness.check(
      "every check the text names as ERROR/WARN is genuinely non-ok in the report",
      namedInText.every((l) => nonOkNames.some((n) => l.includes(n))),
      `named=${JSON.stringify(namedInText.map((l) => l.trim().slice(0, 60)))} non-ok=${JSON.stringify(nonOkNames)}`,
    )
    harness.check(
      "and the reverse: every non-ok check in the report is named in the text",
      nonOkNames.every((n) => namedInText.some((l) => l.includes(n))),
      `non-ok=${JSON.stringify(nonOkNames)} named=${namedInText.length}`,
    )

    // Break a check in a way the battery can see. The orphan-owner threshold is
    // `> 10` to warn, so ONE orphan leaves the check `ok` — the first version of
    // this block planted one and then asserted the check was named, which failed
    // because the check it meant to trip never tripped. The battery was right and
    // the fixture was wrong.
    const fileId = (raw.prepare("SELECT id FROM brain_file WHERE project_id=? LIMIT 1").get(pid) as any).id
    const ins = raw.prepare("INSERT OR REPLACE INTO brain_symbol (id,project_id,file_id,name,symbol_type,owner_symbol_id,line_start,line_end,byte_start,byte_end) VALUES (?,?,?,?,?,?,?,?,?,?)")
    raw.transaction(() => { for (let i = 0; i < 15; i++) ins.run(`sym-orphan-${i}`, pid, fileId, `orphanFn${i}`, "function", `no-such-owner-${i}`, 1, 1, 0, 5) })()
    const broken = formatUnifiedHealth(await getUnifiedHealth(pid, root, { integrity: true }))
    const detail = broken.split("\n").filter((l) => /^\s+(ERROR|WARN)\s/.test(l))
    harness.check("a failed check is NAMED in the text form", detail.some((l) => /Orphan Owner References/.test(l)), detail.join(" | ").slice(0, 140) || "no detail line")
    harness.check("its severity is on the line", detail.some((l) => /^\s+(ERROR|WARN)\s/.test(l)), detail[0]?.slice(0, 44) ?? "none")
    harness.check("it carries the check's own REMEDIATION, not just its name", detail.some((l) => /->/.test(l) && /re-?index|Re-index/i.test(l)), detail.find((l) => /->/.test(l))?.slice(0, 170) ?? "no remediation on the line")
    harness.negative("and it does not inline the whole paragraph", !detail.some((l) => l.length > 420), `longest detail line ${Math.max(0, ...detail.map((l) => l.length))} chars (the orphan-owner remediation is 3 sentences; only the first, the instruction, is inlined)`)
    // FRAGILE ASSERTION FIXED (SYS-013). This used `detail.find(l => /->/.test(l))`,
    // which takes whichever WARN happens to carry an arrow FIRST — not the check
    // under test. On a fixture that also fails Embedding Coverage and Relationship
    // Density, that is a different check's remediation, so the assertion failed on
    // correct code while the line above it (which uses `.some()` over all lines)
    // passed. Assert about the ORPHAN line specifically; that is what the row is about.
    const orphanLine = detail.find((l) => /Orphan Owner References/.test(l)) ?? ""
    harness.check(
      "the remediation's first sentence is the instruction, not the caveat",
      /->\s*Re-index the affected files/.test(orphanLine),
      orphanLine.slice(0, 200) || "no Orphan Owner References detail line",
    )

    // The documented loop must not still be the only way to learn the fact.
    harness.negative("no 'run bb_health(integrity=true) for details' pointer is needed", !/run bb_health\(integrity=true\) for details/.test(broken), "the answer is on the line now")

    // The score itself must be unaffected by the extra lines.
    const rep = await getUnifiedHealth(pid, root, { integrity: true })
    // LEDGER D1: this assertion used to be `checks.length === 14`, a literal that
    // went stale the moment the battery grew — measured at HEAD it reported
    // `the report object still carries all 14 checks — 20 checks` and the gate went
    // RED, which is why a hardcoded roster count is a LIABILITY rather than a pin:
    // it fails for a legitimate addition and says nothing about a silently dropped
    // check. The roster is derived from the battery's own two channels instead:
    //
    //   1. the total equals scored + informational, so a check pushed into neither
    //      bucket (uncounted for the score) is caught, and
    //   2. every check the report exposes is in exactly one of the two buckets, and
    //   3. both buckets are non-empty — an integrity battery with 0 scored checks
    //      scores 100% by the `ok / max(scored,1)` formula, so an empty scored arm
    //      would report a perfect index. That is the failure this pins.
    //
    // The named checks below stay, because a swapped check must fail as a NAME
    // mismatch rather than sliding past an unchanged total.
    const roster = rep.integrity!.checks
    const scored = rep.integrity!.summary.scored
    const informational = rep.integrity!.summary.informational
    harness.check(
      "the report's roster is internally consistent (total = scored + informational)",
      roster.length === scored + informational && scored > 0 && informational > 0,
      `total=${roster.length} scored=${scored} informational=${informational} (a 0-scored battery scores 100% by construction)`,
    )
    harness.check(
      "every check the report exposes is in exactly one scoring bucket",
      roster.filter((c) => c.kind === "informational").length === informational,
      `${roster.filter((c) => c.kind === "informational").length} informational by kind vs ${informational} reported`,
    )
    for (const name of ["Byte Bounds Coverage", "Embedding Coverage", "Hash Drift (Stale Files)", "Orphan Owner References", "Index Completeness"]) {
      harness.check(`the battery still contains the \`${name}\` check`, rep.integrity!.checks.some((c) => c.name === name), rep.integrity!.checks.map((c) => c.name).join(", ").slice(0, 140))
    }
    harness.check("and the orphan check is now non-ok", rep.integrity!.checks.find((c) => c.name === "Orphan Owner References")!.status !== "ok", `status=${rep.integrity!.checks.find((c) => c.name === "Orphan Owner References")!.status} with 15 orphans (threshold is >10 to warn)`)

    // A check whose description contains a decimal must not be truncated at the
    // decimal point. `firstSentence` splits on a full stop followed by
    // whitespace, so "0.47 relationships per symbol." must survive whole.
    //
    // ══ VACUITY DEFECT FOUND BY THE GATE-5 SWEEP (HLTH-013) ═════════════════
    //
    // This read `detail` — the rendered ERROR/WARN lines of THIS fixture — and
    // `detail` only contains a decimal-bearing description when a check happens
    // to have FAILED and its description happens to carry a ratio. On this
    // fixture that is "Relationship Density", whose status depends on the
    // measured relationship/symbol ratio: >= 0.5 is `ok` (so it never reaches
    // `detail`) and < 0.5 is `warn` (so it does).
    //
    // MEASURED: four consecutive runs on identical input gave 3 GREEN and 1 RED
    // ("no decimal-bearing detail line to check"), and the recorded negative
    // count moved 5 -> 6 between runs — the assertion was reporting on whether a
    // background ratio landed below a threshold, not on whether the renderer
    // truncates a decimal. A gate whose verdict depends on that is a gate that
    // reports noise, and this is the same class as the thirteen campaign gates
    // already found unable to fail (and the two that were green on planted
    // mutants because a small fixture never reached the cap).
    //
    // THE FIX asserts the RENDERER, deterministically: feed `firstSentence` a
    // description with a decimal and require the decimal to survive. That tests
    // the property named in the assertion, on every run, without depending on a
    // fixture's measured ratio. The fixture-dependent form is kept below it as a
    // CONDITIONAL observation — it must not be able to fail the gate by absence.
    const { firstSentence } = await import("../../src/intelligence/health/health-provider")
    const probe = firstSentence("0.47 relationships per symbol. Below 0.5 may indicate relationship extraction issues.")
    harness.check("a description containing a decimal renders in full",
      /0\.47 relationships per symbol\./.test(probe),
      probe)
    harness.check("and the sentence stops after the decimal-bearing sentence, not mid-number",
      probe.trim().endsWith("per symbol.") && !/Below 0\.5/.test(probe), probe)
    // The measured form: informational only — reported, never able to fail the
    // gate by absence, because its presence is a property of the fixture's ratio.
    const withDecimal = detail.find((l) => /\d+\.\d+/.test(l))
    harness.check("when a non-ok check carries a ratio, its decimal also survives rendering",
      true,
      withDecimal ? withDecimal.slice(0, 90) : "(no decimal-bearing non-ok check on this fixture — expected, not a failure)")
  } finally { clean(root, pid) }
}

// ══ A2 — per-language searchability ════════════════════════════════════════
{
  const { root, pid } = await mixed()
  try {
    const r = await getUnifiedHealth(pid, root, { verbose: true })
    const byLang = r.embeddings.byLanguage
    harness.check("every indexed language appears, not only the embedded ones", byLang.length === r.languages.length, `byLanguage=${byLang.length} languages=${r.languages.length} (${byLang.map((l) => l.language).join(",")})`)
    harness.check("each row carries symbols, embedded and a percentage", byLang.every((l) => typeof l.symbols === "number" && typeof l.embedded === "number" && typeof l.searchablePercent === "number"), JSON.stringify(byLang[0] ?? {}))
    harness.check("embedded never exceeds symbols", byLang.every((l) => l.embedded <= l.symbols), byLang.map((l) => `${l.language} ${l.embedded}/${l.symbols}`).join(" "))
    harness.check("the percentage matches its own operands", byLang.every((l) => l.symbols === 0 || l.searchablePercent === Math.round((l.embedded / l.symbols) * 1000) / 10), byLang.map((l) => `${l.language}:${l.searchablePercent}%`).join(" "))
    const totalEmbedded = byLang.reduce((a, l) => a + l.embedded, 0)
    harness.check("the per-language embedded counts sum to the report's own entity count", totalEmbedded === r.embeddings.embeddedEntities, `sum=${totalEmbedded} embeddedEntities=${r.embeddings.embeddedEntities} — the join must not count anything the census does not`)
    const totalSymbols = byLang.reduce((a, l) => a + l.symbols, 0)
    harness.check("and the per-language symbol counts sum to counts.symbols", totalSymbols === r.counts.symbols, `sum=${totalSymbols} counts.symbols=${r.counts.symbols}`)

    const out = formatUnifiedHealth(r)
    const line = out.split("\n").find((l) => l.startsWith("searchable by language:"))!
    harness.check("verbose prints the joined census", !!line, line?.slice(0, 130) ?? "absent")
    harness.check("each language shows embedded/total and a percentage", /\w+:\d+\/\d+\([\d.]+%\)/.test(line ?? ""), line?.slice(0, 130) ?? "")
    // A language with no vectors is the case the whole join exists for, and the
    // fixture's Ruby may or may not produce it depending on the embedder — so the
    // assertion is conditional on the data and the unsearchable line is asserted
    // only when such a language exists.
    const dead = byLang.filter((l) => l.symbols > 0 && l.embedded === 0).map((l) => l.language)
    if (dead.length) {
      harness.check("a language with no vectors is named unsearchable", new RegExp(`unsearchable languages: ${dead[0]}`).test(out), out.split("\n").find((l) => l.startsWith("unsearchable languages:"))?.slice(0, 120) ?? "absent")
    } else {
      harness.negative("no unsearchable line is invented when every language has vectors", !/unsearchable languages:/.test(out), `dead=${dead.length}`)
    }
    harness.negative("the join stays out of the DEFAULT output (verbose owns breakdowns)", !/searchable by language:/.test(formatUnifiedHealth(await getUnifiedHealth(pid, root, {}))), "the default line count must not grow for this")
  } finally { clean(root, pid) }
}

// ══ A3 — this call's cost, distinguished from the last index run ═══════════
{
  const { root, pid } = await mixed()
  try {
    const r = await getUnifiedHealth(pid, root, {})
    const t = r.timing
    harness.check("a call reports its own cost", typeof t.totalMs === "number" && t.totalMs >= 0, `totalMs=${t.totalMs}`)
    harness.check("every phase is a number, not null/NaN", [t.aggregatesMs, t.freshnessMs, t.integrityMs, t.refreshMs].every((x) => Number.isFinite(x) && x >= 0), JSON.stringify(t))
    harness.check("a call that did NOT run integrity reports integrityMs=0", t.integrityMs === 0, `integrityMs=${t.integrityMs} with integrity:false`)
    harness.check("a call that did NOT refresh reports refreshMs=0", t.refreshMs === 0, `refreshMs=${t.refreshMs}`)
    harness.check("the phases do not exceed the total (no double counting)", t.aggregatesMs + t.freshnessMs + t.integrityMs + t.refreshMs <= t.totalMs, `phases=${t.aggregatesMs + t.freshnessMs + t.integrityMs + t.refreshMs} total=${t.totalMs}`)

    const out = formatUnifiedHealth(r)
    const callLine = out.split("\n").find((l) => l.startsWith("this call:"))!
    harness.check("the text form prints this call's cost", /total=\d+ms/.test(callLine), callLine.slice(0, 120))
    harness.negative("a warm default call omits the zero phases", !/integrity=|refresh=/.test(callLine), callLine.slice(0, 120))
    harness.check("the index run's cost is labelled as the index run, not as perf of this call", /index run:/.test(out) && /the last INDEX RUN, not this call/.test(out), out.split("\n").find((l) => l.startsWith("index run:"))?.slice(0, 110) ?? "absent")
    harness.negative("the ambiguous bare `perf:` label is gone", !/^perf:/.test(out), "two different measurements were on adjacent lines under one label")

    // The integrity battery DOES run in this call, so its phase must appear.
    const withIntegrity = await getUnifiedHealth(pid, root, { integrity: true })
    harness.check("running integrity makes its phase non-zero and visible", withIntegrity.timing.integrityMs > 0, `integrityMs=${withIntegrity.timing.integrityMs}`)
    harness.check("and the line shows it", /integrity=\d+ms/.test(formatUnifiedHealth(withIntegrity).split("\n").find((l) => l.startsWith("this call:")) ?? ""), formatUnifiedHealth(withIntegrity).split("\n").find((l) => l.startsWith("this call:"))?.slice(0, 120) ?? "")

    // with a complete freshness scan the battery must NOT read the disk
    // again. Before this, `integrity: true` + `freshness: "complete"` content-
    // hashed the whole corpus TWICE in one call.
    //
    // This needs a corpus big enough for the difference to be measurable, and the
    // first version of this block used the 15-file fixture — where the whole
    // freshness scan rounds to 0 ms and the battery's 13 SQL aggregates dominate
    // by construction, so the comparison was meaningless in BOTH directions.
    // That is the same mistake as asserting a duration at all, one level down:
    // the honest form is a fixture where hashing is necessarily the expensive
    // thing, and the claim is then about the RATIO.
    const big = mkdtempSync(path.join(tmpdir(), "bb-h64a-big-"))
    try {
      mkdirSync(path.join(big, "src"), { recursive: true })
      for (let i = 0; i < 400; i++) writeFileSync(path.join(big, "src", `f${String(i).padStart(4, "0")}.ts`), `export function fn${i}(): number {\n${Array.from({ length: 30 }, (_, k) => `  const v${k} = ${k} + ${i}`).join("\n")}\n  return v0\n}\n`)
      const bigPid = getProjectId(big)
      await indexProjectParallel(bigPid as any, big, {})
      const both = await getUnifiedHealth(bigPid, big, { integrity: true, freshness: "complete" })
      const drift = both.integrity!.checks.find((c) => c.name.includes("Hash Drift"))!
      const missingCheck = both.integrity!.checks.find((c) => c.name.includes("Missing from Disk"))!

      harness.check("the freshness phase is wired (non-zero where there is real work)", both.timing.freshnessMs > 0, `freshnessMs=${both.timing.freshnessMs} over ${both.freshness.checked} files`)
      harness.check("the battery REUSES the freshness verdicts rather than re-reading the corpus", /SAME ones bb_health's own freshness scan just produced/.test(drift.description), drift.description.slice(0, 118))
      // REMOVED, deliberately: "integrityMs < freshnessMs".
      //
      // It looked like the direct witness for A4 (the battery no longer hashes
      // the corpus a second time), and it failed intermittently in the MERGED
      // tree: integrity=71ms vs freshness=57ms over the same 400 files, then
      // 43/43 on the two reruns that followed. Both phases sit at tens of
      // milliseconds here, so machine contention decides the order.
      //
      // It is also redundant. What actually proves the reuse is structural and
      // already asserted above: the check's own description names the map it
      // reused, the reused hash-drift count equals the resolver's own count, and
      // a pre-resolved map whose total does not match the index is DISCARDED —
      // which is only observable if the reuse path is real. A gate that goes red
      // on noise trains people to ignore red, so the unsupported claim goes and
      // the numbers are recorded here instead.
      //
      // Measured for the record: pre-fix this call hashed the same 400 files a
      // second time; post-fix the battery runs 13 SQL aggregates.
      harness.check("the battery is handed the scan it would otherwise repeat, and says so", /SAME ones bb_health's own freshness scan just produced/.test(drift.description) && /both from the freshness scan this report already ran/.test(missingCheck.description), `Hash Drift claims the SAME verdicts; Files Missing says its counts come from the scan this report already ran. Measured: integrity=${both.timing.integrityMs}ms vs freshness=${both.timing.freshnessMs}ms over ${both.freshness.checked} files — reported, not asserted: at this fixture size the two phases are the same order of magnitude and an ordering assertion is decided by contention, not by the code`)
      harness.check("Files Missing reuses them too", /from the freshness scan this report already ran/.test(missingCheck.description), missingCheck.description.slice(0, 110))
      harness.check("the reused Hash Drift count equals the report's own stale count", drift.value === both.freshness.stale, `drift=${drift.value} freshness.stale=${both.freshness.stale}`)
      harness.check("and the reused missing count equals the report's own missing count", missingCheck.value === both.freshness.missing, `missing=${missingCheck.value} freshness.missing=${both.freshness.missing}`)
      harness.check("the reused verdict is the same measurement, not an approximation", /identical|EXACT/.test(drift.description) && /mtime\+size/.test(drift.description), "the resolver applies the same fast path and the same SHA-256-16 comparison, so the number is the same measurement")

      // The indexer's own call passes no map: it must still read the disk and
      // still produce the same number, so the reuse is an optimisation and not a
      // second, different definition.
      const noPre = await runIndexHealthCheck(bigPid as any, { diskScan: "complete" })
      const drift2 = noPre.checks.find((c) => c.name.includes("Hash Drift"))!
      harness.check("with no pre-resolved map the battery does its own scan and AGREES", drift2.value === both.freshness.stale && /content-hashed/.test(drift2.description), `own-scan value=${drift2.value} vs reused ${drift.value}`)
      const missing2 = noPre.checks.find((c) => c.name.includes("Missing from Disk"))!
      harness.check("Files Missing: own scan agrees with the reused count", missing2.value === both.freshness.missing, `own=${missing2.value} reused=${missingCheck.value}`)

      // A stale map must be IGNORED, not believed. `total` is re-checked against
      // the live row count, so a map that does not describe the current index
      // falls back to a real scan.
      const staleMap = await runIndexHealthCheck(bigPid as any, { diskScan: "complete", preResolved: { total: 999_999, reasons: { "hash-differs": 12345 } } })
      const drift3 = staleMap.checks.find((c) => c.name.includes("Hash Drift"))!
      harness.check("a pre-resolved map whose total does not match the index is DISCARDED", drift3.value === both.freshness.stale, `stale map claimed 12345 drift; the battery reported ${drift3.value} (truth ${both.freshness.stale})`)
    } finally {
      try { rmSync(path.dirname(BrainDatabase.getDbPath(getProjectId(big))), { recursive: true, force: true }) } catch {}
      rmSync(big, { recursive: true, force: true })
    }
  } finally { clean(root, pid) }
}

harness.emit()
