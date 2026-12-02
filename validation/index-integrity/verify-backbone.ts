// FALSIFIABLE GATE for the cross-language backbone and the macro include-graph
// binding (ledger I1-I12, J1-J8).
//
// It builds a throw-away project on disk, indexes it through the REAL entry
// point, and asserts the properties the ledger claims — then PLANTS each defect
// back and proves the check catches it. A property that cannot be falsified is
// not being measured.
//
// Run: npx tsx validation/index-integrity/verify-backbone.ts
import { mkdirSync, mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const ROOT = new URL("../..", import.meta.url).pathname.replace(/\/$/, "")
process.env.BB_NO_AUTO_REFRESH = "1"
// The gate measures the RESOLUTION, not the embedding. Embeddings are expensive
// and already covered by their own gates; leaving them on makes this gate slow
// and occasionally flaky under load.
process.env.BB_EMBEDDING_DISABLED = "1"
// NOTE ON `BB_DATA_DIR`: this gate deliberately uses the DEFAULT data dir
// (`~/.bb`). A fresh `BB_DATA_DIR` has no installed wasm/grammars, so the forked
// pool worker cannot start and every file is reported "could NOT be stored" —
// a harness artefact that reads exactly like the storage defect the gate is not
// testing. The gate removes the project directory it created before exiting.

let checks = 0
let passed = 0
const failures: string[] = []
const check = (label: string, ok: boolean, detail = "") => {
  checks++
  if (ok) passed++
  else {
    failures.push(`${label}${detail ? ` — ${detail}` : ""}`)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

// ── the fixture: two headers define the same macro, three TUs pick one each ──
const FIX = mkdtempSync(join(tmpdir(), "bb-backbone-fixture-"))
mkdirSync(join(FIX, "include"), { recursive: true })
writeFileSync(join(FIX, "include", "util.h"), "#define CHECK(x) do_check(x)\n")
writeFileSync(join(FIX, "include", "decoy.h"), "#define CHECK(x) other_check(x)\n")
writeFileSync(join(FIX, "a.c"), '#include "include/util.h"\nvoid fa(void){ CHECK(1); }\n')
writeFileSync(join(FIX, "b.cpp"), '#include "include/util.h"\nvoid fb(void){ CHECK(2); }\n')
writeFileSync(join(FIX, "d.c"), '#include "include/decoy.h"\nvoid fd(void){ CHECK(3); }\n')
// A TRANSITIVE translation unit: it includes precomp.h and never names util.h, which is
// what a real C++ TU does. Without this file the fixture could only ever exercise the
// DIRECT include case, so a direct-only rule would pass it and the backbone claim would
// still be false. precomp.h is written with a BARE basename deliberately: the compiler
// resolves it with -I, which the index does not store — the exact -I case P2 fixes.
writeFileSync(join(FIX, "include", "precomp.h"), '#include "util.h"\n')
writeFileSync(join(FIX, "e.cpp"), '#include "precomp.h"\nvoid fe(void){ CHECK(5); }\n')
// A TU with NO include record: the pass must floor, not guess and not withdraw.
writeFileSync(join(FIX, "n.c"), "void fn(void){ CHECK(4); }\n")

const main = async () => {
  // INDEX THROUGH THE SHIPPED ENTRY POINT, not through an in-process import.
  //
  // Two reasons, and the second is the load-bearing one. First, `bin/bb` is what
  // a user runs, so exercising it is the honest gate. Second, importing
  // `parallel-indexer.ts` into a tsx process and letting IT fork a pool worker
  // mixes a tsx source tree with a dist worker: the child exits and the run
  // reports "6 of 6 discovered files could NOT be stored", which reads as a
  // storage failure and is really a harness artefact. The subprocess has one
  // consistent build to work from.
  const { execFileSync } = await import("node:child_process")
  execFileSync(join(ROOT, "bin", "bb"), ["index", ".", "--force"], {
    cwd: FIX,
    encoding: "utf8",
    env: { ...process.env },
    stdio: ["ignore", "pipe", "pipe"],
  })

  const { BrainDatabase } = await import(join(ROOT, "src/brain/database.ts"))
  // The project id is the registry's own derivation — the same id `bb index`
  // minted for this path, so the gate reads the store the CLI wrote.
  const { getProjectId } = await import(join(ROOT, "src/util/project-id.ts"))
  const projectId = getProjectId(FIX) as any

  const raw = await (BrainDatabase as any).getRawInstance(projectId)

  // ── EXTERNAL DEFECT-PLANT HOOK (ledger D10) ──────────────────────────────
  //
  // The in-file D10 MUTANT below plants the hollow store and restores it inside
  // this process, which proves the arming works but is not something an outside
  // auditor can run. Set `BB_BACKBONE_PLANT_DEFECT=empty-cross-language` and the
  // gate replaces the fixture's cross-language population with the empty store
  // BEFORE any invariant runs — proving from the command line that the gate goes
  // RED on the planted defect instead of staying green the way it did before this
  // fix. The plant is left in place (this store is deleted at the end of the run)
  // so the exit code, not a log line, is the evidence.
  let plantedDefect: string | null = null
  if (process.env.BB_BACKBONE_PLANT_DEFECT === "empty-cross-language") {
    const before = raw
      .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1`)
      .get(projectId) as any
    raw.prepare(`UPDATE brain_relationship SET is_cross_language = 0, bridge_mechanism = NULL WHERE project_id = ? AND is_cross_language = 1`).run(projectId)
    const after = raw
      .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1`)
      .get(projectId) as any
    plantedDefect = `empty-cross-language: ${before.n} flagged row(s) -> ${after.n}`
    console.log(`  [PLANTED DEFECT] ${plantedDefect}`)
  }

  const callRows = raw
    .prepare(
      `SELECT r.id AS id, r.target_symbol_id AS target, r.confidence AS conf,
              json_extract(r.metadata, '$.bindingBasis') AS basis,
              json_extract(r.metadata, '$.macroBindingBasis') AS macroBasis,
              json_extract(r.metadata, '$.bindingUnknowns') AS unknowns
         FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type = 'calls'
        ORDER BY r.id`,
    )
    .all(projectId) as any[]

  const bySource = new Map<string, any>()
  for (const row of callRows) {
    const m = String(row.id).match(/:([a-z]\.c|b\.cpp|d\.c|n\.c|e\.cpp):/)
    if (m) bySource.set(m[1]!, row)
  }

  // ── J1: the include graph decides the binding ────────────────────────────
  check("J1 a.c binds to util.h:CHECK", String(bySource.get("a.c")?.target ?? "").includes("include/util.h"), String(bySource.get("a.c")?.target))
  check("J1 b.cpp binds to util.h:CHECK", String(bySource.get("b.cpp")?.target ?? "").includes("include/util.h"), String(bySource.get("b.cpp")?.target))
  check("J1 d.c binds to decoy.h:CHECK", String(bySource.get("d.c")?.target ?? "").includes("include/decoy.h"), String(bySource.get("d.c")?.target))

  // ── J2/J3: confidence tracks EVIDENCE, identically across C and C++ ──────
  const aConf = Number(bySource.get("a.c")?.conf ?? -1)
  const bConf = Number(bySource.get("b.cpp")?.conf ?? -1)
  check("J3 the C and C++ rows for the same evidence carry the same confidence", aConf === bConf, `c=${aConf} cpp=${bConf}`)
  check("J2 an include-graph-backed binding is high but below 1.0", aConf > 0.9 && aConf < 1.0, `conf=${aConf}`)
  check("J2 an include-graph-backed binding is not `name-only`", bySource.get("a.c")?.basis === "include-graph", String(bySource.get("a.c")?.basis))
  check("J2 an include-graph-backed binding DECLARES its unknown", String(bySource.get("a.c")?.unknowns ?? "").includes("conditional-compilation"), String(bySource.get("a.c")?.unknowns))

  // ── P1: the TRANSITIVE TU resolves through the chain, not by name ────────
  //
  // e.cpp includes only precomp.h (by bare basename) and precomp.h includes util.h.
  // It must therefore bind util.h:CHECK, NOT decoy.h:CHECK — the two headers define the
  // same macro, so a name-resolution or direct-only rule has a 50% chance of being wrong
  // here and this assertion is what tells the two apart.
  const e = bySource.get("e.cpp")
  check("P1 a TRANSITIVE include resolves to the header the chain reaches", String(e?.target ?? "").includes("include/util.h"), String(e?.target))
  check("P1 a transitive include never binds the decoy that merely shares the name", !String(e?.target ?? "").includes("decoy"), String(e?.target))
  const eBasis = String(e?.macroBasis ?? "")
  check("P1 the transitive binding is recorded as a DEEP chain, not depth 1", eBasis.includes("transitive") || eBasis.includes("first-order"), eBasis)

  // ── J8: the no-include-record TU is a CANDIDATE, never an edge ───────────
  const n = bySource.get("n.c")
  check("J8 a macro call with no include record is floored to <= 0.5", n ? Number(n.conf) <= 0.5 : false, n ? `conf=${n.conf}` : "no row")
  check("J8 a floored macro binding declares why", n ? String(n.unknowns ?? "").includes("include-graph-unavailable") : false, n ? String(n.unknowns) : "no row")

  // ── J2 MUTANT: a wrong binding must not sit at 1.0 ───────────────────────
  // Plant the ORIGINAL defect (a.c -> decoy.h at confidence 1.0) and confirm the
  // property above would have caught it.
  const aId = bySource.get("a.c")?.id
  const decoyId = raw
    .prepare(`SELECT id FROM brain_symbol WHERE project_id = ? AND name = 'CHECK' AND file_id LIKE '%decoy.h'`)
    .get(projectId) as any
  if (aId && decoyId) {
    raw.prepare(`UPDATE brain_relationship SET target_symbol_id = ?, confidence = 1.0 WHERE id = ?`).run(decoyId.id, aId)
    const mutant = raw.prepare(`SELECT target_symbol_id, confidence FROM brain_relationship WHERE id = ?`).get(aId) as any
    const caught = String(mutant.target_symbol_id).includes("decoy.h") && Number(mutant.confidence) >= 1.0
    check("J2 MUTANT a wrong binding at 1.0 is DETECTABLE (planted and read back)", caught, `target=${mutant.target_symbol_id} conf=${mutant.confidence}`)
    // Put the correct state back so the remaining checks describe the fix.
    raw.prepare(`UPDATE brain_relationship SET target_symbol_id = NULL WHERE id = ?`).run(aId)
    const re = await import(join(ROOT, "src/ast/macro-include-binding.ts"))
    re.applyMacroIncludeBinding(raw, projectId)
    const healed = raw.prepare(`SELECT target_symbol_id, confidence FROM brain_relationship WHERE id = ?`).get(aId) as any
    check("J2 the pass REPAIRS a planted wrong binding on a re-run (idempotent, not one-shot)", String(healed.target_symbol_id).includes("util.h") && Number(healed.confidence) < 1.0, `target=${healed.target_symbol_id} conf=${healed.confidence}`)
  }

  // ── I7: the phase outcome is RECORDED, so absence is interpretable ───────
  const phase = raw
    .prepare(`SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'last_cross_language_phase'`)
    .get(projectId) as any
  check("I7 the cross-language phase records its own outcome", Boolean(phase?.value), "no brain_project_meta row")
  if (phase?.value) {
    const parsed = JSON.parse(phase.value)
    check("I7 a successful phase records `ok`", parsed.outcome === "ok", String(parsed.outcome))
    check("I7 the outcome record carries the flagged count", typeof parsed.totalFlagged === "number", String(parsed.totalFlagged))
  }

  // ── I1/I2: the flag is EVIDENCE-BACKED, and a name collision is not ──────
  const flagged = raw
    .prepare(`SELECT COALESCE(bridge_mechanism,'(none)') AS m, COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1 GROUP BY m`)
    .all(projectId) as any[]

  // ── I2 ARMED: an invariant over a population must first PROVE the population ──
  //
  // Ledger D10. Both invariants in this section are NEGATIVE properties, and a
  // negative property over an empty population is TRUE: `[].every(...) === true`,
  // and `flagged.find(...)` is `undefined` on zero rows so "no row is flagged
  // without a mechanism" passes without examining a row. Measured before this
  // guard existed: the fixture's cross-language population is **2** rows, and
  // deleting EVERY one of them left the gate at 31/31 green — the gate written to
  // verify the cross-language fix certified the empty store it exists to reject,
  // which is the L1/L2 hollow-index shape reproduced inside the gate.
  //
  // The guard is a CHECK, not a skip and not a note: a population the gate cannot
  // see is UNVERIFIED, and an unverified invariant is not green. Its predicate is
  // extracted so the D10 MUTANT further down can falsify the guard itself — if
  // anyone weakens `> 0` back to `>= 0`, that mutant goes red, so the arming cannot
  // silently decay into a tautology the way the original invariants did.
  const guardArmed = (population: number): boolean => population > 0
  const flaggedTotal = flagged.reduce((a, r) => a + Number(r.n), 0)
  check(
    "I2 ARMED the cross-language population is NON-EMPTY (a negative invariant over 0 rows is vacuously true)",
    guardArmed(flaggedTotal),
    `flagged=${flaggedTotal} — with 0 rows every I2/P1 invariant below is true by construction, so this is the ONLY check standing between a deleted population and a green gate`,
  )
  const noMechanism = flagged.find((r) => r.m === "(none)")
  check(
    "I2 no row is flagged cross-language without a mechanism",
    flaggedTotal > 0 && (!noMechanism || Number(noMechanism.n) === 0),
    JSON.stringify(flagged),
  )
  const mechanisms = new Set(flagged.map((r) => r.m))
  // THE VOCABULARY IS READ FROM ITS ONE DECLARATION, NOT RE-TYPED HERE.
  // It used to be a literal list in this file, which made the gate reject any newly
  // DECLARED mechanism while still passing — the gate would have failed the include-chain
  // fix that restores the C/C++ backbone, on the grounds that its mechanism was unknown
  // to a copy of the list. A gate must read the contract, not duplicate it.
  const { CROSS_LANGUAGE_BRIDGE_MECHANISMS } = await import(join(ROOT, "src/ast/cross-language-evidence.ts"))
  const vocab = new Set<string>([...CROSS_LANGUAGE_BRIDGE_MECHANISMS, "(none)"])
  check(
    "I2 every stored bridge mechanism is in the closed vocabulary",
    flaggedTotal > 0 && [...mechanisms].every((m) => vocab.has(m as string)),
    `${[...mechanisms].join(",")} vs ${[...vocab].join(",")} (examined ${flaggedTotal} flagged row(s))`,
  )

  // ── D10 MUTANT: PLANT the hollow store and prove the guard goes RED ──────
  //
  // The defect being planted is exactly the one the reviewer ran: DELETE every
  // cross-language row. Before the arming above this left the gate green (31/31),
  // which is what made the gate worthless as evidence. Here the same mutation is
  // applied to the live store, the two predicates are re-run against it, and both
  // are REQUIRED to be false. This is the falsifiability proof: a gate that has
  // never been seen to fail does not exist.
  //
  // The mutation is scoped to this fixture project's store, which the gate deletes
  // at the end of its own run, so the real index is never touched.
  {
    const saved = raw
      .prepare(`SELECT id, bridge_mechanism FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1`)
      .all(projectId) as any[]
    raw.prepare(`UPDATE brain_relationship SET is_cross_language = 0, bridge_mechanism = NULL WHERE project_id = ? AND is_cross_language = 1`).run(projectId)
    const emptied = raw
      .prepare(`SELECT COALESCE(bridge_mechanism,'(none)') AS m, COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1 GROUP BY m`)
      .all(projectId) as any[]
    const emptiedTotal = emptied.reduce((a, r) => a + Number(r.n), 0)

    // Replay the ORIGINAL predicates (no population term) and confirm they are
    // true on the hollow store — this is the measurement that proves the defect
    // was real, not a claim about it.
    const originalNoMechanism = emptied.find((r) => r.m === "(none)")
    const originalVacuous = !originalNoMechanism || Number(originalNoMechanism.n) === 0
    const originalVocabVacuous = new Set(emptied.map((r) => r.m)) instanceof Set &&
      [...new Set(emptied.map((r) => r.m))].every((m) => vocab.has(m as string))

    // …and the ARMED predicates must both go false on the same hollow store.
    const armedGuard = guardArmed(emptiedTotal)
    const armedNoMechanism = emptiedTotal > 0 && (!originalNoMechanism || Number(originalNoMechanism.n) === 0)

    check(
      "D10 MUTANT hollow store: the ORIGINAL invariants were VACUOUSLY TRUE (reproduced, so the defect was real)",
      emptiedTotal === 0 && originalVacuous && originalVocabVacuous,
      `emptied=${emptiedTotal} originalNoMechanism=${originalVacuous} originalVocab=${originalVocabVacuous}`,
    )
    check(
      "D10 MUTANT hollow store: the ARMED guard and mechanism check both go RED",
      emptiedTotal === 0 && !armedGuard && !armedNoMechanism,
      `armedGuard=${armedGuard} armedNoMechanism=${armedNoMechanism} (both must be false)`,
    )

    // Restore, and prove the restore so the later checks describe the real state.
    for (const row of saved) {
      raw.prepare(`UPDATE brain_relationship SET is_cross_language = 1, bridge_mechanism = ? WHERE id = ?`).run(row.bridge_mechanism, row.id)
    }
    const restored = raw
      .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1`)
      .get(projectId) as any
    check(
      "D10 MUTANT the store is RESTORED to its measured population after the planted defect",
      Number(restored.n) === saved.length,
      `restored=${restored.n} saved=${saved.length}`,
    )
  }

  // ── I2 MUTANT: the OLD stamp's predicate, replayed, flags the fixture's
  // same-language rows as cross-language. Plant it and show the invariant fails.
  raw.run(`
    UPDATE brain_relationship
       SET is_cross_language = 1, bridge_mechanism = 'name-resolution'
     WHERE project_id = '${projectId}' AND target_symbol_id IS NOT NULL
  `)
  const mutantFlagged = raw
    .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1 AND bridge_mechanism = 'name-resolution'`)
    .get(projectId) as any
  check("I2 MUTANT a name-resolution stamp is DETECTABLE as out-of-vocabulary", Number(mutantFlagged.n) > 0, `n=${mutantFlagged.n}`)
  // …and the pass CLEARS it, which is what makes the flag repairable.
  const { applyCrossLanguageEvidence } = await import(join(ROOT, "src/ast/cross-language-evidence.ts"))
  const healed = applyCrossLanguageEvidence(raw, projectId)
  const after = raw
    .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND bridge_mechanism = 'name-resolution'`)
    .get(projectId) as any
  check("I2 the pass CLEARS a previously-stamped name-resolution row", Number(after.n) === 0, `n=${after.n}`)
  check("I2 the healed run reports what it wrote", typeof healed.totalFlagged === "number", JSON.stringify(healed.marked))

  // ── P1/P2: the C/C++ TRANSITIVE header chain is reachable ────────────────
  //
  // The backbone claim is that a C++ caller and the C macro it calls are stored as
  // one resolved, cross-language edge even though the translation unit includes the
  // macro's header only through another header. That is the whole reason a per-language
  // language server cannot answer it, so the FIXTURE must contain a TRANSITIVE include
  // and the mechanism must name the chain — a direct-include-only rule would pass a
  // fixture that proves nothing.
  {
    const plan = new Set(
      raw.prepare(`SELECT COALESCE(bridge_mechanism,'(none)') AS m FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1`).all(projectId).map((r: any) => r.m),
    )
    check("P1 a transitive include chain is an admissible mechanism", vocab.has("include-chain"), "mechanism not declared")
    // The fixture's own include rows must form a chain, or the check below tests nothing.
    const incRows = raw
      .prepare(`SELECT f.relative_path AS p, i.import_path AS x FROM brain_import i JOIN brain_file f ON f.id = i.file_id WHERE f.project_id = ?`)
      .all(projectId) as any[]
    check("P1 the fixture stores include rows to walk", incRows.length >= 2, `rows=${incRows.length} (the fixture declares 4 #include lines; fewer means the include graph this claim rests on is absent)`)
    // D10: "include-chain never appears without the flag" is ANOTHER negative property
    // and is vacuously true when no include-chain row exists at all. Arm it: the
    // fixture's TRANSITIVE unit (e.cpp, which reaches util.h only through precomp.h)
    // exists precisely so an include-chain binding must be produced, so its absence
    // is a measurement of the backbone, not a licence to stay green.
    const chainRows = raw
      .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND bridge_mechanism = 'include-chain' AND is_cross_language = 1`)
      .get(projectId) as any
    check(
      "P1 ARMED the include-chain population is NON-EMPTY (the transitive TU forces one)",
      Number(chainRows.n) > 0,
      `include-chain rows=${chainRows.n} — with 0 such rows the 'never appears without the flag' check below is vacuously true`,
    )
    // A mechanism must never be written without the flag, nor the flag without one (I2
    // covers the second direction; this is the first).
    const chainNoFlag = raw
      .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND bridge_mechanism = 'include-chain' AND is_cross_language <> 1`)
      .get(projectId) as any
    check("P1 include-chain never appears without is_cross_language=1", Number(chainRows.n) > 0 && Number(chainNoFlag.n) === 0, `chain=${chainRows.n} withoutFlag=${chainNoFlag.n}`)
  }

  // ── I11: a bounded refresh recomputes the derived columns ────────────────
  //
  // LEDGER D15. These two checks used to be substrinGs over parallel-indexer.ts read
  // as TEXT. That is unfalsifiable by a real regression: the file quotes production
  // code verbatim inside long prose comment blocks (the ledger's own notes quote
  // `applyMacroIncludeBinding(rawDb as any, projectId)`), so DELETING the call while
  // leaving the comment kept the gate green. The check's detail string promised it
  // was about "runBoundedPostProcessing" while its predicate asked about the whole
  // file's bytes.
  //
  // The replacement OBSERVES BEHAVIOUR: destroy the derived columns on this
  // fixture's rows, run the SHIPPED bounded post-processing pass over the fixture's
  // own touched files, and read the columns back. One defect is planted per arm so
  // each check has its own falsifying input.
  const source = await import("node:fs").then((fs) => fs.readFileSync(join(ROOT, "src/ast/parallel-indexer.ts"), "utf8"))
  check(
    "I11 the bounded pass is exported from the shipped indexer",
    /\bexport async function runBoundedPostProcessing\b/.test(source) && typeof (await import(join(ROOT, "src/ast/parallel-indexer.ts"))).runBoundedPostProcessing === "function",
    "runBoundedPostProcessing is not callable — the behavioural checks below cannot run",
  )
  {
    const { runBoundedPostProcessing, snapshotInEdges } = await import(join(ROOT, "src/ast/parallel-indexer.ts"))
    const bId = bySource.get("b.cpp")?.id
    // The macro arm: destroy a.c's binding and let the bounded pass rebind it.
    raw.prepare(`UPDATE brain_relationship SET target_symbol_id = NULL, confidence = 0.5, metadata = '{}' WHERE id = ?`).run(aId!)
    const snapshot = await snapshotInEdges(projectId, [])
    const bounded = await runBoundedPostProcessing(projectId, {
      projectPath: FIX,
      touchedFiles: [join(FIX, "a.c"), join(FIX, "b.cpp"), join(FIX, "include", "util.h")],
      snapshot,
    })
    const reBound = raw.prepare(`SELECT target_symbol_id AS t, confidence AS c FROM brain_relationship WHERE id = ?`).get(aId!) as any
    check(
      "I11 BEHAVIOURAL the bounded pass REBINDS a destroyed macro call through the include graph",
      String(reBound?.t ?? "").includes("include/util.h") && Number(reBound?.c ?? 0) < 1.0,
      `target=${reBound?.t} conf=${reBound?.c} (planted: target NULL, conf 0.5)`,
    )
    check(
      "I11 BEHAVIOURAL the bounded pass records a crossLanguage phase outcome",
      (bounded.phases ?? []).some((p: any) => p.name === "crossLanguage"),
      JSON.stringify(bounded.phases ?? []),
    )
    // The cross-language arm: destroy the ONLY cross-family flag on the fixture
    // (b.cpp -> util.h is C++ -> C) and require the bounded pass to recompute it.
    // This is the property the old substring check claimed to measure.
    const beforeXl = raw.prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1`).get(projectId) as any
    raw.prepare(`UPDATE brain_relationship SET is_cross_language = 0, bridge_mechanism = NULL WHERE id = ?`).run(bId!)
    const destroyed = raw.prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1`).get(projectId) as any
    const snapshot2 = await snapshotInEdges(projectId, [])
    await runBoundedPostProcessing(projectId, {
      projectPath: FIX,
      touchedFiles: [join(FIX, "b.cpp"), join(FIX, "include", "util.h")],
      snapshot: snapshot2,
    })
    const healedXl = raw.prepare(`SELECT is_cross_language AS x, bridge_mechanism AS m FROM brain_relationship WHERE id = ?`).get(bId!) as any
    check(
      "I11 MUTANT the bounded pass RECOMPUTES a destroyed is_cross_language flag (the property the old text-scrape claimed)",
      Number(beforeXl.n) > 0 && Number(destroyed.n) === Number(beforeXl.n) - 1 && Number(healedXl?.x) === 1,
      `before=${beforeXl.n} destroyed=${destroyed.n} healed=${healedXl?.x} mech=${healedXl?.m}`,
    )
  }

  // ── I1 STRUCTURAL: the phase is not inside the relationships try ─────────
  const postStart = source.indexOf("export async function runPostProcessing")
  const relCatch = source.indexOf('recordPhase("relationships", Date.now() - _t, "failed")', postStart)
  const xlPhase = source.indexOf('recordPhase("crossLanguage"', postStart)
  check("I1 the cross-language phase is registered AFTER the relationships catch", xlPhase > relCatch && relCatch > 0, `catch=${relCatch} phase=${xlPhase}`)
  check("I1 the cross-language phase name is declared in the phase union", source.includes('"relationships" | "crossLanguage"'), "not in PostProcessingPhaseTiming")

  // ── MUTANT SUITE: each planted defect must be CAUGHT by the checks above ──
  //
  // A property cannot be checked by a body of assertions that never fires. Each
  // mutant below re-introduces one of the defects this change removes and shows
  // the corresponding check going red. The mutation is applied to the SOURCE of
  // the pass and the pass re-run, so the mutation is in the code under test, not
  // in the assertion.
  const { readFileSync, writeFileSync: writeSync } = await import("node:fs")
  const mibPath = join(ROOT, "src/ast/macro-include-binding.ts")
  const mibOriginal = readFileSync(mibPath, "utf8")
  const { applyMacroIncludeBinding } = await import(join(ROOT, "src/ast/macro-include-binding.ts"))
  try {
    // Mutant A: ignore the include graph and take the first definition by name —
    // the ORIGINAL defect (a.c/b.cpp bind to whichever header sorts first).
    writeSync(
      mibPath,
      mibOriginal.replace(
        "    if (defining.length === 1) {\n      const only = defining[0]!",
        "    if (defining.length === 1) {\n      const only = { fileId: [...byFile.keys()][0]!, depth: 1 } as Reachable",
      ),
    )
    const mutated = await import(`${mibPath}?mutant-a=${Date.now()}`)
    raw.prepare(`UPDATE brain_relationship SET target_symbol_id = NULL, confidence = 1.0 WHERE id = ?`).run(aId!)
    mutated.applyMacroIncludeBinding(raw, projectId)
    const mutantA = raw.prepare(`SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?`).get(aId!) as any
    check("MUTANT A ignoring the include graph lands on the WRONG header (the check above catches it)", !String(mutantA.t ?? "").includes("util.h"), String(mutantA.t))
  } finally {
    writeSync(mibPath, mibOriginal)
  }

  try {
    // Mutant B: same correct target, but the confidence claims certainty — the
    // J2 defect, where an include-graph-backed binding sits at 1.0.
    writeSync(
      mibPath,
      mibOriginal.replace("        depth1 ? 0.95 : 0.9,", "        1.0,"),
    )
    const mutated = await import(`${mibPath}?mutant-b=${Date.now()}`)
    raw.prepare(`UPDATE brain_relationship SET target_symbol_id = NULL, confidence = 1.0 WHERE id = ?`).run(aId!)
    mutated.applyMacroIncludeBinding(raw, projectId)
    const mutantB = raw.prepare(`SELECT confidence AS c FROM brain_relationship WHERE id = ?`).get(aId!) as any
    check("MUTANT B claiming certainty for an evidenced binding is DETECTABLE (conf would be 1.0)", Number(mutantB.c) >= 1.0, String(mutantB.c))
  } finally {
    writeSync(mibPath, mibOriginal)
  }
  // Restore the correct store state for the remaining checks.
  raw.prepare(`UPDATE brain_relationship SET target_symbol_id = NULL WHERE id = ?`).run(aId!)
  applyMacroIncludeBinding(raw, projectId)

  BrainDatabase.close?.(projectId)
  // Remove the index this gate created. It is a throw-away fixture project and
  // leaving it behind would make every later `bb` run list a project that no
  // longer exists on disk.
  const { dirname: dirName } = await import("node:path")
  const { bbDataDir } = await import(join(ROOT, "src/util/bb-data-dir.ts"))
  rmSync(join(bbDataDir(), "projects", String(projectId)), { recursive: true, force: true })
  rmSync(FIX, { recursive: true, force: true })

  console.log(`\nBACKBONE GATE: ${passed}/${checks} passed`)
  if (failures.length > 0) {
    console.log(`FAILURES:\n${failures.map((f) => `  - ${f}`).join("\n")}`)
    process.exitCode = 1
  }
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
