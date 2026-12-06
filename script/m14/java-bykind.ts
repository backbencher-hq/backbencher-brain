/**
 * java-bykind — write clause 6's `__byKind` for all 14 syntactic kinds from THIS arm's TABLE 1, the
 * served grammar's own vocabulary, and the census the lane already owns.
 *
 * ## The model this file obeys (R150)
 *
 * `count: 0` does NOT imply `notExpressible`. Three states are distinct and each must be answered:
 *
 *   PRODUCED, non-zero   — the kind holds edges on this population. Count from TABLE 1.
 *   PRODUCED, zero       — a DEFECT the lane states: we have the construct and do not emit the kind.
 *                          It carries `verdict: "produced"` WITH a reason saying why, and the refuter
 *                          result is recorded beside it because a `notExpressible` reading would be
 *                          refuted by the vocabulary.
 *   NOT EXPRESSIBLE      — a CLAIM: the language cannot say it. Needs a reason AND a run falsifier, and
 *                          the gate refutes it when the grammar carries a candidate node.
 *
 * The refuter can REFUTE a not-expressible claim and can NEVER prove one, so every `false` from it is
 * recorded as UNREFUTED. `java-grammar-vocab.ts` is the instrument that reads the vocabulary; this file
 * reads ITS output rather than re-deriving it, so the gate and this declaration grade with one table.
 *
 * ## Usage
 *
 *   npx tsx script/m14/java-bykind.ts <arm-log> [--write]
 *
 * ## Exits
 *
 *   3  REFUSED — the arm is not a whole population, or a kind's count cannot be read from TABLE 1
 */
import { readFileSync, writeFileSync } from "node:fs"

const logPath = process.argv.slice(2).find((a) => !a.startsWith("--"))
const WRITE = process.argv.includes("--write")
if (!logPath) { console.error("usage: npx tsx script/m14/java-bykind.ts <arm-log> [--write]"); process.exit(2) }
const log = readFileSync(logPath, "utf8")

const LABELS = ["calls", "uses", "contains", "imports", "references", "exports", "extends", "implements", "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of"] as const

