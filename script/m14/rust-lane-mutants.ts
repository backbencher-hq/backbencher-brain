/**
 * RUST LANE MUTANTS — the lane's own mutation evidence for the two edges this
 * wave added (`imports` in RUST-D31, `overrides` in RUST-D32).
 *
 * WHY A LANE-OWNED FILE. `script/m14/mutate-analyzer.ts` is MASTER-owned
 * (ONTOLOGY-WORKSTREAM.md, Ownership), so a lane cannot register a mutant in
 * it. Registering these four there is reported as a need, not done here.
 *
 * WHAT IT PROVES, and what it does not. It wraps the analyzer exactly the way
 * the shared harness wraps it — `analyze` delegates to the real
 * `RealRustAnalyzer` and the transform runs on its result — and it asks the same
 * question with the same instrument (`runLang` from `run-fixtures.ts`, i.e. the
 * fixture expectations are the only oracle). So "CAUGHT" here means the fixture
 * suite fails with the defect injected and passes without it.
 *
 * It is NOT a substitute for the shared gate: the shared run is what the
 * milestone records, it covers 20+ lanes at once, and it is the artifact whose
 * freshness the honesty gate checks. This file is the lane's proof that each new
 * behaviour has a test that can fail, produced without editing a file this lane
 * does not own.
 *
 * Each mutant is a REVERT to the pre-fix state, in the same spirit as the shared
 * registry's existing rust mutants ("restores the pre-fix bug where ..."), so a
 * survivor would mean the fix is untested rather than that the mutant was odd.
 *
 * CLI: npx tsx script/m14/rust-lane-mutants.ts
 */
import { runLang } from "./run-fixtures"

type Result = { symbols?: any[]; relationships?: any[]; imports?: any[]; exports?: any[]; metadata?: any }
type Transform = (r: Result) => Result

