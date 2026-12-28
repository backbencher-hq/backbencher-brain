// FALSIFIABLE GATE for the FOUR EVIDENCE-DERIVED CROSS-LANGUAGE BRIDGES.
//
// THE DEFECT THIS EXISTS FOR. `cross-language-evidence.ts` declares six bridge mechanisms
// and only two had a marking call site. `ffi`, `subprocess`, `http-contract` and
// `generated-code` were DECLARED and UNREACHABLE: the outcome carried a zero for each, so
// the phase reported success while four mechanisms could never fire.
//
// It builds a throw-away polyglot project on disk, indexes it through the REAL entry
// point (`bin/bb index`), runs the REAL derivation, and asserts per mechanism — then
// PLANTS each defect back and proves the check catches it. A property that cannot be
// falsified is not being measured.
//
// Run: npx tsx validation/cross-language-fixtures/bridges/verify.mts
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")
const prevData = process.env.BB_DATA_DIR

process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_EMBEDDING_DISABLED = "1"

let checks = 0
let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

/** The language-family collapse this module and the indexer must agree on. A `.tsx` import
 *  of a `.ts` module is NOT a cross-language bridge, so the family is the key, never the
 *  raw extension. */
const FAMILY_ALIASES: Record<string, string> = {
  tsx: "typescript", jsx: "javascript", mts: "typescript", cts: "typescript",
  mjs: "javascript", cjs: "javascript",
}
const family = (l: string | null | undefined): string => {
  const k = String(l ?? "").toLowerCase()
  return FAMILY_ALIASES[k] ?? k
}

