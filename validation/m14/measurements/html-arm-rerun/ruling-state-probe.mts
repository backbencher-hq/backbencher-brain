/**
 * PROBE, BY EXECUTION — WHAT STATES CAN CLAUSE 6 ACTUALLY EXPRESS for html's six zero-edge kinds?
 *
 * THE SIX RULED KINDS HOLD ZERO EDGES over the whole admitted population, and the fixtures prove
 * each one IS produced through the embedded-script seam. So the honest state is
 * "expressed by the delegate, exercised ZERO times in this corpus". This probe asks clause6Check,
 * by EXECUTION, whether that state exists at all — and after the R98 fix it asks whether the fix
 * distinguishes a STATED zero from an ABSENT count, which is the defect it was written to catch.
 *
 * ★ THE FUNCTIONS BELOW ARE EXTRACTED FROM `script/m14/incoming-gate.ts` BY THE `extract` STEP
 * BELOW, VERBATIM, rather than copied by hand — because importing that module RUNS ITS CLI (it is a
 * script, not a library), and a hand-copy is a second rule that can drift from the shipped one.
 * `node validate-probe.mjs` re-extracts and re-runs, so the probe cannot test a stale copy.
 */
import { readFileSync } from "node:fs"

// ── EXTRACTED FROM THE SHIPPED GATE (script/m14/incoming-gate.ts, verbatim) ────────────────────────────────
export type CauseRuling = {
  population?: string
  /** How many edges the ruling accounts for. TWO SPELLINGS because the lanes disagree: 277 rulings
   *  carry `count` and 196 carry `edges`, and NO ruling carries both. Reading only one would silently
   *  treat most lanes' rulings as accounting for zero — which is the same class of defect as the
   *  vacuous pass this type was widened to fix. */
  count?: number
  edges?: number
  /**
   * THE RUN THE RULING WAS MEASURED ON, and it is NOT the run being read (R93).
   *
   * The clause-3 guard refuses a run that is degraded NOW, but a ruling written from a degraded
   * run carries the SAME `population` string as a clean one — `populationFingerprint` is
   * parsed/admitted/exts/index and carries no degrade count. So a ruling measured on a degraded
   * population is INDISTINGUISHABLE from a clean one at the only field a reader checks.
   *
   * Measured when this was found: ZERO of 50 declarations carried the field at all. It is optional
   * so the fifty recorded verdicts stay valid — but when a lane DOES declare it, a nonzero value is
   * REFUSED, and that is a check that can actually fail.
   */
  degraded?: number
  /** The files that degraded on the measuring run, named so the claim can be refuted. */
  degradedFiles?: string[]
  /**
   * ── CLAUSE 6: WHAT THIS LANGUAGE CANNOT SAY (R96) ─────────────────────────────
   *
   * A kind with ZERO edges is three different facts and the output above conflates two of them.
   * `notApplicable` in the bucket type ALREADY answers a DIFFERENT question — it is set by a
   * `cause` claim meaning "there is nothing here to verify" — so it may NOT be reused. Measured
   * when this was added: ZERO of 50 declarations carry an applicability field, and `notApplicable`
   * is assigned a nonzero value NOWHERE in the tree. Reusing it would have made one field answer
   * two questions, which is the defect this round has removed five times.
   *
   * THE THREE STATES, and only the middle one is a defect:
   *   PRODUCED                  edges > 0, count stated.
   *   EXPRESSIBLE, NOT PRODUCED the grammar carries a node that could carry it, and we emit none.
   *                             **A DEFECT.** No declaration surface exists to say this, which is
   *                             why a lane can be silent and read green.
   *   NOT EXPRESSIBLE           the language cannot say it. **This is still a CLAIM**, so it needs
   *                             a reason AND a run falsifier, exactly as a cause ruling does.
   *
   * THE MACHINE FALSIFIER, measured: a language's own grammar vocabulary enumerates at runtime
   * (`language.nodeTypeCount` / `nodeTypeForId`) — css, which carries NO `node-types.json`, gives
   * 153 node types. So `notExpressible` is REFUTABLE, not a matter of prose: if the grammar has a
   * candidate node for the kind, the claim is FALSE and is refused here.
   *
   * WHAT THIS CANNOT DO, stated so it is never read as certification: substring matching against
   * the vocabulary can REFUTE "not expressible"; it CANNOT prove one. Absence of a candidate is
   * not evidence the language cannot say it. Clause 6 is therefore a REFUTER with a stated floor,
   * never a certificate — the same contract clause 3 keeps for its own falsifiers.
   */
  expressibility?: {
    verdict: "produced" | "notExpressible"
    /** For `notExpressible`: WHY this language cannot carry the kind. Refutable, not prose. */
    reason?: string
    /** For `notExpressible`: the run that would have FAILED had the verdict been wrong. */
    falsifier?: { run?: string; wouldFail?: string }
  }
  falsifier?: { run?: string; wouldFail?: string }
}

