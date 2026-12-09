// Author: Muhammad Ishaq Khan
// WHAT THIS FILE IS — the GRPH-007 prover: does `bb_graph` declare that a bare
//   name resolved to ONE of N stored copies, and does it say what the other
//   copies would have contributed?
// WHICH TOOL IT SERVES — bb_graph (read).
// WHY IT IS SHAPED THIS WAY — GRPH-007 is not a wrong number, it is a MISSING
//   SCOPE: `{symbol:"dispose"}` resolved to one of 222 stored `dispose`s and
//   answered "totalCallers: 242" with nothing saying the answer was one copy.
//   So the prover asserts the DECLARATION on the TOOL's payload (not the
//   engine's), not the count: `rootMatch.nameMatches` must equal the store's
//   own `COUNT(*) WHERE name = ?`, `scope.aggregation` must name the rule that
//   produced the edge set, and the `file` option must move the answer.
//
//   It drives the same call sequence src/mcp/server.ts performs (validate, then
//   the registered handler) so a declaration that exists in the engine but
//   never reaches the payload FAILS — the row is about what a caller receives.
//
// Run: BB_DATA_DIR=… GRPH_PROJECT_DIR=<indexed dir> npx tsx \
//        validation/tools/bb_graph/audit/work-grph007.ts
//   Exit 0 = every assertion holds (GREEN). Exit 1 = at least one contradicts.
import { getProjectId } from "../../../../src/util/project-id"
import { BrainDatabase } from "../../../../src/brain/database"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../../../src/mcp/tool-registry"
import { validateToolArguments } from "../../../../src/mcp/tool-validation"

const PROJECT_DIR = process.env.GRPH_PROJECT_DIR ?? process.cwd()
const SYMBOL = process.env.GRPH_SYMBOL ?? "dispose"
const DESCRIPTOR = PUBLIC_TOOL_DESCRIPTORS.find((t) => t.name === "bb_graph")
const handlers = createToolHandlers() as unknown as Record<
  string,
  (args: Record<string, unknown>, ctx: unknown) => Promise<any>
>

/** The exact call sequence src/mcp/server.ts performs, minus the stdio frame. */
async function door(args: Record<string, unknown>): Promise<any> {
  const ctx = { projectPath: PROJECT_DIR, projectId: getProjectId(PROJECT_DIR) }
  const validated = validateToolArguments(DESCRIPTOR!, args)
  const result = await handlers["bb_graph"]!(validated, ctx)
  const text = String(result?.content?.[0]?.text ?? "")
  if (result?.isError) throw new Error(`bb_graph error: ${text}`)
  return JSON.parse(text)
}
const ref = (j: any) => j?.summary?.rootMatch ?? j?.data?.rootMatch ?? null

function check(rows: Array<{ assertion: string; ok: boolean; detail: unknown }>): number {
  let bad = 0
  for (const r of rows) {
    if (!r.ok) bad++
    console.log(`${r.ok ? "ok  " : "FAIL"} ${r.assertion} :: ${JSON.stringify(r.detail)}`)
  }
  console.log(`\ncontradicting: ${bad}`)
  return bad
}

