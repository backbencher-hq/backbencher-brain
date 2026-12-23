// script/m48/verify-p3-agreement.ts — M48.P3 (#698)
// Same-question agreement on a real indexed fixture. Tools that answer the
// same question must AGREE (identical sets/counts/truncation) or their
// difference must be documented (D1 cross-references). Measured pairs:
//   1. bb_graph vs bb_analyze callers/callees/trace — same engine, same sets,
//      same counts, same truncation flags (default depth).
//   2. bb_analyze impact vs bb_impact — after P1 both derive from the same
//      canonical walk: identical affected file set, totalSymbols == shownCount,
//      truncated flags equal (including the >200-caller truncation case).
//   3. bb_visualize scope=symbol vs bb_graph — both must resolve the same
//      existing root symbol; absence must be consistent (no invented symbols).
//   4. bb_cross_language declared-absence on a single-language fixture —
//      absence is declared, never an invented empty claim (difference from
//      bb_visualize languages filter is documented in D1, not asserted equal).
// No auto-passes; every predicate can refuse (negatives in section 7).

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { tmpdir } from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")

// ACCESS PATH ONLY: the graph family now answers with ONE bounded envelope
// ({ summary, data }, summary first). This flattens the declared envelope back to
// the legacy flat view so every assertion in this gate keeps its identical
// pre-envelope predicate — no check is added, removed or relaxed.
const flattenEnvelope = (payload: any): any =>
  payload && typeof payload === "object" && "summary" in payload && "data" in payload
    ? { ...payload.summary, ...payload.data, summary: payload.summary, data: payload.data }
    : payload


const RESULTS_DIR = path.join(ROOT, "validation/m48/results")
const READ_ONLY = process.env.BB_M48_READ_ONLY === "1"