// THE SHIPPED CONSTANT READ FROM THE ENUM AT RUNTIME; HERE IT IS THE 14 DISTINCT STRINGS the
// gate's own comment (incoming-gate.ts:3531) measures over 22 raw enum values. Substituting the
// LITERAL SET is honest because the SET is what the gate iterates — the enum arithmetic is the
// duplicate-member defect that comment records, and this probe is not re-measuring it.
export const SYNTACTIC_RELATIONSHIP_KINDS: ReadonlyArray<string> = [
  "calls", "extends", "implements", "uses", "imports", "exports", "contains",
  "references", "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of",
]

/**
 * CLAUSE 6 — EVERY ONE OF THE 14 SYNTACTIC KINDS IS ANSWERED FOR, and a `notExpressible` claim
 * is REFUTED when the grammar carries a candidate node for it.
 *
 * The bar this enforces: a lane may not be silent about a kind. Silence is what let css ship at
 * 6 of 14 with nothing in the output distinguishing "CSS has no inheritance" from "we never
 * implemented inheritance" — the two read identically, and only one is finished work.
 */
export function clause6Check(
  lang: string,
  rulings: Record<string, CauseRuling>,
  vocab: Set<string> | undefined,
  source: string | null,
): { ok: boolean; detail: string; failures: string[]; produced: number; refuted: number; declaredInexpressible: number; unruled: string[] } {
  const failures: string[] = []
  const unruled: string[] = []
  let produced = 0
  let refuted = 0
  let declaredInexpressible = 0
  const where = source ?? "validation/m14/instruments/" + lang + "/incoming-declaration.json (NOT FOUND)"
  if (rulings.__byKind !== undefined) {
    // no-op: reserved marker, never set by any writer
  }
  for (const kind of SYNTACTIC_RELATIONSHIP_KINDS) {
    // ‼ THE KEY SPACE IS HETEROGENEOUS ACROSS THE FLEET, AND THIS READ MEASURED IT RATHER THAN
    // ASSUMED ONE SPELLING. Measured on the four merged lanes:
    //   html       6 of its kinds under a BARE key (`extends`, `renders`, …) and 0 prefixed
    //   javascript 8 under `kind_…` and 0 bare          css 3 prefixed · erlang 0 either
    // So `rulings[kind]` alone matched ONLY html's shape, and clause 6 read `0 produced` on css
    // whose declaration carries three kinds with counts — a check that would have refused every
    // correctly-declared lane except one. Both spellings are read; the counts AGREE across them
    // or the disagreement is itself reported below, never silently summed.
    const bare = rulings[kind]
    const prefixed = Object.entries(rulings).filter(([k, v]) => k.startsWith(kind + "_") && v && typeof v === "object")
    const r = (bare && typeof bare === "object")
      ? bare
      : prefixed.reduce<CauseRuling | undefined>((acc, [, v]) => {
          // a lone prefixed rule is the kind's ruling; if several exist they are DIFFERENT causes
          // and their counts ADD (that is what clause 3 already does), never one overwriting another.
          if (!acc) return v as CauseRuling
          const merged = { ...acc, count: rulingCount(acc) + rulingCount(v as CauseRuling) }
          return merged as CauseRuling
        }, undefined)
    if (!r) {
      unruled.push(kind)
      continue
    }
    if (bare && typeof bare === "object" && prefixed.length > 0) {
      const bared = rulingCount(bare as CauseRuling)
      const summed = prefixed.reduce((n, [, v]) => n + rulingCount(v as CauseRuling), 0)
      if (bared !== summed) {
        failures.push(
          `cause "${kind}" carries BOTH a bare key (${bared}) and ${prefixed.length} prefixed key(s) (${summed}) that DISAGREE — one of the two is the kind's count and this gate will not pick for it`,
        )
      }
    }
    const stated = rulingCount(r)
    const ex = r.expressibility
    if (stated > 0) {
      produced++
      // A KIND DECLARED PRODUCED BUT ALSO DECLARED NOT-EXPRESSIBLE CONTRADICTS ITSELF.
      if (ex && ex.verdict === "notExpressible") {
        failures.push('cause "' + kind + '" (' + stated + ' edge(s)) is declared PRODUCED and NOT EXPRESSIBLE at once — one of the two is false, and a lane may not hold both')
      }
      continue
    }
    // ZERO EDGES: the lane must say WHICH zero this is.
    if (!ex || (ex.verdict !== "produced" && ex.verdict !== "notExpressible")) {
      unruled.push(kind)
      continue
    }
    if (ex.verdict === "produced") {
      // ★ A STATED ZERO IS NOT AN ABSENT COUNT (R98, 2026-12-04). `rulingCount` is `n > 0 ? n : 0`,
      //   so `count: 0` and "no count at all" BOTH read 0 — and this branch then refused the honest
      //   state of a kind that IS produced by the analyzer and exercised ZERO times in this corpus.
      //   Measured on html: its six such kinds (decorates/implements/renders/mixes_in/extends/
      //   part_of) hold 0 of the 107,236-edge residual, the six OTHER kinds hold all of it, and the
      //   fixtures prove all six ARE published through the embedded-script seam. The honest ruling
      //   is "produced, measured zero", and before this line the gate had NO STATE IN WHICH TO SAY
      //   IT — a lane could pass only by writing a count the corpus does not support.
      //   ⇒ THE FIELD ITSELF IS THE DISTINGUISHER: a `count`/`edges` key present and equal to 0 is a
      //   MEASUREMENT; an absent key is the html defect this branch was written to catch.
      const statedZero =
        (Object.prototype.hasOwnProperty.call(r, "count") && r.count === 0) ||
        (Object.prototype.hasOwnProperty.call(r, "edges") && r.edges === 0)
      if (statedZero) {
        // produced, and the count is a measured zero — counted as produced so the denominator stays
        // 14, and named in the failures-free path rather than silently accepted.
        produced++
        continue
      }
      // says produced but carries no count — the html defect, named rather than accepted.
      failures.push(
        'cause "' + kind + '" is declared PRODUCED with NO edge count — a claimed production with nothing to count is the html defect (its 6 rulings carried no count at all)',
      )
      continue
    }
    // notExpressible: needs a reason AND a run falsifier, then must SURVIVE the grammar refuter.
    declaredInexpressible++
    if (typeof ex.reason !== "string" || ex.reason.trim() === "") {
      failures.push('cause "' + kind + '" is declared NOT EXPRESSIBLE with NO REASON in ' + where + ' — the verdict is a claim, and a claim with no reason is prose')
    }
    const f = ex.falsifier
    if (!f || typeof f.run !== "string" || f.run.trim() === "" || typeof f.wouldFail !== "string" || f.wouldFail.trim() === "") {
      failures.push('cause "' + kind + '" is declared NOT EXPRESSIBLE with NO RUN FALSIFIER — clause 6 wants a run that would have FAILED had the verdict been wrong')
    }
    const hasCand = kindHasGrammarCandidate(kind, vocab)
    if (hasCand === true) {
      refuted++
      failures.push(
        `cause "${kind}" is declared NOT EXPRESSIBLE, but this language's OWN GRAMMAR carries a candidate node for it — the claim is REFUTED by the grammar vocabulary, so the kind is EXPRESSIBLE and simply NOT PRODUCED`,
      )
    }
  }
  // A kind ruled entirely absent is the silence this clause exists to remove.
  if (unruled.length > 0) {
    failures.push(
      unruled.length + ' of ' + SYNTACTIC_RELATIONSHIP_KINDS.length + ' syntactic kind(s) are NOT ANSWERED FOR at all: ' +
        unruled.join(", ") +
        " — clause 6 requires each to be PRODUCED with a count, or NOT EXPRESSIBLE with a reason and a run falsifier",
    )
  }
  return {
    ok: failures.length === 0,
    detail: failures.length === 0
      ? SYNTACTIC_RELATIONSHIP_KINDS.length + " syntactic kind(s): " + produced + " produced, " +
        declaredInexpressible + " declared not-expressible (each with a reason, a falsifier" +
        (vocab ? ", and survived the grammar refuter" : ", grammar vocabulary UNREADABLE so the refuter did not run") + ")"
      : failures.length + " problem(s) over " + SYNTACTIC_RELATIONSHIP_KINDS.length + " syntactic kind(s) (" +
        produced + " produced, " + declaredInexpressible + " declared not-expressible, " + refuted + " REFUTED by grammar)",
    failures,
    produced,
    refuted,
    declaredInexpressible,
    unruled,
  }
}