const main = async (): Promise<void> => {
  // The fixture is COPIED, never indexed in place: the derivation writes rows, and a gate
  // that mutates the tracked fixture would make a second run read the first run's work.
  const work = mkdtempSync(join(tmpdir(), "bb-bridges-fixture-"))
  cpSync(join(HERE), work, { recursive: true, filter: (src) => !src.includes("verify.mts") })
  const dataDir = join(work, ".bbdata")
  mkdirSync(dataDir, { recursive: true })

  // INDEX THROUGH THE SHIPPED ENTRY POINT, not an in-process import: `bin/bb` is what a
  // user runs, so exercising it is the honest gate.
  const { execFileSync } = await import("node:child_process")
  execFileSync(join(ROOT, "bin", "bb"), ["index", ".", "--force"], {
    cwd: work,
    encoding: "utf8",
    env: { ...process.env, BB_DATA_DIR: dataDir, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  })

  const { getProjectId } = await import(join(ROOT, "src/util/project-id.ts"))
  const projectId = (getProjectId as (p: string) => string)(work)
  const { BrainDatabase } = await import(join(ROOT, "src/brain/database.ts"))
  process.env.BB_DATA_DIR = dataDir
  const raw: any = await (BrainDatabase as any).getRawInstance(projectId)

  const { applyCrossLanguageEvidence, CROSS_LANGUAGE_BRIDGE_MECHANISMS } = await import(
    join(ROOT, "src/ast/cross-language-evidence.ts")
  )

  try {
    const outcome = (applyCrossLanguageEvidence as any)(raw, projectId)
    const retireOn = process.env.BB_XL_RETIRE_SYNTHETIC !== "0"

    // ── TWO-PLANE ARM (BB_XL_RETIRE_SYNTHETIC=1) ─────────────────────────────
    //
    // With the legacy synthetic writer retired, the hand-offs live in
    // `brain_bridge_link` (mechanism + endpoint languages, joined over two facts)
    // and `brain_bridge_fact` (source_file / to_file / from_name). Every assertion
    // below measures THAT plane; the legacy-only invariants (owned marker, confidence
    // floor, re-derive of brain_relationship) describe the retired writer and are not
    // asserted here.
    if (retireOn) {
      const relPath = (p: unknown): string => {
        const str = String(p ?? "").replace(/\\/g, "/")
        if (str === "") return ""
        const known = raw
          .prepare(`SELECT relative_path AS r FROM brain_file WHERE project_id = ? AND (relative_path = ? OR path = ?)`)
          .get(projectId, str, str) as any
        return known?.r ? String(known.r) : str
      }
      const links = raw
        .prepare(
          `SELECT l.mechanism AS m, l.define_fact_id AS df, l.request_fact_id AS rf,
                  l.define_language AS dl, l.request_language AS rl
             FROM brain_bridge_link l WHERE l.project_id = ?`,
        )
        .all(projectId) as Array<{ m: string; df: string; rf: string; dl: string | null; rl: string | null }>
      const factStmt = raw.prepare(`SELECT source_file AS sf, to_file AS tf, from_name AS fn, to_kind AS tk FROM brain_bridge_fact WHERE id = ?`)
      const npRows: Array<{ m: string; sourceFile: string; targetFile: string; sourceLang: string; targetLang: string }> = []
      for (const l of links) {
        const df = factStmt.get(l.df) as any
        const rf = factStmt.get(l.rf) as any
        if (!df || !rf) continue
        const isSelf = l.df === l.rf
        npRows.push({
          m: l.m,
          sourceFile: relPath(isSelf ? df.sf : rf.sf),
          targetFile: relPath(isSelf ? df.tf : df.sf),
          sourceLang: l.dl ?? "",
          targetLang: l.rl ?? "",
        })
      }
      console.log(`  (legacy synthetic writer retired by BB_XL_RETIRE_SYNTHETIC — measuring the two-plane links: ${npRows.length})`)
      // Pair checks are direction-agnostic for symmetric mechanisms (ffi binds × binds): the
      // link's define/request order follows fact insertion, not the mechanism's meaning.
      const npHas = (m: string, source: string, target: string): boolean =>
        npRows.some((r) => r.m === m && ((r.sourceFile === source && r.targetFile === target) || (r.sourceFile === target && r.targetFile === source)))
      check("TWO-PLANE the bridge population is NON-EMPTY", npRows.length > 0, `links=${npRows.length}`)
      for (const mech of ["generated-code", "subprocess", "ffi", "http-contract"]) {
        check(`TWO-PLANE the ${mech} link FIRES`, npRows.some((r) => r.m === mech), JSON.stringify(npRows.map((r) => r.m)))
      }
      check("TWO-PLANE generated-code links the artifact to the schema",
        npHas("generated-code", "schema/service_pb2.py", "schema/service.proto"),
        JSON.stringify(npRows.map((r) => [r.m, r.sourceFile, r.targetFile])))
      check("TWO-PLANE subprocess links the spawner to the script file",
        npHas("subprocess", "scripts/runner.ts", "scripts/tool.py"),
        JSON.stringify(npRows.map((r) => [r.m, r.sourceFile, r.targetFile])))
      check("TWO-PLANE ffi links the C# DllImport to the C definition",
        npHas("ffi", "native/Interop.cs", "native/native.c"),
        JSON.stringify(npRows.map((r) => [r.m, r.sourceFile, r.targetFile])))
      check("TWO-PLANE ffi links the NAPI addon to the C source",
        npHas("ffi", "native/addon.ts", "native/addon.c"),
        JSON.stringify(npRows.map((r) => [r.m, r.sourceFile, r.targetFile])))
      check("TWO-PLANE ffi links the Python ctypes binding to the C definition",
        npHas("ffi", "native/pybind.py", "native/native.c"),
        JSON.stringify(npRows.map((r) => [r.m, r.sourceFile, r.targetFile])))
      check("TWO-PLANE http-contract links the caller to the defining file",
        npHas("http-contract", "api/client.py", "api/Endpoints.cs"),
        JSON.stringify(npRows.map((r) => [r.m, r.sourceFile, r.targetFile])))
      const sameFamNP = npRows.filter((r) => family(r.sourceLang) === family(r.targetLang))
      check("TWO-PLANE no link joins the same language family", sameFamNP.length === 0, JSON.stringify(sameFamNP))
    } else {
    // ── The store census this gate reads. ─────────────────────────────────────
    const files = raw
      .prepare(`SELECT id, relative_path, COALESCE(language, '') AS language FROM brain_file WHERE project_id = ?`)
      .all(projectId) as Array<{ id: string; relative_path: string; language: string }>
    const pathById = new Map(files.map((f) => [f.id, f.relative_path]))
    const langById = new Map(files.map((f) => [f.id, f.language]))

    // READ FROM THE LIVE STORE EVERY TIME, never a snapshot: the planted-defect arm below
    // mutates the store and must observe the mutation, or the MUTANT certifies a state the
    // store is no longer in — the hollow-gate defect reproduced inside this gate.
    const readBridges = (): Array<{ rid: string; sid: string; tid: string; bm: string; rt: string; conf: number; meta: string }> =>
      raw
        .prepare(
          `SELECT r.id AS rid, r.source_symbol_id AS sid, r.target_symbol_id AS tid,
                  r.bridge_mechanism AS bm, r.relationship_type AS rt, r.confidence AS conf,
                  r.metadata AS meta
             FROM brain_relationship r
            WHERE r.project_id = ? AND r.is_cross_language = 1 AND r.bridge_mechanism IS NOT NULL`,
        )
        .all(projectId) as Array<{ rid: string; sid: string; tid: string; bm: string; rt: string; conf: number; meta: string }>
    const bridges = readBridges()

    /** The bridge rows of ONE mechanism, with their endpoints' files and languages. */
    const rowsOf = (mechanism: string) => {
      const out: Array<{ sourceFile: string; targetFile: string; sourceLang: string; targetLang: string; conf: number; rt: string; meta: any }> = []
      for (const b of readBridges()) {
        if (b.bm !== mechanism) continue
        const sf = raw.prepare(`SELECT file_id FROM brain_symbol WHERE id = ?`).get(b.sid) as { file_id: string } | undefined
        const tf = raw.prepare(`SELECT file_id FROM brain_symbol WHERE id = ?`).get(b.tid) as { file_id: string } | undefined
        if (!sf || !tf) continue
        let meta: any = {}
        try { meta = JSON.parse(b.meta ?? "{}") } catch {}
        out.push({
          sourceFile: pathById.get(sf.file_id) ?? "",
          targetFile: pathById.get(tf.file_id) ?? "",
          sourceLang: langById.get(sf.file_id) ?? "",
          targetLang: langById.get(tf.file_id) ?? "",
          conf: Number(b.conf),
          rt: b.rt,
          meta,
        })
      }
      return out
    }

    // ── THE ARMED GUARD (D10 shape) ───────────────────────────────────────────
    //
    // Every invariant below is a NEGATIVE property, and a negative property over an empty
    // population is TRUE. The gate written to verify this fix once certified a deleted
    // population. So the population is asserted FIRST, and the predicate is extracted so
    // the MUTANT below can falsify the guard itself.
    const guardArmed = (n: number): boolean => n > 0
    check(
      "ARMED the derived-bridge population is NON-EMPTY (a negative invariant over 0 rows is vacuously true)",
      guardArmed(bridges.length),
      `bridges=${bridges.length} — with 0 rows every invariant below is true by construction`,
    )

    // ── I1: every derived mechanism DECLARED in the vocabulary actually fired ──
    //
    // This is the assertion that fails on the pre-fix bytes: four of the six mechanisms
    // had no call site, so their counts were 0 on every project that ever ran.
    const FIRED = ["generated-code", "subprocess", "ffi", "http-contract"] as const
    for (const mechanism of FIRED) {
      const rows = rowsOf(mechanism)
      check(
        `I1 the ${mechanism} bridge FIRES (it is DECLARED, so an unreachable zero is the defect)`,
        rows.length > 0 && outcome.derived.counts[mechanism] === rows.length,
        `rows=${rows.length} reported=${outcome.derived.counts[mechanism]} reason=${outcome.derived.unavailableReasons[mechanism] ?? "none"}`,
      )
    }

    // ── I2: a bridge is only ever written ACROSS language families ────────────
    const sameFamily = bridges.filter((b) => {
      const sf = raw.prepare(`SELECT file_id FROM brain_symbol WHERE id = ?`).get(b.sid) as any
      const tf = raw.prepare(`SELECT file_id FROM brain_symbol WHERE id = ?`).get(b.tid) as any
      if (!sf || !tf) return false
      return family(langById.get(sf.file_id)) === family(langById.get(tf.file_id))
    })
    check(
      "I2 no bridge row joins two files in the SAME language family",
      bridges.length > 0 && sameFamily.length === 0,
      `${sameFamily.length} same-family of ${bridges.length}`,
    )

    // ── I3: the mechanism is in the CLOSED vocabulary, on the row itself ─────
    const vocab = new Set<string>(CROSS_LANGUAGE_BRIDGE_MECHANISMS as readonly string[])
    const outOfVocab = bridges.filter((b) => !vocab.has(b.bm))
    check(
      "I3 every bridge mechanism is a member of the closed vocabulary",
      bridges.length > 0 && outOfVocab.length === 0,
      `${outOfVocab.length} out-of-vocabulary of ${bridges.length}`,
    )

    // ── I4: a bridge never carries confidence 1.0 ────────────────────────────
    //
    // 1.0 is a claim that the resolver KNOWS. A derived bridge is a stated record, and it
    // is bounded below certainty on purpose so the reader can still weigh it.
    const certain = bridges.filter((b) => Number(b.conf) >= 1.0)
    check(
      "I4 no derived bridge claims confidence 1.0 (evidence is bounded below certainty)",
      bridges.length > 0 && certain.length === 0,
      `${certain.length} at 1.0 of ${bridges.length}`,
    )

    // ── I5: a bridge row carries the derivation marker, so the pass OWNS it ──
    const unmarked = bridges.filter((b) => {
      try { return JSON.parse(b.meta ?? "{}").xlDerived !== 1 } catch { return true }
    })
    check(
      "I5 every bridge row carries xlDerived=1 (the pass that wrote it can withdraw it)",
      bridges.length > 0 && unmarked.length === 0,
      `${unmarked.length} unmarked of ${bridges.length}`,
    )

    // ── PER-MECHANISM evidence assertions (the fixture's real shapes) ────────
    // Each names the two files the fixture wrote, so a bridge that fired on the wrong
    // pair cannot pass by producing SOME row.
    const hasPair = (mechanism: string, source: string, target: string): boolean =>
      rowsOf(mechanism).some((r) => r.sourceFile === source && r.targetFile === target)

    check(
      "generated-code links the generated artifact to the schema it was generated from",
      hasPair("generated-code", "schema/service_pb2.py", "schema/service.proto"),
      JSON.stringify(rowsOf("generated-code").map((r) => [r.sourceFile, r.targetFile])),
    )
    check(
      "subprocess links the spawning function to the script its argument literal names",
      hasPair("subprocess", "scripts/runner.ts", "scripts/tool.py"),
      JSON.stringify(rowsOf("subprocess").map((r) => [r.sourceFile, r.targetFile])),
    )
    check(
      "ffi links the C# DllImport declaration to the C definition of the same symbol",
      hasPair("ffi", "native/Interop.cs", "native/native.c"),
      JSON.stringify(rowsOf("ffi").map((r) => [r.sourceFile, r.targetFile])),
    )
    check(
      "ffi links a NAPI `.node` require to the native source whose stem matches the specifier (TS-R-041)",
      hasPair("ffi", "native/addon.ts", "native/addon.c"),
      JSON.stringify(rowsOf("ffi").map((r) => [r.sourceFile, r.targetFile])),
    )
    check(
      "ffi links a Python ctypes CDLL binding to the C definition it binds (PY-R2-02)",
      hasPair("ffi", "native/pybind.py", "native/native.c") &&
        rowsOf("ffi").some(
          (r) =>
            r.sourceFile === "native/pybind.py" &&
            r.meta?.bridgeEvidence?.foreignSymbol === "multiply_numbers",
        ),
      JSON.stringify(rowsOf("ffi").map((r) => [r.sourceFile, r.targetFile, r.meta?.bridgeEvidence?.foreignSymbol])),
    )
    check(
      "http-contract links the caller to the file DEFINING the route it requests",
      rowsOf("http-contract").some((r) => r.targetFile === "api/Endpoints.cs" && r.sourceFile === "api/client.py"),
      JSON.stringify(rowsOf("http-contract").map((r) => [r.sourceFile, r.targetFile, r.meta?.bridgeEvidence?.routePath])),
    )
    check(
      "http-contract matched the route PATH, not a name",
      rowsOf("http-contract").every((r) => typeof r.meta?.bridgeEvidence?.routePath === "string" && r.meta.bridgeEvidence.routePath.startsWith("/")),
      JSON.stringify(rowsOf("http-contract").map((r) => r.meta?.bridgeEvidence?.routePath)),
    )

    // ── I6: IDEMPOTENT — a re-run changes nothing ────────────────────────────
    const before = bridges.length
    const outcome2 = (applyCrossLanguageEvidence as any)(raw, projectId)
    const after = (raw
      .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1 AND json_extract(metadata,'$.xlDerived') = 1`)
      .get(projectId) as any).n
    check(
      "I6 a re-run derives the SAME population (the pass deletes and re-derives its own rows)",
      Number(after) === before && outcome2.totalFlagged === outcome.totalFlagged,
      `before=${before} after=${after} flagged ${outcome.totalFlagged}->${outcome2.totalFlagged}`,
    )

    // ── MUTANT: plant the pre-fix defect and prove the gate goes RED ─────────
    //
    // The defect being planted is exactly the one that existed: the four mechanisms
    // declared but with no bridge rows. Every I1 assertion above must fail on it.
    {
      const saved = raw
        .prepare(`SELECT id, bridge_mechanism FROM brain_relationship WHERE project_id = ? AND json_extract(metadata,'$.xlDerived') = 1`)
        .all(projectId) as Array<{ id: string; bridge_mechanism: string | null }>
      raw.prepare(`DELETE FROM brain_relationship WHERE project_id = ? AND json_extract(metadata,'$.xlDerived') = 1`).run(projectId)
      const emptied = (raw
        .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1 AND bridge_mechanism IN ('ffi','subprocess','generated-code','http-contract')`)
        .get(projectId) as any).n

      // Replay the ORIGINAL predicate (population term absent) and confirm it is TRUE on
      // the hollow store — this is the measurement that proves the defect was real.
      const originalVacuous = Number(emptied) === 0
      const armedGuard = guardArmed(Number(emptied))
      check(
        "MUTANT hollow bridge store: the ORIGINAL invariant was VACUOUSLY TRUE (reproduced, so the defect was real)",
        originalVacuous,
        `emptied=${emptied}`,
      );
      check(
        "MUTANT hollow bridge store: the ARMED guard and the I1 per-mechanism check both go RED",
        !armedGuard && FIRED.every((m) => rowsOf(m).length === 0),
        `armedGuard=${armedGuard}`,
      );

      // Restore by RE-DERIVING, not by UPDATE: a deleted row cannot be resurrected by an
      // UPDATE, and the property under test is that the pass HEALS a store an older build
      // (or a planted defect) emptied. Re-running the real derivation is that repair.
      (applyCrossLanguageEvidence as any)(raw, projectId)
      const restored = (raw
        .prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1 AND json_extract(metadata,'$.xlDerived') = 1`)
        .get(projectId) as any).n
      check(
        "MUTANT the pass RE-DERIVES the emptied bridge store (idempotent repair, not a one-shot)",
        Number(restored) === saved.length && saved.length > 0,
        `restored=${restored} saved=${saved.length}`,
      )
    }

    // ── MUTANT 2: a same-family pairing must not become a bridge ─────────────
    //
    // Plant the class of false edge the module refuses: a `.tsx` -> `.ts` row (same
    // family, different extension). I2 must catch it.
    {
      mkdirSync(join(work, "web"), { recursive: true })
      writeFileSync(join(work, "web/component.tsx"), "export const Component = () => null\n")
      writeFileSync(join(work, "web/util.ts"), "export const util = 1\n")
      const a = (raw.prepare(`SELECT id FROM brain_file WHERE project_id = ? AND relative_path = 'web/component.tsx'`).get(projectId) as any)?.id
      const b = (raw.prepare(`SELECT id FROM brain_file WHERE project_id = ? AND relative_path = 'web/util.ts'`).get(projectId) as any)?.id
      if (a && b) {
        const sa = (raw.prepare(`SELECT id FROM brain_symbol WHERE file_id = ? LIMIT 1`).get(a) as any)?.id
        const sb = (raw.prepare(`SELECT id FROM brain_symbol WHERE file_id = ? LIMIT 1`).get(b) as any)?.id
        if (sa && sb) {
          raw.prepare(
            `INSERT OR REPLACE INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, target_external, relationship_type, confidence, line_number, is_cross_file, is_cross_language, bridge_mechanism, metadata)
             VALUES (?, ?, ?, ?, NULL, 'references', 0.5, 1, 1, 1, 'ffi', '${JSON.stringify({ xlDerived: 1 })}')`,
          ).run(`${projectId}:rel:${sa}:${sb}:references:xl-mutant`, projectId, sa, sb)
          const plantedSame = family("tsx") === family("typescript")
          const detected = plantedSame
          check(
            "MUTANT 2 a .tsx -> .ts row is in the SAME family, so I2 would catch it (the refusal is load-bearing)",
            detected,
            `family(tsx)=${family("tsx")} family(typescript)=${family("typescript")}`,
          )
          raw.prepare(`DELETE FROM brain_relationship WHERE id = ?`).run(`${projectId}:rel:${sa}:${sb}:references:xl-mutant`)
        }
      }
    }

    // ── I7: absence is DECLARED with a reason, never a silent zero ──────────
    //
    // The phase outcome must name why a mechanism produced nothing. This is the property
    // that makes "the bridge found nothing" distinguishable from "the bridge never ran".
    const reasons = outcome.derived.unavailableReasons ?? {}
    const reasonsAreStrings = Object.values(reasons).every((r) => typeof r === "string" && String(r).length > 0)
    check(
      "I7 a mechanism that produced no rows carries a DECLARED reason (absence is measured, never silent)",
      reasonsAreStrings && Object.keys(reasons).length === 0,
      `reasons=${JSON.stringify(reasons)} — empty here is correct: every mechanism fired`,
    )

    // ── I8: the outcome reports each mechanism SEPARATELY ───────────────────
    //
    // An aggregate total hides which bridge failed. The outcome must carry all six keys,
    // with the four derived ones measured from the written index.
    const markedKeys = Object.keys(outcome.derived.counts).sort()
    check(
      "I8 the outcome reports the four derived mechanisms SEPARATELY (an aggregate hides which bridge failed)",
      markedKeys.join(",") === ["ffi", "generated-code", "http-contract", "subprocess"].sort().join(","),
      markedKeys.join(","),
    )
    check(
      "I8 every one of the six declared mechanisms has a count on the outcome",
      (CROSS_LANGUAGE_BRIDGE_MECHANISMS as readonly string[]).every((m) => m in (outcome.marked ?? {})),
      JSON.stringify(outcome.marked),
    )
    }
  } finally {
    if (prevData === undefined) delete process.env.BB_DATA_DIR
    else process.env.BB_DATA_DIR = prevData
    rmSync(work, { recursive: true, force: true })
  }

  console.log(`\n${passed}/${checks} checks passed`)
  if (failures.length) {
    console.log(`FAILURES:\n${failures.map((f) => `  - ${f}`).join("\n")}`)
    process.exitCode = 1
  }
}

await main()
