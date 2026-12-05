/**
 * A VERBATIM COPY of the gate's clause-6 machinery, kept beside its consumer.
 *
 * WHY A COPY EXISTS HERE AT ALL. `script/m14/incoming-gate.ts` runs its CLI body at import time, so
 * it cannot be imported to exercise one exported function. Re-implementing `clause6Check` here would
 * test a copy that had drifted; this file is instead the gate's OWN LINES, sliced from
 * `script/m14/incoming-gate.ts` between `const KIND_CANDIDATES` and the doc comment above
 * `loadCauseRulings`.
 *
 * THE DRIFT CHECK is what keeps it honest: `clause6-verify.mts` re-slices the CURRENT gate source
 * and REFUSES when the two differ. A copy nobody diffs is a second implementation with a different
 * bug.
 */

// The two names the sliced functions reference. Everything below these is the gate's own text.
type CauseRuling = any
const SYNTACTIC_RELATIONSHIP_KINDS = ["calls","imports","extends","implements","uses","references","contains","instantiates","overrides","exports","decorates","renders","mixes_in","part_of"]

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
  // ★ R114 — THE MEASURED PER-KIND EDGE COUNTS FROM THIS VERY RUN, so a declared kind count can be
  // checked against the population it claims instead of being accepted as a number in a file.
  measured?: ReadonlyMap<string, number> | null,
  measuredPopulation?: string | null,
): { ok: boolean; detail: string; failures: string[]; produced: number; refuted: number; declaredInexpressible: number; unruled: string[] } {
  const failures: string[] = []
  const unruled: string[] = []
  let produced = 0
  // ★ A KIND THAT HOLDS EDGES AND A KIND MEASURED AT ZERO ARE BOTH "PRODUCED", AND THE DETAIL MUST
  //   NOT LET THE FIRST HIDE THE SECOND (R98). Before this counter the six html kinds a stated zero
  //   answered for were folded into `produced` and the line read "14 produced" — true, and it hid
  //   that 6 of the 14 hold NO edges at all. The split is named only when it is non-zero, so a lane
  //   with no zeros prints the same sentence it printed before.
  let measuredZero = 0
  let refuted = 0
  let declaredInexpressible = 0
  const where = source ?? "validation/m14/instruments/" + lang + "/incoming-declaration.json (NOT FOUND)"
  // ★★★ R112 — `__byKind` IS NOW IMPLEMENTED, AND IT ENDS A REAL COLLISION.
  //
  // The marker has been reserved since clause 6 was written ("reserved marker, never set by any
  // writer") with no implementation, so a lane had to state its per-KIND counts in the SAME key space
  // as its per-CAUSE rulings. Those namespaces genuinely collide: css's cause
  // `imports_targets_outside_the_admitted_set` (62 unresolved edges AMONG the imports) begins with the
  // kind name `imports`, so the gate read it as a rival kind count of 62 against the kind's real 109
  // and refused with "carries BOTH a bare key (109) and 1 prefixed key(s) (62) that DISAGREE".
  // ⇒ MEASURED on css: 3 of its 14 kinds (imports, references, part_of) were refused this way, and
  // every one of the three was a CORRECT pair of numbers being read as a contradiction.
  //
  // THE TWO QUESTIONS ARE DIFFERENT AND MUST LIVE IN DIFFERENT PLACES:
  //   causeRulings  "why is this edge unresolved?"          -> clause 3, keyed by CAUSE
  //   __byKind      "how many edges does this KIND have?"   -> clause 6, keyed by KIND
  //
  // PRECEDENCE IS EXPLICIT: when `__byKind` carries a kind, it IS that kind's ruling and the cause
  // namespace is not consulted for it — so a lane that migrates cannot be refused for its legacy
  // cause names still being present. A kind absent from `__byKind` falls back to the old behaviour,
  // so every lane that has NOT migrated keeps working exactly as before.
  const byKind = (rulings.__byKind && typeof rulings.__byKind === "object")
    ? rulings.__byKind as Record<string, CauseRuling>
    : undefined
  for (const kind of SYNTACTIC_RELATIONSHIP_KINDS) {
    // ‼ THE KEY SPACE IS HETEROGENEOUS ACROSS THE FLEET, AND THIS READ MEASURED IT RATHER THAN
    // ASSUMED ONE SPELLING. Measured on the four merged lanes:
    //   html       6 of its kinds under a BARE key (`extends`, `renders`, …) and 0 prefixed
    //   javascript 8 under `kind_…` and 0 bare          css 3 prefixed · erlang 0 either
    // So `rulings[kind]` alone matched ONLY html's shape, and clause 6 read `0 produced` on css
    // whose declaration carries three kinds with counts — a check that would have refused every
    // correctly-declared lane except one. Both spellings are read; the counts AGREE across them
    // or the disagreement is itself reported below, never silently summed.
    // R112: a kind stated under `__byKind` is AUTHORITATIVE and the cause namespace is not consulted
    // for it, so legacy cause names that merely begin with the kind cannot be read as rival counts.
    const bare = byKind && typeof byKind[kind] === "object" ? byKind[kind] : rulings[kind]
    // ★★★ R107 — THIS READ MATCHED ONLY `kind_` AND SO COULD NOT SEE 3 OF THE FLEET'S SPELLINGS.
    //
    // MEASURED across seven lanes' OWN declarations, by execution:
    //   go        11 of 11 rulings under `·` (U+00B7) capsel    <- 0 readable by `kind_`
    //   groovy    26 of 26 under `:` (colon)                      <- 0 readable by `kind_`
    //   elixir    20 under `·`, 3 under `_`
    //   html      12 BARE, 2 under `_`
    //   rust      12 BARE, 2 under `_`
    //   javascript 8 under `_` · css 3 under `_`
    // ⇒ `startsWith(kind + "_")` matched go's and groovy's keys **ZERO** times, so clause 6 reported
    // `0 produced · 14 of 14 NOT ANSWERED FOR` on lanes whose declarations answer all 14. **That is
    // a check that refuses too much — the same failure inverted** — and go's lane caught it as a
    // FALSE NEGATIVE rather than a finding, which is exactly right.
    //
    // THE SEPARATOR IS NOT RESTATED HERE AS A THIRD GUESS. It is ANY of the three the fleet actually
    // wrote, because the key is `<kind><sep><cause>` and the sep is the ONE character nobody
    // standardised: `_`, `·` (U+00B7) and `:`. A fourth spelling would be a NEW finding, and the
    // `unruled` report below names the kind that did not match, so it stays visible rather than
    // silently passing.
    const SEPARATORS = ["_", "\u00b7", ":"]
    const prefixed = Object.entries(rulings).filter(
      ([k, v]) => SEPARATORS.some((sep) => k.startsWith(kind + sep)) && v && typeof v === "object",
    )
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
    if (!(byKind && typeof byKind[kind] === "object") && bare && typeof bare === "object" && prefixed.length > 0) {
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
    // ★ R114 — A KIND COUNT MUST MATCH THE RUN, OR SAY WHY IT DOES NOT.
    // Clause 6's own question is "how many edges does this KIND have", and the only authority for
    // that is the measurement on this population. A count that disagrees is reported as a FAILURE
    // naming both numbers, rather than accepted because it is a number.
    // MEASURED, and this is why it matters: php's `calls` kind keys sum to 67,595 edges while the
    // lane's whole residual is 87,587 — a kind holding most of the residual is counting AMBIGUOUS
    // edges, not edges. Nothing in the gate could see the difference before this line.
    // ★★ AND MY FIRST VERSION OF THIS COMPARED A WHOLE-POPULATION DECLARATION TO A SLICE — a guard
    // that refuses too much, which is the same failure inverted. MEASURED: on a 100-file php slice it
    // refused with `cause "calls" states count 67595, but this run MEASURED 1043` — correct arithmetic,
    // wrong question, because 67,595 is the whole-population count and 1,043 is a partial run's.
    // THE COMPARISON IS ONLY VALID WHEN THE RUN **IS** THE DECLARED POPULATION, so it is gated on the
    // exact fingerprint match clause 3 already uses. A ruling measured elsewhere cannot be checked
    // here, and a slice is not evidence against a whole-population claim in either direction.
    const samePopulation = !measuredPopulation || !r.population || r.population === measuredPopulation
    if (measured && measured.size > 0 && stated > 0 && samePopulation) {
      const actual = measured.get(kind)
      if (actual === undefined) {
        failures.push(`cause "${kind}" states count ${stated}, but this run produced NO ROW for the kind "${kind}" — a count for a kind the measurement never saw`)
      } else if (actual !== stated) {
        failures.push(`cause "${kind}" states count ${stated}, but this run MEASURED ${actual} edge(s) — a kind count that disagrees with its own population is not a measurement`)
      }
    }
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
        // produced, and the count is a measured zero — counted in `produced` so the denominator
        // stays 14, and counted again in `measuredZero` so the sentence can say WHICH produced.
        produced++
        measuredZero++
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
      ? SYNTACTIC_RELATIONSHIP_KINDS.length + " syntactic kind(s): " + produced + " produced" +
        (measuredZero > 0 ? " (" + (produced - measuredZero) + " with a NON-ZERO count, " + measuredZero + " measured ZERO)" : "") +
        ", " + declaredInexpressible + " declared not-expressible (each with a reason, a falsifier" +
        // ★ R109 — "SURVIVED THE REFUTER" WAS AN OVERCLAIM. A vocabulary is a list of node NAMES, so
        // it can REFUTE "this language cannot say X" but it can NEVER PROVE it: absence of a
        // candidate node is not evidence of absence. The honest word is UNREFUTED, and the vocabulary
        // size is printed so a reader can tell a real enumeration from an empty one. Before R109 this
        // arm read "grammar vocabulary UNREADABLE so the refuter did not run" on EVERY lane — true,
        // and it should never have had to say it.
        (vocab
          ? ", and UNREFUTED by the grammar's own " + vocab.size + "-node vocabulary (a node list can refute an inexpressibility claim, never prove one)"
          : ", grammar vocabulary UNREADABLE so the refuter did not run — this is UNCHECKED, not passed") + ")"
      : failures.length + " problem(s) over " + SYNTACTIC_RELATIONSHIP_KINDS.length + " syntactic kind(s) (" +
        produced + " produced, " + declaredInexpressible + " declared not-expressible, " + refuted + " REFUTED by grammar" +
        // ★ R109c — THE FAIL BRANCH DID NOT STATE THE REFUTER'S STATE, so on a failing lane a reader
        // could not tell "nothing was refuted" from "the refuter never ran". That is the same
        // invisible-difference defect clause 6 exists to remove, inside clause 6's own message.
        // The vocabulary size is printed on BOTH branches now, and unavailable says UNCHECKED.
        (vocab
          ? " · refuter: grammar vocabulary READ, " + vocab.size + " node types (can refute an inexpressibility claim, never prove one)"
          : " · refuter: grammar vocabulary UNREADABLE — UNCHECKED, not passed") + ")",
    failures,
    produced,
    refuted,
    declaredInexpressible,
    unruled,
  }
}

/** The edge count a ruling claims, under whichever spelling its lane used. */
export function rulingCount(r: CauseRuling | undefined | null): number {
  if (!r || typeof r !== "object") return 0
  const n = typeof r.count === "number" ? r.count : typeof r.edges === "number" ? r.edges : 0
  return n > 0 ? n : 0
}