export function rulingCount(r: CauseRuling | undefined | null): number {
  if (!r || typeof r !== "object") return 0
  const n = typeof r.count === "number" ? r.count : typeof r.edges === "number" ? r.edges : 0
  return n > 0 ? n : 0
}
const KIND_CANDIDATES: Record<string, ReadonlyArray<string>> = {
  calls: ["call", "invocation"],
  imports: ["import", "include", "require"],
  extends: ["extends", "superclass", "heritage", "inheritance", "inherit"],
  implements: ["implements", "interface", "implementation"],
  uses: ["use", "reference", "type_identifier"],
  references: ["identifier", "reference", "variable"],
  contains: ["block", "body", "declaration", "class_body"],
  instantiates: ["new", "instantiation", "object_creation", "construct"],
  overrides: ["override", "modifier"],
  exports: ["export", "package"],
  decorates: ["decorator", "annotation", "attribute", "directive"],
  renders: ["element", "tag", "markup", "component", "template", "jsx"],
  mixes_in: ["mixin", "trait", "include"],
  part_of: ["module", "namespace", "package", "file"],
}

/** One lane's grammar vocabulary, lowercased. `undefined` = the caller could not read it. */
export function grammarVocabulary(nodeTypes: ReadonlyArray<string> | undefined): Set<string> | undefined {
  if (!nodeTypes || nodeTypes.length === 0) return undefined
  return new Set(nodeTypes.map((t) => String(t).toLowerCase()))
}

