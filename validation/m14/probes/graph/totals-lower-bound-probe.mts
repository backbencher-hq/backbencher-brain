/**
 * W22 PROBE — `totalsAreLowerBounds` must be TRUE when `edgeLimit` clipped a count.
 *
 * THE DEFECT, measured before this file existed
 * ---------------------------------------------
 * `bb_graph` reports `summary.exactCallers` as a count, but the per-query site
 * limit (`edgeLimit`, default 200) clips the query that produces it. So the
 * field is `min(true, edgeLimit)`, and the one field whose JOB is to say "this
 * number is a floor" — `totalsAreLowerBounds` — stayed `false`.
 *
 * The two reads below are the whole argument, same symbol, same minute, same
 * store, only `edgeLimit` differing:
 *
 *   UniversalSymbol @ src/ast/engine.ts, direction=callers, maxDepth=1
 *     edgeLimit=200   exactCallers=200  totalCallers=753  callersIfUncapped=543  totalsAreLowerBounds=false
 *     edgeLimit=5000  exactCallers=513  totalCallers=543  callersIfUncapped=null totalsAreLowerBounds=false
 *
 * and the callee side, which is the SAME defect one direction over — a fix that
 * handles only callers would leave it in place:
 *
 *   parseFile @ script/m14/firing-check.mjs, direction=callees, maxDepth=1
 *     edgeLimit=200   exactCallees=200  calleesIfUncapped=659  totalsAreLowerBounds=false
 *     edgeLimit=5000  exactCallees=659  calleesIfUncapped=null totalsAreLowerBounds=false
 *
 * WHAT THIS PROBE ASSERTS, and why each assertion can come out false
 * ------------------------------------------------------------------
 *   P1 testable:      the chosen symbols really have more depth-0 sites than the
 *                     narrow limit, measured from the STORE. If they did not,
 *                     every assertion below would pass vacuously on an uncapped
 *                     answer — so a fixture that silently stopped being hot
 *                     fails here rather than reading as green.
 *   P2 caller floor:  at edgeLimit=200 the caller counter is clipped AND
 *                     `totalsAreLowerBounds` is true. A return to
 *                     `false` — the defect — fails this line.
 *   P3 callee floor:  the same for the other direction, on its own symbol.
 *   P4 no false floor: an answer that was NOT clipped must NOT claim to be a
 *                     floor. Without this, setting the flag unconditionally
 *                     would pass P2 and P3 while making the field mean
 *                     "something might have been clipped", i.e. a new
 *                     unreadable channel.
 *   P5 identity:      `exact + cascaded + deeper === total` for both directions
 *                     in every answer read here, before and after the fix. The
 *                     fix must not buy the flag by changing a count.
 *   P6 two reads:     the same call twice returns the same flag and the same
 *                     counters. A flag that moves between two identical reads
 *                     is not a declaration.
 *
 * HOW TO PROVE IT IS RED-CAPABLE (do not assert this — run it):
 *
 *   git stash push -- src/intelligence/graph/graph-engine.ts
 *   npx tsx validation/m14/probes/graph/totals-lower-bound-probe.mts --expect-fix=absent
 *   git stash pop
 *   npx tsx validation/m14/probes/graph/totals-lower-bound-probe.mts
 *
 * `--expect-fix=absent` INVERTS P2/P3 into "the flag must be FALSE", so the
 * pre-fix tree passes and the post-fix tree fails. That is what makes the
 * probe's verdict about the SOURCE and not about the machine: the same file
 * must produce opposite verdicts on the two trees.
 *
 * NO evidence artifact is written under validation/m14/results/ — that
 * directory belongs to the M14 evidence battery and script/m49/verify-evidence-identity.ts
 * maps every artifact in it to a producer. Pass `--out=FILE` to record a run.
 *
 * Read-only: opens the store through `graphTraversal`, which opens the index
 * `{ readonly: true }`. No indexing, no writes, no `dist/` rebuild.
 *
 * Usage:
 *   npx tsx validation/m14/probes/graph/totals-lower-bound-probe.mts
 *   npx tsx validation/m14/probes/graph/totals-lower-bound-probe.mts --expect-fix=absent
 *   npx tsx validation/m14/probes/graph/totals-lower-bound-probe.mts --out=/tmp/w22.json
 */
import * as fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, "..", "..", "..", "..")