const MUTANTS: { id: string; defectClass: string; description: string; transform: Transform }[] = [
  {
    id: "rust/drop-use-import-edges",
    defectClass: "relationship-loss",
    description:
      "RUST-D31 revert: drops every `imports` relationship, which is the lane's pre-fix state exactly — the `use` declarations were recorded in the imports array and published as NO relationship, so the LSP file-level dependency reader could not see a rust `use`. Caught by rust/use-import-edges, whose five expectation rows are all `imports` edges.",
    transform: r => ({ ...r, relationships: (r.relationships ?? []).filter(x => x.type !== "imports") }),
  },
  {
    id: "rust/import-edge-global-source",
    defectClass: "fabricated-endpoint",
    description:
      "RUST-D31 revert of the SOURCE rule: republishes every import edge from the magic source `\"global\"`, which is the spelling css rejected in this position ('a magic source that names no symbol in any stylesheet') and which R7 bans in a name-bearing field. Caught by rust/use-import-edges — one fixture cannot catch this twice over, so the mutant is the reason the forbid row exists.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).map(x => (x.type === "imports" ? { ...x, source: "global" } : x)),
    }),
  },
  {
    id: "rust/drop-trait-impl-overrides",
    defectClass: "relationship-loss",
    description:
      "RUST-D32 revert: drops every `overrides` relationship, which is the state RUST-D1's prose ruling described ('no overrides edge exists by design'). Caught by rust/trait-impl-overrides.",
    transform: r => ({ ...r, relationships: (r.relationships ?? []).filter(x => x.type !== "overrides") }),
  },
  {
    id: "rust/overrides-target-dotted",
    defectClass: "relationship-mislabel",
    description:
      "RUST-D32 revert, REPAIRED 2026-11-27: republishes every override target as `Trait.method` — the pre-fix spelling the emitter's own header measures at 100% unresolved (a resolution joins on a DECLARATION name, and `Trait.method` matches none). Its predecessor (`overrides-target-bare-method`) STRIPPED the prefix off the target and had become a no-op once the emitter moved to member leaves: a mutant that transforms nothing can never be caught, and it read SURVIVED. Caught by rust/trait-impl-overrides' leaf-target forbid row.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).map(x => {
        if (x.type !== "overrides") return x
        const trait = String((x.metadata as any)?.trait ?? "")
        return trait ? { ...x, target: `${trait}.${String(x.target ?? "")}` } : x
      }),
    }),
  },
  {
    id: "rust/imports-evidence-tier-usage-contextual",
    defectClass: "evidence-tier",
    description:
      "RUST-D31: stamps `usage_contextual` on every import edge instead of `import_based`, which is the fall-through the tier classifier used before the branch was added. Nothing about the EDGE changes, so this is only catchable by an expectation that pins the tier — and the tier is what a consumer reads to decide the dependency needs no corroboration. Caught by rust/use-import-edges' `meta.evidenceClass` row.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).map(x =>
        x.type === "imports" ? { ...x, metadata: { ...(x.metadata ?? {}), evidenceClass: "usage_contextual" } } : x),
    }),
  },
  {
    id: "rust/overrides-wrong-local-trait",
    defectClass: "fabricated-edge",
    description:
      "2026-11-27 REPAIR of `overrides-any-local-trait-name`, which injected a row no fixture could match (`Ghost.ping -> Foreign.ping`, a pairing the fixture's source does not contain) and so read SURVIVED. This is the same defect expressed on a row the fixture DOES have: attribute `En.greet` to the other trait this file declares (`Salut`) — what a name-matching implementation publishes when it pairs an impl with the first trait it finds instead of the one the impl header names. Caught by the wrong-trait forbid row.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).map(x => {
        if (x.type !== "overrides" || x.source !== "En.greet") return x
        return { ...x, metadata: { ...(x.metadata ?? {}), trait: "Salut" } }
      }),
    }),
  },
  {
    id: "rust/fnptr-declaration-position-guard-removed",
    defectClass: "fabricated-edge",
    description:
      "RUST-MR re-measured (2026-10-03): removes the fn-pointer-TYPE parameter guard entirely, which is what the pre-measurement state of `real-rust-analyzer.ts:1989` looked like once its two UNREACHABLE arms were the only thing keeping the branch honest. The edge is fabricated: `schema`, `cb`, `paren_schema` and `name` only DECLARE in a type alias — there is no body and therefore no bound-name set — so each of them must publish nothing. Caught by rust/fnptr-parameter-declares, whose four forbid rows are load-bearing because every name is `use`-imported and therefore RESOLVES (a declaration-position name only publishes a read when it also resolves, so a fixture with unresolvable names would pass with this mutant in place).",
    transform: r => ({
      ...r,
      // Simulating the guard's ABSENCE means publishing the reads it suppresses.
      // The sources are spelled the way the analyzer spells them today when a
      // declaration has no enclosing symbol — which is the defect this mutant
      // is built on top of (see the lane report's `global`-source finding).
      relationships: [
        ...(r.relationships ?? []),
        ...FN_PTR_FABRICATED.map(t => ({
          source: "global", target: t, type: "uses", confidence: 0.9, metadata: { rustSpecific: true },
        })),
      ],
    }),
  },
  {
    id: "rust/where-self-keyword-target",
    defectClass: "fabricated-endpoint",
    description:
      "2026-11-27 revert: publishes a where-bound's SUBJECT as the `Self` KEYWORD, which is the pre-fix emission (`where Self: Send` inside `impl Logger` published `references log -> Self`). `Self` names no symbol in any project, so the row can never resolve: the R10 name-surface class. Caught by rust/where-self-bound's forbid row, which is load-bearing because the fixed emitter still publishes a SUBJECT (the resolved impl type), so no positive row can distinguish the two.",
    transform: r => ({
      ...r,
      relationships: [
        ...(r.relationships ?? []),
        { source: "log", target: "Self", type: "references", confidence: 0.9, metadata: { whereBound: true } },
        { source: "Sink", target: "Self", type: "references", confidence: 0.9, metadata: { whereBound: true } },
      ],
    }),
  },
  {
    id: "rust/extern-crate-unpublished",
    defectClass: "relationship-loss",
    description:
      "2026-11-27 revert: drops the `imports` row an `extern crate` publishes, which is the pre-fix state exactly — the declaration was recorded in the imports array and published as NO relationship, so the dependency was invisible to every graph reader (22 measured sites, 0 published). Caught by rust/extern-crate-dependency's two expectation rows.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).filter(x =>
        !(x.type === "imports" && (x.metadata as any)?.moduleKind === "extern_crate")),
    }),
  },
  {
    id: "rust/prelude-macro-claim-dropped",
    defectClass: "claim-loss",
    description:
      "2026-11-27 revert: strips the `languageNamespace` claim from a PRELUDE-MACRO call (`dbg!`, `format_args!`), which is the state before the six missing prelude macros were added — the row keeps its edge and loses its only checkable terminal state (208 measured rows). Caught by rust/resolution-claims' two macro rows: they pin the claim, not the edge, so an implementation that emits the call without the claim fails.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).map(x => {
        const md: any = { ...(x.metadata ?? {}) }
        if (x.type === "calls" && (x.target === "dbg" || x.target === "format_args")) {
          delete md.languageNamespace
          delete md.languageNamespacePolicy
          delete md.languageClaimSet
        }
        return { ...x, metadata: md }
      }),
    }),
  },
  {
    id: "rust/blank-alias-binding",
    defectClass: "fabricated-name",
    description:
      "2026-11-27 revert: records `_` as the name a `use … as _` binds, which is what the import rows carried (items/importedBindings `[\"_\"]`) at 132 measured sites — a binding no Rust source can write, offered to the arbiter as the evidence an `importedName` claim may cite. Caught by rust/resolution-claims' empty-`items` pin AND its forbid row for `_`, both of which the pre-fix analyzer fails.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).map(x => {
        if (x.type !== "imports") return x
        const md: any = { ...(x.metadata ?? {}) }
        if (Array.isArray(md.items) && md.items.length === 0) {
          md.items = ["_"]
          md.importedBindings = ["_"]
        }
        return { ...x, metadata: md }
      }),
    }),
  },
  {
    id: "rust/turbofish-callee-field-read",
    defectClass: "fabricated-member",
    description:
      "RUST-D40 revert: publishes a `uses` field-read row for a TURBOFISH method call (`x.collect::<Vec<_>>()` -> `uses collect`), which is the pre-fix emission exactly — the field-expression guard tested the immediate parent and never saw the `generic_function` wrapper (606 measured rows). Caught by rust/turbofish-callee-is-a-call's forbid row, which is load-bearing because the same file's REAL field read of `map` must survive: a rule that drops every `map` row fails the positive half.",
    transform: r => ({
      ...r,
      relationships: [
        ...(r.relationships ?? []),
        ...(r.relationships ?? [])
          .filter(x => x.type === "calls" && /::</.test(String((x.metadata as any)?.qualified ?? "")))
          .map(x => ({ source: x.source, target: x.target, type: "uses", confidence: 0.9, metadata: { relationshipType: "field_access" } })),
      ],
    }),
  },
  {
    id: "rust/blanket-impl-parameter-source",
    defectClass: "fabricated-endpoint",
    description:
      "RUST-D41 revert: names a blanket impl's container and its `implements` source after the impl's own type PARAMETER (`T`), which is the pre-fix emission — `impl<T: Copy> Describe for T` published `implements T -> Describe` and `T::r#impl` (3 rows, 8 containers). A parameter is not a type: it resolves to no declaration, and the container identity collides with nothing the language declares. Caught by rust/statement-integrity-impl-extern's forbid row for `implements from T`.",
    transform: r => ({
      ...r,
      symbols: (r.symbols ?? []).map((s: any) =>
        s.kind === "impl" && s.name === "anonymous_impl" ? { ...s, name: "T::r#impl" } : s),
      relationships: (r.relationships ?? []).map(x => {
        const src = x.source === "anonymous_impl" ? "T" : x.source
        return { ...x, source: src }
      }),
    }),
  },
  {
    id: "rust/negative-impl-inverted",
    defectClass: "inverted-statement",
    description:
      "RUST-D42 revert: publishes `implements X -> Send` for a NEGATIVE impl (`impl !Send for X`), the exact opposite of what the source states. Caught by rust/statement-integrity-impl-extern's forbid row for any `implements` targeting Send — the file contains no real Send impl, so the only way that row can exist is the inversion.",
    transform: r => ({
      ...r,
      relationships: [
        ...(r.relationships ?? []),
        { source: "Unsendable", target: "Send", type: "implements", confidence: 1.0, metadata: {} },
      ],
    }),
  },
  {
    id: "rust/extern-block-declaration-exported",
    defectClass: "inverted-statement",
    description:
      "RUST-D43 revert: exports every `isDeclaration` function symbol, which republishes an `extern C { pub fn strlen(..); }` declaration as THIS FILE's publication — a false claim on the cross-language surface an inbound consumer joins on. Caught by rust/statement-integrity-impl-extern's forbid row for `exports strlen`.",
    transform: r => ({
      ...r,
      relationships: [
        ...(r.relationships ?? []),
        ...(r.symbols ?? [])
          .filter((s: any) => s.kind === "function" && (s.metadata as any)?.isDeclaration)
          .map((s: any) => ({ source: "(file)", target: s.name, type: "exports", confidence: 1.0, metadata: { rustSpecific: true } })),
      ],
    }),
  },
  {
    id: "rust/trait-where-supertrait-dropped",
    defectClass: "relationship-loss",
    description:
      "RUST-D44 revert: drops the `extends` row a trait's own `where Self: Bound` predicate publishes, which is the pre-fix state — `trait Sink where Self: Sized` states exactly what `trait Sink: Sized` states, and the edge existed nowhere in the graph (1 measured site). Caught by rust/where-self-bound's expectation row.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).filter(x => !(x.type === "extends" && (x.metadata as any)?.whereSupertrait === true)),
    }),
  },
  {
    id: "rust/written-receiver-qualifier-dropped",
    defectClass: "relationship-loss",
    description:
      "RUST-D45 revert: re-spells every qualified call target back to its bare leaf, which is the pre-fix state for a receiver whose type the SOURCE writes (`fn run(p: &Parser) { p.parse() }` -> target `parse`). Caught by rust/written-receiver-type, whose two expectation rows are exactly that shape: a member name is not identifying, and `parse`/`close`/`read` are declared on many types in any real project.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).map((x: any) => {
        if (x.type !== "calls") return x
        const q = String((x.metadata as any)?.qualified ?? "")
        return /^[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]*$/.test(q) ? { ...x, target: String(x.target).split("::").pop() } : x
      }),
    }),
  },
  {
    id: "rust/std-path-claim-dropped",
    defectClass: "claim-loss",
    description:
      "RUST-D47 revert: removes the `rust-std-path` claim (and its written-root evidence) from every row, which is the pre-fix state — `std::collections::HashMap` published `references -> HashMap` with no claim at all (274 measured rows). Caught by rust/std-path-claim's three expectation rows AND by the claim census, whose C1 fails when a claim class fires zero times.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).map((x: any) => {
        const md: any = { ...((x.metadata as any) ?? {}) }
        if (md.languageClaimSet === "rust-std-path") {
          delete md.languageNamespace
          delete md.languageNamespacePolicy
          delete md.languageClaimSet
          delete md.languageNamespaceWrittenRoot
        }
        return { ...x, metadata: md }
      }),
    }),
  },
  {
    id: "rust/claim-by-spelling-shape",
    defectClass: "fabricated-claim",
    description:
      "RUST-D47's DECOY, stated as a mutant: claims every unclaimed `references` row as a system-namespace row, i.e. treats 'this name has no declaration here' as 'this name is the language's'. That is the laundering hole the claim exists inside of — the claim is only honest because the SOURCE SPELLED the system root. Caught twice: rust/std-path-claim's forbid row (the local module `mymod::Thing` must never be claimed) and the claim census's C7 control.",
    transform: r => ({
      ...r,
      relationships: (r.relationships ?? []).map((x: any) => {
        if (x.type !== "references") return x
        const md: any = { ...((x.metadata as any) ?? {}) }
        if (!md.languageClaimSet && !md.packageScope && !md.importedName && !md.projectFile) {
          md.languageNamespace = [String(x.target), "std", "core", "alloc"]
          md.languageNamespacePolicy = "strict-absent"
          md.languageClaimSet = "rust-std-path"
          md.languageNamespaceWrittenRoot = "std"
        }
        return { ...x, metadata: md }
      }),
    }),
  },
]