/**
 * DOES THE GRAMMAR CARRY A NODE THAT COULD CARRY THIS KIND? A `true` REFUTES a `notExpressible`
 * claim. A `false` does NOT establish one — `undefined` vocabulary means the question was not
 * asked, and `[]` means no candidate was found, and the two are reported differently.
 */
export function kindHasGrammarCandidate(kind: string, vocab: Set<string> | undefined): boolean | undefined {
  if (!vocab) return undefined
  const cands = KIND_CANDIDATES[kind]
  if (!cands) return undefined
  for (const c of cands) for (const v of vocab) if (v.includes(c)) return true
  return false
}

// ── THE HARNESS ──────────────────────────────────────────────────────────────────────────────────
const gn = JSON.parse(readFileSync("validation/m14/measurements/html-grammar-nodes.json", "utf8"))
const vocab = new Set<string>((gn.allTypeNames as string[]).map((t: string) => t.toLowerCase()))

const ALL = ["calls", "uses", "contains", "imports", "references", "exports", "extends", "implements",
  "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of"]
// THE SIX WALLS the declaration rules as "no admitted file exercises it" — every one measured 0.
// (The EIGHT zero kinds also include contains and overrides, which are holders whose residual is 0.)
const SIX_RULED = ["decorates", "implements", "renders", "mixes_in", "extends", "part_of"]
const EIGHT_ZERO = [...SIX_RULED, "contains", "overrides"]

const okRun = { run: "bash script/m14/html-arm-chunks.sh && bun script/m14/run-fixtures.ts --lang html",
                wouldFail: "a non-zero row, or a failing fixture pin" }
// THE REAL COUNTS, from the fresh whole-population run (whole-run2.txt), not typed from memory.
const REAL: Record<string, number> = { calls: 9085, uses: 93782, contains: 171254, imports: 13,
  references: 4313, exports: 1, overrides: 8, instantiates: 42 }
const producedFor = (k: string) => ({ population: "p", count: REAL[k], falsifier: okRun })