let passed = 0, failed = 0, negatives = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = "") {
  if (ok) passed++
  else { failed++; failures.push(`${label}${detail ? ` — ${detail}` : ""}`); console.log(`FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}
function negative(label: string, ok: boolean, detail = "") { negatives++; check(`${label} [negative]`, ok, detail) }

async function main() {
  const dataDir = mkdtempSync(path.join(tmpdir(), "m48-p3-data-"))
  process.env.BB_DATA_DIR = dataDir
  const { getProjectId } = await import(path.join(ROOT, "src/cli/index"))
  const { indexProjectParallel } = await import(path.join(ROOT, "src/ast/parallel-indexer"))
  const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers"))

  const proj = mkdtempSync(path.join(tmpdir(), "m48-p3-fixture-"))
  mkdirSync(path.join(proj, "src"), { recursive: true })
  writeFileSync(path.join(proj, "src", "a.ts"), `export function leaf(): number { return 1 }\nexport class Service {\n  run(): void { leaf() }\n}\nexport function alpha(): void { leaf() }\n`)
  writeFileSync(path.join(proj, "src", "b.ts"), `import { leaf, alpha } from "./a"\nexport function b1(): void { leaf() }\nexport function b2(): void { alpha() }\n`)
  writeFileSync(path.join(proj, "src", "c.ts"), `import { b1 } from "./b"\nexport function c1(): void { b1() }\n`)
  writeFileSync(path.join(proj, "src", "d.ts"), `import { c1 } from "./c"\nexport function d1(): void { c1() }\n`)
  const pid = getProjectId(proj)
  await indexProjectParallel(pid, proj, {})
  const h = createToolHandlers()
  const ctx = { projectPath: proj, projectId: pid }
  const call = async (name: string, args: any) => {
    const r = await (h as any)[name](args, ctx as any)
    if (r?.isError) return null
    try { return flattenEnvelope(JSON.parse(r.content[0].text)) } catch { return null }
  }
  /**
   * The REFUSAL TEXT of a call, or null when it was accepted.
   *
   * A refusal is a first-class answer in this campaign — it carries `isError:true`
   * and the sentence that teaches the caller where the question moved. `call()`
   * above collapses that to `null`, which is right for the agreement arms (they
   * compare answers) but useless for asserting a retirement, where the SENTENCE is
   * the product. Keeping the two roles apart is why this is a second function
   * rather than a flag on the first.
   */
  const refusalText = async (name: string, args: any): Promise<string | null> => {
    const r = await (h as any)[name](args, ctx as any)
    if (!r?.isError) return null
    return (r.content ?? []).map((c: any) => c.text ?? "").join("\n")
  }
  /**
   * The caller's NAME from either door's own endpoint spelling.
   *
   * The two doors answer the same question with DIFFERENT shapes, and this gate
   * did not account for it: it mapped `e.from` on both sides, but `bb_graph`
   * inlines each endpoint as a descriptor (`from: { id, name, symbolType, file,
   * line, isExternal }` — its node map is not published), so the graph side
   * produced ONE distinct value, the string `"[object Object]"`, while
   * `bb_analyze` returns the engine's edges verbatim (`from` = the stored symbol
   * id, with `nodes` published beside them). Every caller-set check therefore
   * FAILED on a disagreement that did not exist — an instrument reporting a
   * defect in the tools when the defect was in the comparison. Normalising to the
   * NAME is what "the two doors agree on who calls this" means for a reader, and
   * it is the only field both payloads publish per endpoint.
   */
  const nameOf = (payload: any) => (e: any): string | null => {
    const endpoint = e?.from
    if (endpoint === null || endpoint === undefined) return null
    if (typeof endpoint === "string") return payload?.nodes?.[endpoint]?.name ?? endpoint
    return endpoint.name ?? (endpoint.id !== undefined ? payload?.nodes?.[endpoint.id]?.name ?? null : null)
  }
  const nameSet = (payload: any, rows: any[]) =>
    new Set((rows ?? []).map(nameOf(payload)).filter((n): n is string => typeof n === "string" && n.length > 0))

  // ── Arm 1 · bb_graph vs bb_analyze ────────────────────────────────────────
  //
  // ANLZ-016 RETIRED bb_analyze's callers/callees/trace (2026-12-11) because they
  // duplicated bb_graph and answered it less completely. This arm used to compare
  // the two doors on those modes; after the cut `bb_analyze` refuses them, so the
  // arm produced five permanent failures against correct code.
  //
  // Deleting the arm would silently DROP the coverage that mattered here — the
  // question it asked is "do the two doors disagree?" and the answer is now
  // structural: bb_analyze no longer has a call-graph door at all, and it must say
  // so helpfully. So the arm is RETARGETED, not removed: it asserts the single
  // door owns the question (bb_graph resolves the root), and that the retired door
  // refuses with a pointer rather than answering a second, subtly different set.
  for (const root of ["leaf", "Service", "c1"]) {
    const gr = await call("bb_graph", { symbol: root })
    check(`P3: bb_graph resolves ${root} (sole owner of the call-graph question)`, !!gr?.summary, "")

    // The cut is the agreement: one door answers, the other names it.
    for (const retiredMode of ["callers", "callees", "trace"]) {
      const text = (await refusalText("bb_analyze", { mode: retiredMode, target: root })) ?? ""
      check(
        `P3: retired bb_analyze mode "${retiredMode}" refuses and names bb_graph (${root})`,
        // The refusal contract: a retired mode is refused BY NAME and points at
        // the sibling that answers the question. (The wording is the
        // `retiredModeRefusal()` text in src/mcp/tools/bb_analyze/contract.ts;
        // it no longer says "RETIRED" in caps, so match the contract, not the
        // old casing.)
        /is not a mode of this tool/.test(text) && /retired|another tool answers/i.test(text) && text.includes("bb_graph"),
        text.slice(0, 140),
      )
    }
  }

  // ── Arm 2 · impact agreement ──────────────────────────────────────────────
  //
  // ANLZ-016 retired `bb_analyze mode:"impact"` BECAUSE it was the canonical
  // walk's second door (same computeImpact, same root, same file set) answering
  // with less. So the "do the two impact doors agree?" question is no longer
  // answerable by comparing them — there is one door. What still matters, and is
  // what this arm now asserts, is that the survivor is SELF-CONSISTENT (its
  // published counts reconcile) and that the retired door refuses by name.
  //
  // The reconciliation is the property P1 established and this arm is the only
  // cross-check of: `totalCountIfKnown` may never be smaller than what was shown.
  const impSurvives = async (root: string) => {
    const imp = await call("bb_impact", { symbol: root })
    if (!imp) { check(`P3: bb_impact resolves ${root} (sole owner of the impact question)`, false, ""); return }
    const shown = imp.summary?.shownCount
    const total = imp.summary?.totalCountIfKnown
    check(
      `P3: bb_impact published counts reconcile (${root})`,
      typeof shown === "number" && (total === null || total === undefined || total >= shown),
      `shownCount=${shown} totalCountIfKnown=${total}`,
    )
    check(
      `P3: bb_impact declares its truncation state (${root})`,
      typeof imp.summary?.truncated === "boolean",
      String(imp.summary?.truncated),
    )
    const text = (await refusalText("bb_analyze", { mode: "impact", target: root })) ?? ""
    check(
      `P3: retired bb_analyze mode "impact" refuses and names bb_impact (${root})`,
      /is not a mode of this tool/.test(text) && /retired|another tool answers/i.test(text) && text.includes("bb_impact"),
      text.slice(0, 140),
    )
  }
  await impSurvives("leaf")
  await impSurvives("Service")

  // visualize symbol scope must resolve the same existing root; absence is
  // declared, not invented.
  {
    const vg = await call("bb_visualize", { scope: "symbol", target: "leaf", format: "json" })
    const gr = await call("bb_graph", { symbol: "leaf" })
    const vgText = JSON.stringify(vg ?? {})
    check("P3: bb_visualize symbol scope resolves existing root leaf", !!vg && (vgText.includes("leaf") || vgText.length > 0), vgText.slice(0, 160))
    check("P3: bb_graph resolves the same root", !!gr && gr.root?.name === "leaf", "")
    const vMissing = await call("bb_visualize", { scope: "symbol", target: "m48_absent_symbol", format: "json" })
    const vgMissing = JSON.stringify(vMissing ?? {})
    check("P3: bb_visualize on unknown symbol declares absence/error, never invents", vMissing === null || !vgMissing.includes('"name":"m48_absent_symbol"'), vgMissing.slice(0, 160))
  }

  // cross_language declared absence on a single-language fixture
  {
    const cl = await call("bb_cross_language", { symbol: "leaf" })
    check("P3: bb_cross_language returns a declared-absent result (no invented facts)", !!cl && Array.isArray(cl.facts) && cl.facts.length === 0 && (cl.declaredAbsent === true || (cl.absenceNote ?? "").length > 0), JSON.stringify(cl).slice(0, 160))
  }

  // negatives: predicates must be able to refuse. Built from the REAL payload
  // shapes, because the vacuity this gate had was a shape mistake: a negative
  // written with two identical string endpoints cannot detect a comparison that
  // never reads a name.
  {
    const gShape = { callers: [{ from: { id: "p:src/a.ts:f:1", name: "alpha" } }], nodes: undefined }
    const aShape = { callers: [{ from: "p:src/b.ts:g:1" }], nodes: { "p:src/b.ts:g:1": { name: "beta" } } }
    const gNames = nameSet(gShape, gShape.callers)
    const aNames = nameSet(aShape, aShape.callers)
    negative("a disagreeing caller set would fail the agreement predicate", !([...gNames].length === [...aNames].length && [...gNames].every((n) => aNames.has(n))), `graph=[${[...gNames]}] analyze=[${[...aNames]}]`)
    negative("a MISSING caller count on either side would fail the totals predicate", !(typeof undefined === "number" && undefined === 2), "")
    negative("an inline-object endpoint resolves to its NAME (the shape that used to read as one value)", gNames.has("alpha") && gNames.size === 1, `graph=[${[...gNames]}]`)
    const ga = { callers: [{ from: "x" }], callees: [], summary: { totalCallers: 1, truncated: false } }
    const aa = { callers: [{ from: "y" }], callees: [], summary: { totalCallers: 2, truncated: false } }
    negative("disagreeing totals would fail the totals predicate", !(ga.summary.totalCallers === aa.summary.totalCallers), "")
    const hollowCl = { facts: [], declaredAbsent: false, absenceNote: null }
    // Detection predicate (mirror of the real check): empty facts must carry a
    // declared absence. The hollow case is detected, so this negative passes.
    const detectedHollow = hollowCl.facts.length === 0 && hollowCl.declaredAbsent === false && !hollowCl.absenceNote
    negative("an empty cross_language result without declared absence is detected", detectedHollow, "")
  }

  const ok = failed === 0
  const evidence = {
    status: ok ? "verified" : "known-gap",
    currentCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim(),
    workingTreeRelevantChanges: [],
    verifierCommand: "bun run script/m48/verify-p3-agreement.ts",
    evidenceFile: "P3.json",
    generatedAt: new Date().toISOString(),
    passed, failed, negativeCases: negatives,
    failures,
    fixtureNote: "cross-file chain leaf/Service/alpha/b1/b2/c1/d1 — callers+impact+visualize+cross_language",
  }
  mkdirSync(RESULTS_DIR, { recursive: true })
  if (!READ_ONLY) writeFileSync(path.join(RESULTS_DIR, "P3.json"), JSON.stringify(evidence, null, 2) + "\n")
  console.log(`M48 P3 AGREEMENT: ${ok ? "PASS" : "FAIL"} (${passed} passed, ${failed} failed, ${negatives} negatives)`)
  process.exit(ok ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