// The transport cap must not be the bound under measurement. `boundedResult`
// cuts the data and appends its own `payload-byte-budget-exhausted` reason; if
// it fired here, the flags below would be about the transport, not about the
// site limit — the same "one field, two questions" trap this probe exists to
// close. Raised, and the `cappedQueries`/`edgeLimit` fields still declare the
// site bound under test.
process.env.BB_PAYLOAD_BUDGET_BYTES = process.env.BB_PAYLOAD_BUDGET_BYTES ?? "40000000"
process.env.BB_NO_AUTO_REFRESH = "1"

const argv = process.argv.slice(2)
/** Both forms: `--out FILE` (two tokens) and `--expect-fix=absent` (one token).
 *
 *  The one-token form MATTERS HERE. The first version of this helper only read
 *  `argv[i + 1]`, so `--expect-fix=absent` parsed as "present" and the
 *  RED-proof mirror silently ran the GREEN assertion — measured: the pre-fix
 *  tree reported `expect-fix=present ... FAIL` in BOTH modes, i.e. the switch
 *  that makes this probe RED-capable was a no-op that printed as if it had
 *  fired. A probe flag that cannot change the verdict is not a switch. */
const argOf = (f: string): string | undefined => {
  const inline = argv.find((a) => a.startsWith(f + "="))
  if (inline !== undefined) return inline.slice(f.length + 1)
  const i = argv.indexOf(f)
  return i >= 0 ? argv[i + 1] : undefined
}
const EXPECT_FIX = argOf("--expect-fix") ?? "present"
const OUT = argOf("--out")

const NARROW = 200
const WIDE = 5000
const MAX_EDGES = 5000

/** DEPTH 0 ONLY, callers. `UniversalSymbol` holds more stored callers than the
 *  narrow limit — asserted from the store below, not assumed. */
const CALLER_SYMBOL = { symbol: "UniversalSymbol", file: "src/ast/engine.ts" } as const
/** DEPTH 0 ONLY, callees. 342 stored callees, so a 200-site query clips. */
const CALLEE_SYMBOL = { symbol: "main", file: "validation/tools/bb_edit/work/probe-matrix.ts" } as const

type Check = { name: string; ok: boolean; detail: string }
const checks: Check[] = []
const check = (name: string, ok: boolean, detail: string) => {
  checks.push({ name, ok, detail })
}

type Summary = Record<string, any>