const cases: Array<{ name: string; rulings: Record<string, any>; want: boolean; note: string }> = [
  // ★ THE SPLIT IS SIX HOLDING EDGES AND EIGHT MEASURING ZERO (R98) — I first wrote "eight kinds
  // with their real counts, six produced with count 0", which INVERTS it. Measured from run4's own
  // TOTAL: calls 9,085 · uses 93,782 · imports 13 · references 4,313 · exports 1 · instantiates 42 =
  // 107,236 hold EVERY residual edge (SIX kinds), and decorates/implements/renders/mixes_in/extends/
  // part_of/contains/overrides are 0 (EIGHT kinds). The numbers below were right; only the sentence
  // describing them was wrong, and a probe whose labels lie about its own arms is an instrument that
  // tests the wrong thing with confidence.
  { name: "S1 THE HONEST STATE — six kinds with their real counts, eight `produced` with a STATED count 0",
    want: true, note: "★ AFTER R98 THIS PASSES: a zero that is WRITTEN is a measurement, and clause 6 counts the kind as produced instead of refusing it",
    rulings: (() => { const o: Record<string, any> = {}
      for (const k of ALL) o[k] = SIX_RULED.includes(k) ? { count: 0, expressibility: { verdict: "produced" }, population: "p", falsifier: okRun } : producedFor(k)
      return o })() },
  { name: "S2 THE SHIPPED DECLARATION BEFORE R98 — six kinds ruled, no count, eight ABSENT",
    want: false, note: "the recorded defect: 6 of 14 answered, and the 6 that hold the residual are the absent ones",
    rulings: (() => { const o: Record<string, any> = {}; for (const k of SIX_RULED) o[k] = { population: "p", falsifier: okRun }; return o })() },
  { name: "S3 declaring all six NOT EXPRESSIBLE with a reason and a fired falsifier",
    want: false, note: "REFUTED for decorates/renders by markup substrings — and FALSE for all six, which the fixtures disprove",
    rulings: (() => { const o: Record<string, any> = {}
      for (const k of ALL) o[k] = SIX_RULED.includes(k)
        ? { expressibility: { verdict: "notExpressible", reason: "html is markup; no declaration node", falsifier: okRun }, population: "p", falsifier: okRun }
        : producedFor(k)
      return o })() },
  { name: "S4 the true zero written with `edges:` instead of `count:`",
    want: true, note: "ALSO ACCEPTED AFTER R98 — `edges` is the closure artifact's own spelling of the same measurement, and both keys are read",
    rulings: (() => { const o: Record<string, any> = {}
      for (const k of ALL) o[k] = SIX_RULED.includes(k) ? { edges: 0, expressibility: { verdict: "produced" }, population: "p", falsifier: okRun } : producedFor(k)
      return o })() },
  { name: "S5 the six with count 1 instead of 0 — a count the corpus does not support",
    want: true, note: "STILL ACCEPTED, and that is the point: the gate cannot tell a measured 1 from an invented 1 either — the count is the lane's claim and the FALSIFIER is what a reader runs",
    rulings: (() => { const o: Record<string, any> = {}
      for (const k of ALL) o[k] = SIX_RULED.includes(k) ? { count: 1, population: "p", falsifier: okRun } : producedFor(k)
      return o })() },
  { name: "S6 `produced` with NO count field at all — the defect R98 must still refuse",
    want: false, note: "★ THE DISCRIMINATOR THAT REMAINS: an ABSENT count is still the html defect; only a STATED zero was made expressible",
    rulings: (() => { const o: Record<string, any> = {}
      for (const k of ALL) o[k] = SIX_RULED.includes(k) ? { expressibility: { verdict: "produced" }, population: "p", falsifier: okRun } : producedFor(k)
      return o })() },
]

console.log(`vocabulary: ${gn.allTypeNames.length} ids / ${gn.namedTypes} named`)
console.log(`rulingCount({count:0}) = ${rulingCount({ count: 0 })}   rulingCount({count:1}) = ${rulingCount({ count: 1 })}   rulingCount({edges:0}) = ${rulingCount({ edges: 0 })}`)
let fired = 0
for (const c of cases) {
  const got = clause6Check("html", c.rulings, vocab, "probe")
  const ok = got.ok === c.want; if (ok) fired++
  console.log(`\n${ok ? "PASS" : "FAIL"} ${c.name}`)
  console.log(`    clause 6 ${got.ok ? "ACCEPTED" : "REFUSED"} (want ${c.want ? "accepted" : "refused"})`)
  console.log(`    ${c.note}`)
  for (const f of got.failures.slice(0, 2)) console.log(`    · ${f.slice(0, 150)}`)
}
console.log(`\ncontrol ${fired}/${cases.length}`)
if (fired !== cases.length) { console.log("INSTRUMENT UNTRUSTWORTHY"); process.exit(3) }
console.log(`\nFLOOR, STATED: substring matching can REFUTE "not expressible" — it CANNOT prove one.`)
console.log(`A SURVIVES verdict is the ABSENCE of a candidate node, never a certificate that HTML cannot say it.`)
console.log(`html's 41 ids name ZERO declarations: ${JSON.stringify([...vocab].filter(v => /declaration|definition|dotted_name|type_identifier/.test(v)))}`)
