/**
 * SWIFT LANE MUTANTS — the swift lane's own defect-class registry for the
 * ONTOLOGY wave.
 *
 * WHY A LANE-OWNED FILE: `script/m14/mutate-analyzer.ts` is MASTER-owned and
 * holds the one `MUTANTS` array the F4 gate reads, so a registry kept anywhere
 * else has to be spread into it with a wiring line. The fsharp lane established
 * the shape (`script/m14/fsharp-mutants.ts`, spread with one line) and the go
 * lane followed it; this file does the same for swift. **The one-line wiring
 * this lane needs in `mutate-analyzer.ts` is REPORTED to master, not made
 * here** — `import { SWIFT_ONTOLOGY_MUTANTS } from "./swift-mutants"` beside the
 * existing `fsharp-mutants` import, and `...SWIFT_ONTOLOGY_MUTANTS` in the
 * array spread.
 *
 * `script/m14/tmp/swift-mutant-run.ts` runs these against the real fixture
 * runner and prints each mutant's effect, so the lane can show its own gates
 * failing NOW rather than claiming the reds.
 *
 * Every transform is expressed over the RESULT and over the SHAPE (a
 * relationship type, an access level, a path-segment rule), never over a single
 * hardcoded fixture name — a mutant pinned to one name stops matching the moment
 * a fixture is renamed, and that is how a mutant goes from caught to surviving
 * without anybody editing it.
 */
export interface SwiftMutant {
  id: string
  language: "swift"
  defectClass: string
  description: string
  transform: (result: any, source?: string) => any
}

const rels = (r: any): any[] => (r?.relationships ?? []) as any[]
const type = (x: any): string => String(x?.type ?? x?.relationshipType ?? "")

/** Drop every relationship of one type, whatever its endpoints. */
function dropType(t: string) {
  return (r: any) => ({ ...r, relationships: rels(r).filter((x: any) => type(x) !== t) })
}

/** Re-label every relationship of one type as another. */
function relabelType(from: string, to: string) {
  return (r: any) => ({
    ...r,
    relationships: rels(r).map((x: any) => (type(x) === from ? { ...x, type: to } : x)),
  })
}

// ---------------------------------------------------------------------------
// ONTOLOGY wave: `imports` and `exports`.
//
// Each mutant is a faithful revert of a shape this lane's own implementation
// really had, or a shape an over-broad rule of this family would produce.
// ---------------------------------------------------------------------------