async function main() {
  const { getProjectId } = await import(path.join(ROOT, "src/cli/index.ts"))
  const { graphTraversal } = await import(path.join(ROOT, "src/intelligence/graph/graph-engine.ts"))
  const { BrainDatabase } = await import(path.join(ROOT, "src/brain/database.ts"))

  const projectPath = ROOT
  const projectId = getProjectId(projectPath) as any
  const ctx = { projectId, projectPath }

  const run = async (target: { symbol: string; file?: string }, direction: "callers" | "callees", edgeLimit: number) => {
    const result: any = await graphTraversal(projectId, target.symbol, {
      ...(target.file ? { rootFile: target.file } : {}),
      direction,
      maxDepth: 1,
      edgeLimit,
      maxEdges: MAX_EDGES,
    } as any)
    return { result, summary: (result.summary ?? {}) as Summary }
  }

  // ── the STORE's own depth-0 site count, independent of the engine ─────────
  //
  // THE ORACLE MUST COUNT THE POPULATION THE ENGINE COUNTS, or it measures a
  // different question — which is this campaign's defect class turned on the
  // instrument. Two ways the first version of this function got it wrong, both
  // measured on the reference index:
  //
  //   1. it counted `('calls','call')` only, while the engine's DEFAULT filter is
  //      all ten kinds: for `main` @ `validation/tools/bb_edit/work/probe-matrix.ts`
  //      that read 638 against the engine's 659 (measured 2026-12-03);
  //   2. it matched `s.name = ? AND f.relative_path = ?`, i.e. EVERY symbol with
  //      that name, while the engine resolves ONE root id and walks the owner
  //      cascade by id (`…:<Name>:` prefix). For `UniversalSymbol` the store
  //      holds two such symbols (`src/ast/engine.ts:462` and
  //      `src/ast/types.ts:246`) and the tool answered about one of them.
  //
  // So the oracle below resolves the SAME root id the tool resolves (by name +
  // file, gravity-ordered tie-break), takes its owner-cascade id list, and
  // counts against those ids — then applies the same visibility rule each arm
  // applies: a caller needs a resolvable SOURCE symbol, a callee needs either a
  // resolvable TARGET symbol or the UNRESOLVED arm (`target_symbol_id IS NULL`
  // with `target_external`). The identity `exact + cascaded + deeper` is then
  // pinned by the tool's own WIDE read, not by this query alone.
  const raw: any = await BrainDatabase.getRawInstance(projectId, { readonly: true })

  /** Mirrors the engine's `DEFAULT_REL_TYPES` by reading it from the engine's
   *  own answer (`relationshipTypesUsed`) rather than keeping a second copy that
   *  can drift — a copy is how the scope echo went stale once already. */
  const kindsOf = async (target: { symbol: string; file: string }): Promise<string[]> => {
    const probe: any = await graphTraversal(projectId, target.symbol, {
      rootFile: target.file,
      direction: "callers",
      maxDepth: 1,
      edgeLimit: 1,
      maxEdges: MAX_EDGES,
    } as any)
    return ((probe.summary as Summary)?.relationshipTypesUsed as string[] | undefined) ?? []
  }

  /** The root id the tool resolves, read back from its own answer. The shape is
   *  `{ root, callers, callees, nodes, provenance, summary }` — `root` is a SIBLING
   *  of `summary`, not a field of `data`. Read the real shape: an oracle that
   *  guesses the payload shape is measuring its own guess. */
  const rootIdOf = async (target: { symbol: string; file: string }): Promise<string> => {
    const probe: any = await graphTraversal(projectId, target.symbol, {
      rootFile: target.file,
      direction: "callers",
      maxDepth: 1,
      edgeLimit: 1,
      maxEdges: MAX_EDGES,
    } as any)
    const id = probe?.root?.id
    if (typeof id !== "string" || id.length === 0) throw new Error(`could not read the resolved root id for ${target.symbol}`)
    return id
  }

  /** The owner cascade as ids, from the store: this symbol plus every symbol
   *  whose `owner_symbol_id` carries its `…:<Name>:` prefix. */
  const cascadeIdsFromStore = (rootId: string): string[] => {
    const prefix = rootId.includes(":") ? rootId.slice(0, rootId.lastIndexOf(":") + 1) : ""
    const members = prefix
      ? (raw
          .prepare(
            `SELECT id FROM brain_symbol WHERE project_id = ? AND owner_symbol_id >= ? AND owner_symbol_id < ?`,
          )
          .all(projectId, prefix, prefix + ";") as Array<{ id: string }>)
      : []
    return [rootId, ...members.map((m) => m.id)]
  }

  const countAgainst = (ids: string[], kinds: string[], dir: "callers" | "callees"): number => {
    const idPh = ids.map(() => "?").join(",")
    const kindPh = kinds.map(() => "?").join(",")
    const sql =
      dir === "callers"
        ? `SELECT COUNT(*) n FROM brain_relationship r
           JOIN brain_symbol s ON s.id = r.source_symbol_id AND s.project_id = r.project_id
           JOIN brain_file f ON f.id = s.file_id
           WHERE r.project_id = ? AND r.relationship_type IN (${kindPh}) AND r.target_symbol_id IN (${idPh})`
        : `SELECT COUNT(*) n FROM brain_relationship r
           WHERE r.project_id = ? AND r.relationship_type IN (${kindPh}) AND r.source_symbol_id IN (${idPh})
             AND (r.target_symbol_id IS NOT NULL OR (r.target_symbol_id IS NULL AND r.target_external IS NOT NULL))`
    const row = raw.prepare(sql).get(projectId, ...kinds, ...ids) as any
    return Number(row?.n ?? 0)
  }

  const callerRoot = await rootIdOf(CALLER_SYMBOL)
  const calleeRoot = await rootIdOf(CALLEE_SYMBOL)
  const callerKinds = await kindsOf(CALLER_SYMBOL)
  const calleeKinds = await kindsOf(CALLEE_SYMBOL)
  const storedCallers = countAgainst(cascadeIdsFromStore(callerRoot), callerKinds, "callers")
  const storedCallees = countAgainst(cascadeIdsFromStore(calleeRoot), calleeKinds, "callees")

  // ── P1: the fixture must actually exceed the narrow limit ────────────────
  check(
    "P1 fixture: the caller symbol has more stored sites than the narrow limit",
    storedCallers > NARROW,
    `stored=${storedCallers} narrow=${NARROW}`,
  )
  check(
    "P1 fixture: the callee symbol has more stored sites than the narrow limit",
    storedCallees > NARROW,
    `stored=${storedCallees} narrow=${NARROW}`,
  )

  // ── read both limits, twice, both directions ──────────────────────────────
  const callerNarrow1 = await run(CALLER_SYMBOL, "callers", NARROW)
  const callerNarrow2 = await run(CALLER_SYMBOL, "callers", NARROW)
  const callerWide = await run(CALLER_SYMBOL, "callers", WIDE)
  const calleeNarrow1 = await run(CALLEE_SYMBOL, "callees", NARROW)
  const calleeNarrow2 = await run(CALLEE_SYMBOL, "callees", NARROW)
  const calleeWide = await run(CALLEE_SYMBOL, "callees", WIDE)

  const n = (m: Summary, k: string) => (typeof m[k] === "number" ? (m[k] as number) : null)

  // The clip is real, measured against the WIDE read rather than asserted.
  const callerClipped = n(callerNarrow1.summary, "exactCallers") === NARROW && (n(callerWide.summary, "exactCallers") ?? 0) > NARROW
  const calleeClipped = n(calleeNarrow1.summary, "exactCallees") === NARROW && (n(calleeWide.summary, "exactCallees") ?? 0) > NARROW
  check(
    "P1 clip: raising edgeLimit changes the caller counter (the query was clipped, not merely full)",
    callerClipped,
    `exact@${NARROW}=${n(callerNarrow1.summary, "exactCallers")} exact@${WIDE}=${n(callerWide.summary, "exactCallers")}`,
  )
  check(
    "P1 clip: raising edgeLimit changes the callee counter",
    calleeClipped,
    `exact@${NARROW}=${n(calleeNarrow1.summary, "exactCallees")} exact@${WIDE}=${n(calleeWide.summary, "exactCallees")}`,
  )

  const wantFloor = EXPECT_FIX !== "absent"
  const verdict = (ok: boolean) => (wantFloor ? ok : !ok)

  // ── P2 / P3: a clipped count MUST be labelled a floor ────────────────────
  check(
    `P2 callers: a site-limit-clipped counter is labelled a lower bound (expect-fix=${EXPECT_FIX})`,
    verdict(callerNarrow1.summary.totalsAreLowerBounds === true),
    `totalsAreLowerBounds=${callerNarrow1.summary.totalsAreLowerBounds} truncated=${callerNarrow1.summary.truncated} reasons=${JSON.stringify(callerNarrow1.summary.truncationReasons)}`,
  )
  check(
    `P3 callees: a site-limit-clipped counter is labelled a lower bound (expect-fix=${EXPECT_FIX})`,
    verdict(calleeNarrow1.summary.totalsAreLowerBounds === true),
    `totalsAreLowerBounds=${calleeNarrow1.summary.totalsAreLowerBounds} truncated=${calleeNarrow1.summary.truncated} reasons=${JSON.stringify(calleeNarrow1.summary.truncationReasons)}`,
  )

  // ── P4: an UNCLIPPED answer must not claim to be a floor ────────────────
  // The wide reads return every site, so nothing was dropped and the flag must
  // stay false. This is the negative control: a fix that sets the flag
  // unconditionally passes P2/P3 and must fail here.
  const wideCallerClipped = n(callerWide.summary, "callersIfUncapped") !== null || n(callerWide.summary, "cappedQueries") !== 0
  const wideCalleeClipped = n(calleeWide.summary, "calleesIfUncapped") !== null || n(calleeWide.summary, "cappedQueries") !== 0
  check(
    "P4 no false floor: the caller answer that dropped no site does not claim to be a floor",
    wideCallerClipped || callerWide.summary.totalsAreLowerBounds === false,
    `siteCapFired=${wideCallerClipped} totalsAreLowerBounds=${callerWide.summary.totalsAreLowerBounds} reasons=${JSON.stringify(callerWide.summary.truncationReasons)}`,
  )
  check(
    "P4 no false floor: the callee answer that dropped no site does not claim to be a floor",
    wideCalleeClipped || calleeWide.summary.totalsAreLowerBounds === false,
    `siteCapFired=${wideCalleeClipped} totalsAreLowerBounds=${calleeWide.summary.totalsAreLowerBounds} reasons=${JSON.stringify(calleeWide.summary.truncationReasons)}`,
  )

  // ── P5: the identity must still hold on every read ──────────────────────
  // exact + cascaded + deeper === total, checked from the payload alone, for
  // both directions of every answer above. The fix must not buy the flag by
  // changing a count.
  const identityOk = (s: Summary, dir: "callers" | "callees"): boolean => {
    const exact = n(s, dir === "callers" ? "exactCallers" : "exactCallees") ?? 0
    const casc = n(s, dir === "callers" ? "cascadedCallers" : "cascadedCallees") ?? 0
    const deep = n(s, dir === "callers" ? "deeperCallers" : "deeperCallees") ?? 0
    const total = n(s, dir === "callers" ? "totalCallers" : "totalCallees")
    return total !== null && exact + casc + deep === total
  }
  const reads: Array<[string, Summary]> = [
    [`callers@${NARROW} (read 1)`, callerNarrow1.summary],
    [`callers@${NARROW} (read 2)`, callerNarrow2.summary],
    [`callers@${WIDE}`, callerWide.summary],
    [`callees@${NARROW} (read 1)`, calleeNarrow1.summary],
    [`callees@${NARROW} (read 2)`, calleeNarrow2.summary],
    [`callees@${WIDE}`, calleeWide.summary],
  ]
  for (const [label, summary] of reads) {
    const dir = label.startsWith("callers") ? "callers" : "callees"
    const parts = `${n(summary, dir === "callers" ? "exactCallers" : "exactCallees")}+${n(summary, dir === "callers" ? "cascadedCallers" : "cascadedCallees")}+${n(summary, dir === "callers" ? "deeperCallers" : "deeperCallees")}`
    check(
      `P5 identity: exact + cascaded + deeper === total [${label}]`,
      identityOk(summary, dir),
      `${parts} vs total=${n(summary, dir === "callers" ? "totalCallers" : "totalCallees")}`,
    )
  }

  // ── P6: two identical reads agree ────────────────────────────────────────
  const same = (a: Summary, b: Summary, keys: string[]): boolean => keys.every((k) => a[k] === b[k])
  const keys = ["exactCallers", "cascadedCallers", "deeperCallers", "totalCallers", "totalsAreLowerBounds", "truncated"]
  const ckeys = ["exactCallees", "cascadedCallees", "deeperCallees", "totalCallees", "totalsAreLowerBounds", "truncated"]
  check(
    "P6 determinism: two identical caller reads agree on every counter and the flag",
    same(callerNarrow1.summary, callerNarrow2.summary, keys),
    JSON.stringify(keys.map((k) => [k, callerNarrow1.summary[k], callerNarrow2.summary[k]])),
  )
  check(
    "P6 determinism: two identical callee reads agree on every counter and the flag",
    same(calleeNarrow1.summary, calleeNarrow2.summary, ckeys),
    JSON.stringify(ckeys.map((k) => [k, calleeNarrow1.summary[k], calleeNarrow2.summary[k]])),
  )

  // ── report ───────────────────────────────────────────────────────────────
  for (const c of checks) console.log(`${c.ok ? "ok  " : "FAIL"}  ${c.name} — ${c.detail}`)
  const failures = checks.filter((c) => !c.ok)
  const record = {
    probe: "W22 — totalsAreLowerBounds must be true when edgeLimit clipped a count",
    expectFix: EXPECT_FIX,
    at: new Date().toISOString(),
    projectId,
    narrow: NARROW,
    wide: WIDE,
    fixture: { storedCallers, storedCallees },
    reads: Object.fromEntries(reads),
    checks,
    status: failures.length === 0 ? "PASS" : "FAIL",
  }
  if (OUT) {
    fs.mkdirSync(path.dirname(OUT), { recursive: true })
    fs.writeFileSync(OUT, JSON.stringify(record, null, 2))
    console.log(`\nwrote ${OUT}`)
  }
  console.log(`\nW22 probe (expect-fix=${EXPECT_FIX}): ${checks.length - failures.length}/${checks.length} checks passed — ${record.status}`)
  if (failures.length > 0) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(2)
})