async function main(): Promise<number> {
  const projectId = getProjectId(PROJECT_DIR) as any
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const truth = (
    raw
      .prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ? AND name = ?")
      .get(projectId, SYMBOL) as any
  ).c as number
  console.log(`project: ${PROJECT_DIR} (${projectId})\nsymbol: ${SYMBOL}\nstore says nameMatches = ${truth}\n`)

  const rows: Array<{ assertion: string; ok: boolean; detail: unknown }> = []

  // ── 1. the declaration exists on the PAYLOAD at all ──────────────────────
  const plain = await door({ symbol: SYMBOL, direction: "callers" })
  const summary = plain.summary
  const rm = ref(plain)
  rows.push({
    assertion: "summary.rootMatch is emitted (GRPH-007: absent before the fix)",
    ok: rm !== null && rm !== undefined,
    detail: rm,
  })
  rows.push({
    assertion: "rootMatch.nameMatches equals the store's COUNT(*) for the name",
    ok: rm?.nameMatches === truth,
    detail: { declared: rm?.nameMatches ?? null, measured: truth },
  })
  rows.push({
    assertion: "rootMatch names the requested name and the step that resolved it",
    ok: rm?.requested === SYMBOL && typeof rm?.via === "string",
    detail: rm ?? null,
  })
  rows.push({
    assertion: "rootMatch names the copy that was PICKED, so the answer is auditable",
    ok: typeof rm?.picked?.id === "string" && rm?.picked?.id === plain.data.root.id,
    detail: rm?.picked ?? null,
  })

  // ── 2. the aggregation rule is declared ──────────────────────────────────
  rows.push({
    assertion: "summary.scope.aggregation declares the rule that produced the edge set",
    ok: summary?.scope?.aggregation === "single-copy",
    detail: summary?.scope?.aggregation ?? null,
  })
  rows.push({
    assertion: "an ambiguous name is DECLARED ambiguous (scope.ambiguousCrossCopies)",
    ok: truth <= 1 || summary?.scope?.ambiguousCrossCopies === true,
    detail: { nameMatches: truth, declared: summary?.scope?.ambiguousCrossCopies ?? null },
  })

  // ── 3. the denominator: what the OTHER copies hold, measured ─────────────
  const cc = summary?.crossCopy
  rows.push({
    assertion: "crossCopy publishes the total across copies beside the picked copy's",
    ok:
      cc !== null &&
      cc !== undefined &&
      typeof cc.callersAcrossCopies === "number" &&
      typeof cc.pickedCallers === "number",
    detail: cc ?? null,
  })
  // The two numbers must come from ONE rule. `pickedCallers` is a depth-0 store
  // count over the SEARCHED kinds; the traversal's `totalCallers` is a depth-0..N
  // walk bounded by budgets. They are allowed to differ (and the answer says
  // what each is) — but the picked copy's own count can never EXCEED the total
  // across copies, or one of the two is not a count of the same population.
  rows.push({
    assertion: "pickedCallers is within the across-copies total (comparable basis)",
    ok: typeof cc?.pickedCallers === "number" && cc.pickedCallers <= cc.callersAcrossCopies,
    detail: { picked: cc?.pickedCallers ?? null, across: cc?.callersAcrossCopies ?? null },
  })
  rows.push({
    assertion: "every copy of the name was measured (no silent cap at this size)",
    ok: cc?.copiesMeasured === truth && cc?.copiesMeasuredCapped === false,
    detail: { measured: cc?.copiesMeasured ?? null, true: truth, capped: cc?.copiesMeasuredCapped ?? null },
  })

  // ── 4. the file option moves the answer to the named copy ───────────────
  const copies = raw
    .prepare(
      `SELECT s.id, f.relative_path AS file, s.line_start AS line
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND s.name = ? ORDER BY f.relative_path ASC, s.line_start ASC LIMIT 12`,
    )
    .all(projectId, SYMBOL) as Array<{ id: string; file: string; line: number }>
  const other = copies.find((c) => c.id !== plain.data.root.id)
  if (other) {
    const scoped = await door({ symbol: SYMBOL, direction: "callers", file: other.file })
    const srm = ref(scoped)
    rows.push({
      assertion: "the `file` option resolves to the copy in that file (not the gravity winner)",
      ok: scoped.data.root.id === other.id,
      detail: { file: other.file, want: other.id, got: scoped.data.root.id, gravityWinner: plain.data.root.id },
    })
    rows.push({
      assertion: "a file-scoped answer declares the REQUEST made the choice, and still counts the ambiguity",
      ok: srm?.disambiguatedBy === "file" && srm?.nameMatches === truth,
      detail: srm ?? null,
    })
  } else {
    rows.push({ assertion: "a second copy of the name exists to test `file` against", ok: false, detail: { copies: copies.length } })
  }

  // ── 5. a name with ONE copy stays quiet ─────────────────────────────────
  // The declaration must not cry wolf on every answer.
  const unique = (
    raw
      .prepare(
        `SELECT s.name FROM brain_symbol s JOIN brain_relationship r ON r.target_symbol_id = s.id
          WHERE s.project_id = ? AND r.relationship_type = 'calls'
          GROUP BY s.name HAVING COUNT(DISTINCT s.id) = 1 AND COUNT(r.id) > 2 LIMIT 1`,
      )
      .get(projectId) as any
  )?.name
  if (unique) {
    const u = await door({ symbol: unique, direction: "callers" })
    const urm = ref(u)
    rows.push({
      assertion: "a name with ONE stored copy declares nameMatches=1, no ambiguity, no cross-copy claim",
      ok:
        urm?.nameMatches === 1 &&
        u.summary?.scope?.ambiguousCrossCopies === false &&
        urm?.disambiguatedBy === null,
      detail: { symbol: unique, rootMatch: urm, scope: u.summary?.scope },
    })
  }

  return check(rows)
}

main()
  .then((bad) => process.exit(bad === 0 ? 0 : 1))
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