/** The parameter names that DECLARE inside the fn-pointer type aliases of
 *  `rust/fnptr-parameter-declares`. Fabricating a read for each one is what the
 *  removed guard used to do. `name` is in the list because the `extern "C"` type
 *  alias declares it too; the fixture's positive control reads the same imported
 *  leaf from a real function body under a DIFFERENT source (`control`), so this
 *  cannot be satisfied by the control and the fixture cannot pass with the
 *  mutant in place. */
const FN_PTR_FABRICATED = ["schema", "cb", "paren_schema", "name"]

async function realAnalyzer(): Promise<any> {
  const mod: any = await import("../../src/ast/real-rust-analyzer")
  return new mod.RealRustAnalyzer()
}

const base = await runLang("rust")
const real = await realAnalyzer()
console.log(`rust lane mutants — baseline: ${base.pass} pass / ${base.fail} fail\n`)

let survivors = 0
for (const m of MUTANTS) {
  const mutant = {
    analyze: async (...args: any[]) => m.transform(await real.analyze(...args)),
    transform: m.transform,
  }
  const mutated = await runLang("rust", mutant)
  const baseProblems = base.details.reduce((a: number, d: any) => a + (d.problems?.length ?? 0), 0)
  const mutProblems = mutated.details.reduce((a: number, d: any) => a + (d.problems?.length ?? 0), 0)
  const caught = mutated.fail > base.fail || mutProblems > baseProblems
  const caughtBy = mutated.details
    .filter((d: any) => !d.ok)
    .map((d: any) => d.fixture)
    .filter((f: string) => !base.details.some((bd: any) => !bd.ok && bd.fixture === f))
    .join(", ")
  if (!caught) survivors++
  console.log(`${caught ? "CAUGHT  " : "SURVIVED"}  ${m.id}`)
  console.log(`           ${base.fail} -> ${mutated.fail} fixture failures${caughtBy ? "; new failures: " + caughtBy : ""}`)
  if (!caught) console.log(`           ${m.description}`)
}
console.log(`\n${MUTANTS.length - survivors}/${MUTANTS.length} caught, ${survivors} survivors`)
console.log("NOTE: these four+two mutants are NOT registered in script/m14/mutate-analyzer.ts (MASTER-owned).")
process.exitCode = survivors === 0 ? 0 : 1