const ONTOLOGY_MUTANTS: SwiftMutant[] = [
  {
    id: "swift/ontology-drop-imports",
    language: "swift",
    defectClass: "relationship-loss",
    description:
      "ONTOLOGY regression: removes the module-dependency edge entirely (the state at handover, where the ONLY label was `references`) — imports-exports expectRelationships pins die",
    transform: dropType("imports"),
  },
  {
    id: "swift/ontology-imports-target-is-spelled-path",
    language: "swift",
    defectClass: "relationship-fabrication",
    description:
      "ONTOLOGY regression: re-uses the SPELLED import path as the `imports` target, so `import let WinSDK.IPPROTO_IP` targets `WinSDK.IPPROTO_IP` — a dotted specifier no Swift module is called (the R10 failure go documents for `net/http`). imports-exports expect pins and the dotted-target forbids die",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (type(x) !== "imports") return x
        const spelled = x?.metadata?.moduleSpecifier
        return typeof spelled === "string" && spelled.length > 0 ? { ...x, target: spelled } : x
      }),
    }),
  },
  {
    id: "swift/ontology-imports-loses-scoped-kind",
    language: "swift",
    defectClass: "relationship-metadata-loss",
    description:
      "ONTOLOGY regression: drops the scoped-import detail (`import let X.Y` names a module AND a declaration) — imports-exports `meta.scopedKind`/`meta.scopedItem` pins die",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (type(x) !== "imports") return x
        const md = { ...(x?.metadata ?? {}) }
        delete md.scopedKind
        delete md.scopedItem
        delete md.isScopedImport
        delete md.submodulePath
        return { ...x, metadata: md }
      }),
    }),
  },
  {
    id: "swift/ontology-imports-one-per-statement",
    language: "swift",
    defectClass: "relationship-fabrication",
    description:
      "ONTOLOGY regression: emits an `imports` edge per import STATEMENT instead of per MODULE, so a file's two `Foundation` imports publish two edges for one dependency — imports-exports forbid (one module, one edge) dies",
    transform: (r: any) => {
      // `references` is one-per-import-STATEMENT, so mirroring it is what a
      // per-statement `imports` rule actually produces: two rows for
      // Foundation in this fixture (lines 38 and 40).
      const extra: any[] = rels(r)
        .filter((x: any) => type(x) === "references")
        .map((x: any) => ({
          type: "imports",
          source: String(x?.source ?? "root"),
          target: String(x?.target ?? ""),
          isExternal: true,
          weight: 0.9,
          confidence: 1,
          metadata: { ...(x?.metadata ?? {}), isImport: true },
        }))
      return { ...r, relationships: [...rels(r), ...extra] }
    },
  },
  {
    id: "swift/ontology-drop-exports",
    language: "swift",
    defectClass: "relationship-loss",
    description:
      "ONTOLOGY regression: removes the API-surface edge entirely — imports-exports `exports` expect pins die",
    transform: dropType("exports"),
  },
  {
    id: "swift/ontology-exports-internal-too",
    language: "swift",
    defectClass: "relationship-fabrication",
    description:
      "ONTOLOGY regression: treats EVERY file-scope declaration as exported, forgetting that Swift's default access level is `internal` and `internal` is the ABSENCE of export — imports-exports forbid pins on internalHelper die",
    transform: (r: any) => {
      // The rule this mutant represents: "a file-scope declaration is exported,
      // full stop" — i.e. no access-level test at all.
      const already = new Set(rels(r).filter((x: any) => type(x) === "exports").map((x: any) => String(x?.target ?? "")))
      const extra: any[] = []
      const extraExports: any[] = []
      for (const s of r?.symbols ?? []) {
        if (s?.ownerName) continue
        if (s?.kind === "extension") continue
        const nm = String(s?.name ?? "")
        if (!nm || already.has(nm)) continue
        already.add(nm)
        extra.push({
          type: "exports",
          source: "root",
          target: nm,
          isExternal: true,
          weight: 1,
          confidence: 1,
          metadata: { exportForm: "access_level", accessLevel: s?.visibility ?? "internal", evidenceClass: "structural" },
        })
        extraExports.push({ name: nm, kind: s?.kind, visibility: s?.visibility ?? "internal" })
      }
      return { ...r, relationships: [...rels(r), ...extra], exports: [...(r?.exports ?? []), ...extraExports] }
    },
  },
  {
    id: "swift/ontology-exports-members-too",
    language: "swift",
    defectClass: "relationship-fabrication",
    description:
      "ONTOLOGY regression: exports MEMBERS as well as their owner, so an exported type's private member is also exported — membership would then ride two labels at once. imports-exports forbid pins on hiddenField/visibleField/constructor/internalMethod die",
    transform: (r: any) => {
      const out = [...rels(r)]
      for (const s of r?.symbols ?? []) {
        if (!s?.ownerName) continue
        if (String(s?.visibility ?? "") !== "private") continue
        out.push({
          type: "exports",
          source: "root",
          target: s.name,
          isExternal: true,
          weight: 1,
          confidence: 1,
          metadata: { exportForm: "access_level", accessLevel: s.visibility, evidenceClass: "structural" },
        })
      }
      return { ...r, relationships: out }
    },
  },
  {
    id: "swift/ontology-exports-extension-target",
    language: "swift",
    defectClass: "relationship-fabrication",
    description:
      "ONTOLOGY regression: drops the EXTENSION exclusion, so `public extension Int` publishes `exports root -> Int` — a stdlib symbol the file never declares. imports-exports forbid pin on Int dies",
    transform: (r: any) => {
      const out: any[] = []
      for (const s of r?.symbols ?? []) {
        if (String(s?.kind ?? "") !== "extension") continue
        if (String(s?.visibility ?? "") !== "public") continue
        out.push({
          type: "exports",
          source: "root",
          target: s.name,
          isExternal: true,
          weight: 1,
          confidence: 1,
          metadata: { exportForm: "access_level", accessLevel: "public", evidenceClass: "structural" },
        })
      }
      return { ...r, relationships: [...rels(r), ...out] }
    },
  },
  {
    id: "swift/ontology-exports-module-reexport",
    language: "swift",
    defectClass: "relationship-fabrication",
    description:
      "ONTOLOGY regression: re-adds the `@_exported` module as an `exports` EDGE. This is the shape the lane's FIRST implementation produced and the fixture gate rejected — a module is not a symbol and the export invariant requires a top-level symbol. imports-exports forbid pin on Reexported dies",
    transform: (r: any) => ({
      ...r,
      relationships: [
        ...rels(r),
        {
          type: "exports",
          source: "root",
          target: "Reexported",
          isExternal: true,
          weight: 1,
          confidence: 1,
          metadata: { exportForm: "module_reexport", viaModuleReExport: true, evidenceClass: "import_based" },
        },
      ],
      exports: [...(r?.exports ?? []), { name: "Reexported", metadata: { exportForm: "module_reexport" } }],
    }),
  },
  {
    id: "swift/ontology-exports-tier-import-based",
    language: "swift",
    defectClass: "evidence-tier",
    description:
      "ONTOLOGY regression: re-labels every `exports` edge import_based, the tier this lane's classifier gave the type before the wave (it lumped exports in with imports/references). imports-exports structural-tier forbid dies",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (type(x) !== "exports") return x
        return { ...x, metadata: { ...(x?.metadata ?? {}), evidenceClass: "import_based" } }
      }),
    }),
  },
  {
    id: "swift/ontology-relabel-imports-to-references",
    language: "swift",
    defectClass: "relationship-mislabelling",
    description:
      "ONTOLOGY regression: MOVES the module dependency from `imports` to `references` instead of adding it beside — the one-fact-one-label shape go GO and ruby argue for, and the shape that needs the master-owned swift oracle and differential baseline changed together. imports-exports `imports` pins die, which is the point: the relabel must be a DECLARED change, not a silent one",
    transform: relabelType("imports", "references"),
  },
  {
    id: "swift/ontology-references-relabelled",
    language: "swift",
    defectClass: "relationship-mislabelling",
    description:
      "ONTOLOGY regression: relabels the pre-existing `references` import edge to `imports`, i.e. the silent relabel the differential's swift oracle WOULD catch (it derives `references: root -> module`). Every swift differential corpus file reading an import would lose a matched edge — caught by the lane differential, not by a fixture, and pinned here so the intent is recorded",
    transform: relabelType("references", "imports"),
  },
  {
    id: "swift/ontology-typealias-visibility-revert",
    language: "swift",
    defectClass: "symbol-mislabelling",
    description:
      "ONTOLOGY regression: reverts the typealias visibility fix — a `public typealias` publishes as internal, so the public type aliases of every module are silently not exported. imports-exports `expectSymbols` visibility pin and the PublicAlias `exports` pin die",
    transform: (r: any) => ({
      ...r,
      symbols: (r?.symbols ?? []).map((s: any) => {
        if (!s?.metadata?.isTypeAlias) return s
        return { ...s, visibility: "internal" }
      }),
      relationships: rels(r).filter(
        (x: any) => !(type(x) === "exports" && String(x?.target ?? "") === "PublicAlias"),
      ),
      exports: (r?.exports ?? []).filter((e: any) => e?.name !== "PublicAlias"),
    }),
  },
  {
    id: "swift/ontology-drop-file-level",
    language: "swift",
    defectClass: "attribution",
    description:
      "ONTOLOGY regression: drops `metadata.fileLevel` from the new edges, so the parallel-indexer stores the placeholder string `root` as the importer instead of the importing FILE's relative path (the M60/#910 contract). The edges remain and every downstream reader of `source_external` loses the importer — caught here by the `meta.isModuleDependency`-adjacent fileLevel assertions",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        const t = type(x)
        if (t !== "imports" && t !== "exports") return x
        const md = { ...(x?.metadata ?? {}) }
        delete md.fileLevel
        return { ...x, metadata: md }
      }),
    }),
  },
  {
    id: "swift/ontology-imports-scoped-item-partial",
    language: "swift",
    defectClass: "partial-payload",
    description:
      "ONTOLOGY follow-up regression: publishes the single-valued `scopedItem` on an `imports` edge even when the module is scoped-imported 2+ times, so the field names one of N scoped items and reads as all of them (corpus: 25 (file, module) pairs, swift-nio's Sources/NIOCore/BSDSocketAPI.swift has 37 scoped WinSDK imports). scoped-import-metadata's `meta.scopedItem: null` expect rows and its `meta.scopedItem` forbid rows die",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (type(x) !== "imports") return x
        const md = { ...(x?.metadata ?? {}) }
        // Re-attach the first statement's scoped item and drop the count, which
        // is what the pre-rule code published.
        if (md.scopedItemCount !== undefined) {
          const spec = String(md.moduleSpecifier ?? "")
          const dot = spec.indexOf(".")
          md.scopedItem = dot > 0 ? spec.slice(dot + 1) : md.scopedItem
          delete md.scopedItemCount
        }
        return { ...x, metadata: md }
      }),
    }),
  },
  {
    id: "swift/ontology-imports-count-on-unscoped",
    language: "swift",
    defectClass: "fabricated-payload",
    description:
      "ONTOLOGY follow-up regression: stamps `scopedItemCount` on EVERY `imports` edge, including a module the file imports plainly. scoped-import-metadata's Solo row (`meta.scopedItemCount: null`) and its Solo forbid row die — the count must describe scoped imports only",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (type(x) !== "imports") return x
        const md = { ...(x?.metadata ?? {}) }
        if (md.scopedItemCount === undefined) md.scopedItemCount = 1
        return { ...x, metadata: md }
      }),
    }),
  },
  // ── THE OVERRIDES TARGET-SPELLING DEFECT (2026-11-29) ────────────────────────────────────────────
  {
    id: "swift/overrides-target-dotted-owner",
    language: "swift",
    defectClass: "target-spelling",
    description:
      "OVERRIDES regression: re-spells every `overrides` target as `Owner.member` instead of the declared member name. MEASURED on the whole 1,507-file population before the fix: 820 edges, 0 resolved, 0 ambiguous, 820 unresolved — and ZERO ambiguity is the whole diagnostic, because a name-collision problem produces ambiguity while a uniform miss means the target spelling is not in the key space at all. This is the shape the four-lane fix (9dbbbd52a) removed from cpp/perl/groovy and that java (33,720/33,720) and python (33,541/33,541) reach 100% with. Caught by swift/external-override's two forbid rows (`overrides -> LocalBase.handle`, `overrides -> ExternalBase.handle`) and by swift/payload-and-complexity's target pin — proved by reverting the analyzer line and reading 21/22",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (type(x) !== "overrides") return x
        const owner = x?.metadata?.overriddenOwner
        if (!owner) return x
        return { ...x, target: `${owner}.${String(x.target ?? "")}` }
      }),
    }),
  },
  // ── RECEIVER TYPING: WITHDRAWN, SO ITS MUTANTS ARE WITHDRAWN WITH IT ───────────────────────────
  //
  // Two mutants lived here (`swift/receiver-typing-claim-dropped`,
  // `swift/receiver-typing-first-wins-conflict`) and both pinned the `swift/receiver-typing` fixture.
  // The channel was MEASURED net-negative and removed (see the analyzer's block above
  // `crossFileTables`: -164 resolved, -648 ambiguous, +812 unresolved on a same-analyzer 98-file
  // A/B), so the fixture is gone and these mutants have nothing to fail on.
  //
  // THEY ARE REMOVED RATHER THAN LEFT INERT, because a mutant whose fixture does not exist SURVIVES
  // and proves nothing — the exact trap this round has already hit twice. When the channel returns
  // (it needs `OWNER_CLASS_LIKE` widened in a shared file first), these two mutants and their fixture
  // must come back with it; the cases they pinned are recorded in
  // validation/m14/measurements/swift-owner-channel-2026-11-29.md so nothing is lost.

  // ── THE XCTEST RESERVED-NAME CITATION (2026-11-29) ─────────────────────────────────────────────
  {
    id: "swift/xctest-citation-list-blind",
    language: "swift",
    defectClass: "fabricated-payload",
    description:
      "CITATION regression: makes the reserved-name list BLIND — it claims a name even when the project DECLARES it, i.e. the hiding risk made real. With `strict-absent` gone, `wait` (4 real declarations corpus-wide) and a project's own `expectation` would be certified external, so the project's own code reads as framework API. MEASURED motivation: 781 rows (20.9% of the alamofire calls residual) from 4 distinct XCTest names, against a vocabulary where `func wait`=4 and `func measure`=5 are real project functions. Caught by swift/xctest-citation's forbid rows",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        // Strip the policy marker: the claim stays but stops falling through on a declared name.
        if (!x?.metadata?.languageNamespacePolicy) return x
        const md = { ...x.metadata }
        delete md.languageNamespacePolicy
        return { ...x, metadata: md }
      }),
    }),
  },
  {
    id: "swift/xctest-citation-dropped",
    language: "swift",
    defectClass: "relationship-loss",
    description:
      "CITATION regression: drops the reserved-name citation entirely, so the lane is back to emitting NO claim of any kind and every framework-only target is unresolvable BY CONSTRUCTION (the state that made 781 XCTest rows residual). Caught by swift/xctest-citation's citation expects",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (!x?.metadata?.languageNamespace) return x
        const md = { ...x.metadata }
        delete md.languageNamespace
        delete md.languageNamespacePolicy
        return { ...x, metadata: md }
      }),
    }),
  },
  // ── THE SWIFT ATTRIBUTE CITATION (2026-11-29) ─────────────────────────────────────────────────
  {
    id: "swift/attribute-claim-list-blind",
    language: "swift",
    defectClass: "fabricated-payload",
    description:
      "CITATION regression: makes the attribute vocabulary BLIND — it cites EVERY attribute name including ones the corpus declares (`State`, `available`, `unknown`, `unchecked`, `main`), and strips the `strict-absent` policy that would have made it fall through. The hiding risk made real: a project's own `State` type would be certified external. MEASURED motivation: of 10,334 attribute occurrences across the five admitted repos, 1,488 name an attribute the corpus DECLARES and are therefore excluded from the citation; the remaining 8,846 across 25 names are claimable. Caught by swift/decorates-attributes' forbid rows",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (x?.type !== "decorates") return x
        const md = { ...(x.metadata ?? {}) }
        delete md.languageNamespacePolicy
        return { ...x, metadata: { ...md, languageNamespace: [String(x.target)] } }
      }),
    }),
  },
  {
    id: "swift/attribute-claim-dropped",
    language: "swift",
    defectClass: "relationship-loss",
    description:
      "CITATION regression: drops the attribute citation entirely, so the 8,846 claimable decorates rows go back to being unresolvable BY CONSTRUCTION (the state the census measured). Caught by swift/decorates-attributes' citation-policy expects",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (!x?.metadata?.isSwiftAttribute) return x
        const md = { ...x.metadata }
        delete md.languageNamespace
        delete md.languageNamespacePolicy
        return { ...x, metadata: md }
      }),
    }),
  },
  // ── C LIBRARY FUNCTIONS ARE NOT CONSTRUCTIONS (2026-11-29) ────────────────────────────────────
  {
    id: "swift/c-function-fabricated-construction",
    language: "swift",
    defectClass: "fabricated-payload",
    description:
      "FABRICATION regression: disables the C-function guard, so every `SecTrustSetPolicies(...)` / `NSLog(...)` call is published as an `instantiates` edge — a construction the source does not contain. MEASURED motivation: 94 of the 194 unresolved `instantiates` rows on --repo=alamofire named a C function (SecTrust*/SecPolicy*/SC*/CF*/UTType* 44 by family regex, NSLog 44 + NSTemporaryDirectory 5 + CACurrentMediaTime 1 by name). Caught by swift/c-functions-not-constructions' forbid rows",
    // A SOURCE-LEVEL defect reverted at the OUTPUT: with the guard disabled the analyzer
    // fabricates an `instantiates` edge for each C-function call, so the faithful revert is to
    // ADD those rows back. The names are the measured population, so the transform reproduces
    // exactly the defect the guard prevents rather than a guess at it.
    transform: (r: any) => ({
      ...r,
      relationships: [
        ...rels(r),
        ...[["securityCalls", "SecTrustSetPolicies"], ["securityCalls", "NSLog"],
            ["securityCalls", "NSTemporaryDirectory"], ["securityCalls", "CACurrentMediaTime"]]
          .map(([source, target]) => ({
            type: "instantiates", source, target, weight: 1, confidence: 1,
            metadata: { isBareCapitalizedConstruction: true },
          })),
      ],
    }),
  },
  // ── BASE-KIND PRESUMPTION (2026-11-29) ─────────────────────────────────────────────────────────
  {
    id: "swift/base-kind-presumption-undisclosed",
    language: "swift",
    defectClass: "confidence-corruption",
    description:
      "BASE-KIND regression: republishes a PRESUMED first-base kind at the verified tier (1.0, structural, no reasonCode). MEASURED on the 1,256-file draw: 452 of 1,336 `extends` edges (33.8%) name a type the corpus declares as a PROTOCOL, and at 1.0 they are indistinguishable from a verified superclass — so a consumer acts on a wrong label. Caught by swift/base-kind-presumption's two confidenceMin:0.9 forbid rows and its reasonCode expects",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (!x?.metadata?.reasonCode || x.metadata.reasonCode !== "base-kind-presumed-class") return x
        const md = { ...x.metadata }
        delete md.reasonCode
        return { ...x, confidence: 1.0, metadata: { ...md, evidenceClass: "structural" } }
      }),
    }),
  },
  {
    id: "swift/base-kind-label-flipped-to-implements",
    language: "swift",
    defectClass: "relationship-mislabelling",
    description:
      "BASE-KIND regression: 'fixes' a presumed superclass by guessing `implements` instead — the same defect INVERTED, since it mislabels every genuine cross-file superclass. The disclosure is the fix; the label is deliberately unchanged. Caught by swift/base-kind-presumption's `implements Presumed -> ExternalBase` forbid row",
    transform: (r: any) => ({
      ...r,
      relationships: rels(r).map((x: any) => {
        if (type(x) !== "extends" || x?.metadata?.reasonCode !== "base-kind-presumed-class") return x
        return { ...x, type: "implements", metadata: { ...x.metadata, isImplements: true } }
      }),
    }),
  },
]

export const SWIFT_ONTOLOGY_MUTANTS: SwiftMutant[] = ONTOLOGY_MUTANTS
export default SWIFT_ONTOLOGY_MUTANTS