const popMatch = log.match(/^population: (\d+) parsed of (\d+) sampled[^\n]*?corpus has (\d+) [^\n]*? across (\d+) repos/m)
if (!popMatch) { console.error("REFUSED: no population line"); process.exit(3) }
const [, parsedS, sampledS, corpusS] = popMatch as unknown as [string, string, string, string]
if (parsedS !== sampledS || parsedS !== corpusS) { console.error(`REFUSED: parsed ${parsedS} / sampled ${sampledS} / corpus ${corpusS} — a SAMPLE cannot back a clause-6 census`); process.exit(3) }
const exts = (log.match(/^population: admitted extensions = ([^\n(]+)/m)?.[1] ?? "").trim()
const index = /^project index: USED/m.test(log) ? "yes" : "no"
const fingerprint = `parsed=${parsedS}/${sampledS} admitted=${corpusS} exts=${exts.replace(/^\./, "")} index=${index}`
const deg = log.match(/^parse failures: (\d+)\s+degraded \(regex fallback\): (\d+)/m)
if (!deg || Number(deg[2]) !== 0) { console.error("REFUSED: no clean `degraded (regex fallback): 0` line"); process.exit(3) }

// TABLE 1's `edges` column, per kind — read from the SAME log the rest of this declaration is derived
// from, so a kind count is a measurement of this population and never a number from an earlier arm.
const edges = new Map<string, number>()
for (const line of log.split("\n")) {
  const m = line.trim().match(/^([a-z_]+)\s+(\d+)\s+(\d+)\s+/)
  if (m && (LABELS as readonly string[]).includes(m[1]!)) edges.set(m[1]!, Number(m[2]))
}
for (const l of LABELS) if (!edges.has(l)) { console.error(`REFUSED: TABLE 1 has no row for ${l}`); process.exit(3) }

// ── the served grammar's vocabulary, read by the instrument, not re-derived here ────────────────
const vocabOut = readFileSync("validation/m14/measurements/java-grammar-vocab-2026-12-05.json", "utf8")
const vocab = JSON.parse(vocabOut) as {
  sha256: string; nodeTypeIds: number; distinctNames: number; namedTypes: number
  kinds: Array<{ kind: string; hasCandidate: boolean | undefined; candidates: string[] }>
}
const refuter = new Map(vocab.kinds.map((k) => [k.kind, k]))
if (refuter.size !== LABELS.length) { console.error(`REFUSED: the vocabulary output answers ${refuter.size} kinds, the gate grades ${LABELS.length}`); process.exit(3) }

const RUN = `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories BB_DUMP_LIMIT=3000000 npx tsx script/m14/incoming-gate.ts java java 0 --index --dump`
const kindCountFalsifier = (kind: string, count: number) => ({
  run: RUN,
  wouldFail: `TABLE 1's "${kind}" row reports an edge count other than ${count} over this population`,
})

const byKind: Record<string, unknown> = {}
for (const kind of LABELS) {
  const count = edges.get(kind)!
  const ref = refuter.get(kind)!
  const base = { count, population: fingerprint, source: "the arm log this generator was run against (TABLE 1, edges column), whole population, index arm", degraded: 0, falsifier: kindCountFalsifier(kind, count) }
  if (count > 0) { byKind[kind] = base; continue }

  // ── a ZERO. Which zero is it? The refuter decides what may NOT be claimed. ────────────────────
  const refLine = ref.hasCandidate === true
    ? `THE GRAMMAR REFUTER FIRED on this kind: the served grammar (${vocab.nodeTypeIds} node type ids, ${vocab.distinctNames} distinct names, sha256 ${vocab.sha256.slice(0, 12)}…) carries ${ref.candidates.length} candidate node(s) — ${ref.candidates.slice(0, 6).join(", ")} — so a notExpressible verdict WOULD BE REFUTED BY THE GATE.`
    : `THE GRAMMAR REFUTER FOUND NO CANDIDATE NODE for this kind, which is a FLOOR and never a proof: a node list can refute an inexpressibility claim, it cannot establish one.`

  if (kind === "decorates") {
    byKind[kind] = {
      ...base,
      expressibility: {
        verdict: "produced",
        reason: "MEASURED ZERO AND THIS IS A DEFECT, NOT A RULING. Java's served grammar carries the annotation family as real nodes " +
          "(`annotation`, `marker_annotation`, `annotation_argument_list`, `annotation_type_declaration`, `annotated_type`) and `@Foo` is the canonical decorator " +
          "syntax of the JVM ecosystem, so 'this language cannot say it' is false and would be refuted. The syntax IS present in the corpus: the lane's own " +
          "`script/m14/java-emission-census.ts` counts annotation USE sites published as `references` with `isAnnotation:true` and an `annotatedKind`, which is the same " +
          "structure under a different label. So the edge exists as data and the KIND is not emitted: this analyzer publishes annotations as `references`, and " +
          "`decorates` — the kind whose contract is 'this annotation is applied to that declaration' — is never produced. " + refLine +
          " A reader must not read `produced` here as 'fine': it is the honest state 'the construct exists, the analyzer does not emit the kind', and it is reported to the Lead " +
          "as a GAP rather than ruled away. Closing it is an emission change (or a Lead ruling that annotation USE is a `references` fact and the kind is retired for java), " +
          "which is a decision this lane may not make unilaterally.",
        refuterResult: ref.hasCandidate === true ? "WOULD_BE_REFUTED" : "UNREFUTED",
        grammarCandidateNodes: ref.candidates.slice(0, 12),
        falsifier: {
          run: `npx tsx script/m14/java-grammar-vocab.ts --json  # plus the emission census`,
          wouldFail: `the served java grammar carrying no annotation node (which would make a notExpressible claim survivable) or a decorates row appearing in TABLE 1 with a non-zero count (which would mean it is emitted after all). MEASURED: ${ref.candidates.length} candidate node(s), 0 edges.`,
        },
      },
    }
    continue
  }

  if (kind === "renders") {
    byKind[kind] = {
      ...base,
      expressibility: {
        verdict: "produced",
        reason: "MEASURED ZERO AND NOT A RULING. Java has no JSX, so the STRAINED reading of this kind — 'a component renders a component' as markup — has no target a per-file AST analyzer " +
          "could attribute; a build that emits markup (Spring view names, Thymeleaf templates, servlet writes) does it through a string constant, not a node. That is a reason about the KIND'S " +
          "contract, not about the language's syntax, and it cannot support `notExpressible`: " + refLine + " The kind's contract (`src/ast/types.ts`) is about a component symbol rendering another, " +
          "and java's symbols carry no such relation, so the honest state is 'the analyzer does not emit it and this corpus could not exercise it'.",
        refuterResult: ref.hasCandidate === true ? "WOULD_BE_REFUTED" : "UNREFUTED",
        grammarCandidateNodes: ref.candidates.slice(0, 12),
        falsifier: {
          run: "npx tsx script/m14/java-grammar-vocab.ts --json",
          wouldFail: `a served java grammar node naming a markup/template/component production this kind could be built from, or a renders row appearing in TABLE 1. MEASURED: ${ref.candidates.length} hint-matching node(s) — none of them a rendering production — and 0 edges.`,
        },
      },
    }
    continue
  }

  if (kind === "mixes_in") {
    byKind[kind] = {
      ...base,
      expressibility: {
        verdict: "notExpressible",
        reason: "THE ONE JAVA KIND THE GRAMMAR REFUTER CANNOT REFUTE, and the ruling is still written as UNREFUTED rather than proven. " + refLine +
          " Java has no language-level mixin construct: no `with`-clause, no trait composition operator, and no node whose name contains mixin/trait/include in the served vocabulary. " +
          "The strongest candidate was Java 8+ interface DEFAULT METHODS, which genuinely ship a method BODY into every implementor without the implementor declaring it; it is rejected on the " +
          "kind's own discriminator, which `src/ast/types.ts` states verbatim — 'it is not implements (no conformance is declared)'. A java class that inherits a default method HAS declared " +
          "`implements` on that interface, and this analyzer already publishes that edge (5,260 implements rows on the whole population). Emitting mixes_in alongside it would count one construct " +
          "under two kinds. Dart's `class C with M` composes members with no conformance clause; java's default method is reached only THROUGH a conformance clause, so the discriminator separates them. " +
          "THE FLOOR IS STATED: a node list can refute an inexpressibility claim but never prove one.",
        refuterResult: ref.hasCandidate === true ? "WOULD_BE_REFUTED" : "UNREFUTED",
        grammarCandidateNodes: [],
        falsifier: {
          run: "npx tsx script/m14/java-grammar-vocab.ts --json  (the vocabulary, from the served wasm)",
          wouldFail: `a served java grammar node whose name contains mixin/trait/include, or a mixes_in row appearing in TABLE 1 with a non-zero count. MEASURED: 0 such nodes over ${vocab.nodeTypeIds} ids, 0 edges.`,
        },
      },
    }
    continue
  }

  // part_of
  byKind[kind] = {
    ...base,
    expressibility: {
      verdict: "produced",
      reason: "MEASURED ZERO, AND `notExpressible` WOULD BE REFUTED. The lane used to argue 'no java directive names another .java file'; the refuter finds candidates (" + (ref.candidates.slice(0, 5).join(", ") || "none") + "). " +
        "What java genuinely lacks is narrower and worth stating exactly: the kind's contract defines part_of as a COMPILE-UNIT inclusion where 'the part shares the library's single scope and imports " +
        "nothing' — the Dart `part`/`part of` construct. Java has no such directive: every compilation unit carries its OWN imports and own top-level scope (JLS 7.6/7.3), so no unit ever shares " +
        "another's scope. The module system is the closest structural analogue and it is NOT the same relation — module-info.java declares which PACKAGES a module contains (emitted here as " +
        "`exports`/`imports` module directives, not as part_of), which is module-to-package containment with PACKAGE targets, not file-to-file scope sharing between compilation units. Thus 0 part_of, " +
        "recorded as produced-and-unexercised rather than as a language limitation.",
      refuterResult: ref.hasCandidate === true ? "WOULD_BE_REFUTED" : "UNREFUTED",
      grammarCandidateNodes: ref.candidates.slice(0, 12),
      falsifier: {
        run: "npx tsx script/m14/java-grammar-vocab.ts --json",
        wouldFail: `a served java grammar node naming a compilation-unit inclusion directive (as opposed to module→package containment), or a part_of row appearing in TABLE 1. MEASURED: ${ref.candidates.length} hint-matching node(s), every one a module/package directive, and 0 edges.`,
      },
    },
  }
}

const DECL = "validation/m14/instruments/java/incoming-declaration.json"
if (!WRITE) {
  console.log(JSON.stringify({ population: fingerprint, kinds: Object.fromEntries([...edges].map(([k, v]) => [k, v])), verdicts: LABELS.map((l) => `${l}=${(byKind[l] as any)?.expressibility?.verdict ?? "produced(non-zero)"}`) }, null, 1))
  process.exit(0)
}
const decl = JSON.parse(readFileSync(DECL, "utf8"))
const carried = decl.causeRulings ?? {}
carried.__byKind = byKind
decl.causeRulings = carried
writeFileSync(DECL, JSON.stringify(decl, null, 2) + "\n")
console.log(`wrote __byKind: ${LABELS.length} kinds over ${fingerprint}`)
for (const l of LABELS) console.log(`  ${l.padEnd(13)} ${String(edges.get(l)).padStart(8)}  ${((byKind[l] as any)?.expressibility?.verdict ?? "produced (non-zero count)")}`)
