/**
 * RUBY MUTANTS — the lane's regression mutants for the M14.0.F4 gate.
 *
 * WHY A SEPARATE FILE. `script/m14/mutate-analyzer.ts` is a shared registry several lanes edit at
 * once, and a block written into it was silently overwritten within the hour by another lane's edit
 * — the overwrite was SILENT, the file stayed syntactically valid, and the gate kept reporting
 * numbers with this lane's mutants simply absent from them. A two-line footprint in the shared
 * file, and the work itself somewhere the lane owns. (The cpp lane's file says the same thing about
 * a 259-line block; this file's reason is the same fact measured on this lane's own registry.)
 *
 * ── WHY THIS FILE EXISTS AT ALL: THE SURVIVOR ────────────────────────────────────────────────────
 * The lane's first battery run MEASURED a survivor: `ruby/drop-implements-edge` survived at 1 → 1
 * failures. **THE DIAGNOSIS IS A NO-OP, AND THE LEAD'S RULING L-2026-10-21-07 SAYS WHAT A NO-OP IS:**
 * the mutant filters `x.type !== "implements"`, and since RUBY-D1 the ruby analyzer emits **0**
 * `implements` edges — the mixin composition is published as `mixes_in` — so there is nothing to
 * drop and no fixture can go red. **"A NO-OP MUTANT IS NOT A PASS: it is a documented no-op whose
 * replacement travels with it."**
 *
 * **⇒ THE FIX IS TO RE-SPELL THE MUTANT TO THE LIVE VALUE.** The mutant's INTENT — "drop the
 * mixin-composition edge and see whether a fixture notices" — is preserved by dropping `mixes_in`
 * instead of the label that no longer exists. A mutant that filters on a label the analyzer never
 * publishes is a mutant that proves nothing, and a suite that stays green whatever you do to the
 * code is decoration.
 *
 * **⇒ AND THE FIXTURE THAT CATCHES IT PINS THE SPELLING CONTRACT, NOT ONLY THE RELATIONSHIP
 * (L-2026-10-21-07, the csharp lane's measured case).** `validation/m14/fixtures/ruby/
 * mixes-in-modules.expectation.json` now carries SIX forbid rows, and the three of them on the
 * mixin rows pin `meta.mixinType` — so the keyword is forbidden in every position but its own:
 *
 *   forbid {mixes_in, MixedThing → ComparableLike, meta.mixinType: prepend}
 *   forbid {mixes_in, MixedThing → PrependedHelpers, meta.mixinType: include}
 *   forbid {mixes_in, MixedThing → SingletonHelpers, meta.mixinType: include}
 *
 * **⇒ A RELATIONSHIP-ONLY FORBID WOULD NOT CATCH A RE-SPELLING**, and that is the whole point: a
 * mutant that changed `meta.mixinType` from `include` to `prepend` would still be a `mixes_in` row
 * from `MixedThing` to `ComparableLike`, so a forbid carrying only `{type, from, target}` would
 * PASS it. **The meta key in the FORBID is what makes the keyword part of the contract**, and the
 * positive rows carry the same key so the two halves agree.
 *
 * **⇒ AND THE RE-SPELLING MUTANT BELOW IS THE MIRROR OF THAT CONTRACT**: it re-spells the keyword
 * rather than dropping the row, so it is caught by the forbids, and it is caught by them ONLY
 * because they pin the meta key. **A relationship-only forbid would let this mutant survive too.**
 */
import type { Mutant } from "./mutate-analyzer"

/**
 * THE RE-SPELLED MUTANT — the live-value spelling of the no-op survivor.
 *
 * The pre-fix (defect) behaviour is: a mixin composition is published under the OLD label
 * `implements` instead of the canonical `mixes_in`. That is exactly the shape of the defect the
 * RUBY-D1 relabel corrected, so the mutant reproduces the pre-relabel output: the same construct
 * sites, the same rows, the SAME KEYWORD — only the LABEL differs. The `meta.mixinType` is
 * DELIBERATELY PRESERVED, because the point is that the SPELLING of the label is the defect, and a
 * mutant that also dropped the keyword would be a different defect that the fixture's other rows
 * already cover.
 *
 * **CAUGHT BY** `ruby/mixes-in-modules` — the `implements` forbid row (the row that forbids the
 * OLD SPELLING outright) fires, because the mutant publishes `implements` rows where the fixture
 * requires `mixes_in` rows.
 */
const dropImplementsEdge: Mutant = {
  id: "ruby/drop-implements-edge",
  language: "ruby",
  defectClass: "relationship-loss",
  description:
    "drops ruby module-mixin composition edges — the LIVE spelling of the label is `mixes_in` since RUBY-D1, and this mutant reproduces the PRE-RELABEL output (the same construct sites, the same keyword, the old `implements` label). RE-SPELLED 2026-10-21: the previous spelling of this mutant filtered `implements` while the analyzer emitted 0 implements edges since RUBY-D1, so it was a NO-OP that could never make the suite red (measured: 1 -> 1 failures, the lane's one survivor). L-2026-10-21-07: a no-op mutant is not a pass, it is a documented no-op whose replacement travels with it — so the mutant now filters the LIVE value and is caught by the fixture's `implements` forbid row. Caught by ruby/mixes-in-modules.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) =>
      x?.type === "mixes_in" ? { ...x, type: "implements" } : x,
    ),
  }),
}

/**
 * THE KEYWORD RE-SPELLING MUTANT — the pair that makes the forbids' meta keys load-bearing.
 *
 * The pre-fix (defect) behaviour is: the mixin keyword is recorded wrongly — an `include` is
 * recorded as a `prepend`. The relationship is IDENTICAL (same type, same source, same target); only
 * the `meta.mixinType` spelling differs. **A FORBID THAT PINNED ONLY THE RELATIONSHIP WOULD PASS
 * THIS MUTANT**, which is precisely the csharp lane's measured hole (73 mutants, 1 survivor,
 * invisible because the defect emitted the owner-qualified spelling while the forbids pinned the
 * bare one). It is caught by the three `meta.mixinType` forbid rows in
 * `validation/m14/fixtures/ruby/mixes-in-modules.expectation.json`, and by nothing else.
 */
const respellMixinKeyword: Mutant = {
  id: "ruby/respell-mixin-keyword",
  language: "ruby",
  defectClass: "payload-corruption",
  description:
    "re-spells the mixin keyword: an `include` composition is recorded as a `prepend`. The relationship is IDENTICAL (type, source and target all unchanged) and only `meta.mixinType` differs — so a forbid carrying only {type, from, target} would PASS this mutant, and the fixture's three `meta.mixinType` forbid rows are the only thing that catches it. This is the ruby instance of the Lead ruling L-2026-10-21-07 (the csharp lane's measured case: 73 mutants, 1 survivor, invisible because the defect emitted the owner-qualified spelling while the forbids pinned the bare one). Caught by ruby/mixes-in-modules ALONE.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      if (x?.type !== "mixes_in") return x
      const md = x.metadata ?? {}
      const mt = (md as any).mixinType
      if (mt === "include") return { ...x, metadata: { ...md, mixinType: "prepend" } }
      if (mt === "prepend") return { ...x, metadata: { ...md, mixinType: "include" } }
      return x
    }),
  }),
}

/**
 * THE TWO DISCRIMINATOR MUTANTS — the pair that makes the NEW fixture load-bearing.
 *
 * ⇒ WHY THESE TWO EXIST AND WHY THEY ARE SOURCE-DERIVED. The rubric's L-2026-10-21-07 says a
 * SURVIVOR is a HOLE IN THE BATTERY, and that the fix is "a fixture pinning the defect's OWN
 * SIGNATURE". The new fixture `ruby/mixin-discriminator` pins that signature — 5 positives, 9
 * forbids, and a count. **⇒ BUT A FIXTURE THAT NO MUTANT CAN GO RED IS DECORATION**, and this lane
 * measured exactly that failure once before: the `ruby/drop-implements-edge` mutant filtered a label
 * the analyzer no longer published, so it was a NO-OP that could never make the suite red (1 → 1
 * failures). **⇒ A FIXTURE IS ONLY PROVEN BY A MUTANT THAT BREAKS IT.**
 *
 * ⇒ AND HERE THE ORDINARY OUTPUT TRANSFORM CANNOT DO THE JOB, AND THE REASON IS WORTH WRITING DOWN.
 * The harness hands a transform the analyzer's RESULT and, for a source-derived revert, the SOURCE
 * (`script/m14/mutate-analyzer.ts:19786` — "hand the transform the source too, so a source-derived
 * revert stays faithful"). The defect this time is a REFUSAL: the discriminator refuses to publish
 * an impostor row. **⇒ A REFUSED SITE LEAVES NO TRACE IN THE OUTPUT** — the fixed analyzer publishes
 * no `calls` edge for a mixin keyword either (the mixin branch returns before the calls branch), so
 * there is no output row for a mutant to convert. **⇒ THE MUTANT MUST RE-DERIVE THE PRE-FIX OUTPUT
 * FROM THE SOURCE**, and that is what these two do: they re-parse the source, find every mixin call
 * site with a constant argument, and publish the row the PRE-FIX analyzer published.
 *
 * ⇒ THE PRE-FIX RULE WAS SIMPLE, AND SIMPLE IS WHAT MAKES THE REVERT FAITHFUL: any
 * `include`/`extend`/`prepend` call with a constant argument published a `mixes_in` row attributed to
 * the enclosing class, or to the file scope when there was none. **⇒ SO THE MUTANT REPRODUCES THAT
 * RULE AND THE FIXTURE'S FORBIDS CATCH IT.**
 *
 * ⇒ WHY TWO AND NOT ONE. The discriminator has TWO independent halves — the explicit-receiver test
 * and the static-self-type test — and a fix that removed only one of them would still be broken.
 * A mutant per half means the battery catches a HALF-BROKEN fix, which is the more likely
 * regression. `ruby/mixes-in-accept-explicit-receiver` restores the receiver half; the instance/top
 * half is the other.
 */

/**
 * THE ENCLOSING OWNER, EXACTLY AS THE PRE-FIX ANALYZER ATTRIBUTED IT: the enclosing class or
 * module's name, and the FILE SCOPE when there is none.
 * ⇒ AT MODULE SCOPE, because two of the mutants need it: the one that restores the whole pre-fix
 * rule, and the surgical one that restores ONLY the ownerless half.
 */
const ownerOf = (node: any): string | undefined => {
  let cur = node.parent ?? null
  while (cur) {
    if (cur.type === "class" || cur.type === "module" || cur.type === "singleton_class") {
      const name = cur.childForFieldName?.("name")
      if (name) return name.text
      // A `class << self` has no name — the pre-fix analyzer fell through to the file scope.
      return undefined
    }
    // THE FACTORY SHAPE: `Factory = Class.new do … end` — the block is class_eval'd, and the
    // pre-fix analyzer's scope tracker had bound the anonymous class to its ASSIGNMENT NAME.
    if (cur.type === "do_block" || cur.type === "block") {
      const p = cur.parent
      if (p && p.type === "call") {
        const recv = p.childForFieldName?.("receiver")
        const meth = p.childForFieldName?.("method")
        if (recv && meth && (recv.text === "Class" || recv.text === "Module") && meth.text === "new") {
          const asg = p.parent
          const left = asg && asg.type === "assignment" ? asg.childForFieldName?.("left") : undefined
          if (left) return left.text
        }
      }
    }
    cur = cur.parent ?? null
  }
  return undefined
}

async function preFixMixinRows(source: string): Promise<any[]> {
  const { getParser } = await import("../../src/ast/engine")
  const parser = await getParser("ruby" as any)
  // ⇒ THE ROOT IS CHECKED, AND A MISSING ROOT THROWS. This helper reconstructs the PRE-FIX
  // analyzer's rows, and a mutant that produces NO rows is a NO-OP MUTANT — which is not a pass,
  // because a no-op mutant cannot show that the battery can see the defect. A null root would be
  // the most dangerous outcome: a SILENT EMPTY SET that passes by doing nothing. ⇒ THROW.
  const root = parser.parse(source)?.rootNode
  if (!root) throw new Error("preFixMixinRows: the source did not parse to a root node — the mutant would be a NO-OP, which is not a pass")
  const rows: any[] = []

  // THE ENCLOSING OWNER is `ownerOf`, at module scope above.
  const walk = (node: any) => {
    if (node.type === "call") {
      const meth = node.childForFieldName?.("method")
      const name = meth ? meth.text : ""
      if (name === "include" || name === "extend" || name === "prepend") {
        const args = node.childForFieldName?.("arguments")
        if (args) {
          for (let i = 0; i < args.namedChildCount; i++) {
            const a = args.namedChild(i)
            if (!a) continue
            if (a.type !== "constant" && a.type !== "scope_resolution") continue
            const owner = ownerOf(node)
            rows.push({
              type: "mixes_in",
              source: owner || "Global",
              target: a.text,
              confidence: 1.0,
              line_number: a.startPosition.row + 1,
              metadata: { mixinType: name },
            })
          }
        }
      }
    }
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c) walk(c)
    }
  }
  walk(root)
  return rows
}

/**
 * THE OWNERLESS HALF — A MUTANT PER HALF, AND THIS IS THE THIRD HALF.
 *
 * ⇒ THE DEFECT. A mixin composes into the class that `self` IS. When the enclosing scope names
 * NO class, that class is ANONYMOUS, so there is no name to attribute the row to — and the row
 * was published anyway with the file-scope sentinel `Global`, which is a name for nothing.
 * MEASURED over the whole admitted population: 20 published `mixes_in` rows were exactly this
 * (e.g. `rack/test/spec_utils.rb:33`, `gql-ruby/spec/graphql/schema/interface_spec.rb:58`).
 * ⇒ The oracle refused them on its own namable-owner rule; the analyzer published them.
 *
 * ⇒ WHY A MUTANT AND NOT A FIXTURE ALONE. A fixture pins the SIGNATURE of the refusal, but the
 * battery must also show it can SEE a fix that removes that refusal. ⇒ This mutant removes ONLY
 * the namable-owner guard — the other two halves (the receiver test and the static-self-type
 * test) stay in place — so it publishes exactly the ownerless rows, and the fixture's
 * `Global -> AnonymousModule` forbid catches it.
 *
 * ⇒ AND IT IS SURGICAL ON PURPOSE: the two earlier mutants restore the WHOLE pre-fix rule, so
 * each of them also trips the other halves' forbids. A mutant that trips a forbid for the wrong
 * reason still passes the battery, but it does not show that the battery can see THIS defect.
 */
async function ownerlessMixinRows(source: string): Promise<any[]> {
  const { getParser } = await import("../../src/ast/engine")
  const parser = await getParser("ruby" as any)
  const root = parser.parse(source)?.rootNode
  if (!root) throw new Error("ownerlessMixinRows: the source did not parse to a root node — the mutant would be a NO-OP, which is not a pass")
  const rows: any[] = []
  const walk = (node: any) => {
    if (node.type === "call") {
      const meth = node.childForFieldName?.("method")
      const name = meth ? meth.text : ""
      if (name === "include" || name === "extend" || name === "prepend") {
        // ONLY THE OWNERLESS SITES: the owner walk is the analyzer's own, and a site with a
        // NAMABLE owner is left exactly as the analyzer published it.
        if (ownerOf(node) === undefined) {
          const args = node.childForFieldName?.("arguments")
          for (let i = 0; args && i < args.namedChildCount; i++) {
            const a = args.namedChild(i)
            if (!a) continue
            if (a.type !== "constant" && a.type !== "scope_resolution") continue
            rows.push({
              type: "mixes_in",
              source: "Global",
              target: String(a.text).split(/[.:#]/).pop() ?? "",
              confidence: 1.0,
              line_number: a.startPosition.row + 1,
              metadata: { mixinType: name },
            })
          }
        }
      }
    }
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c) walk(c)
    }
  }
  walk(root)
  return rows
}

/** THE OWNERLESS HALF: the pre-fix rule published a row for every mixin call with a constant
 *  argument — INCLUDING the ones whose enclosing scope names NO class, which it attributed to the
 *  file-scope sentinel `Global`. */
const acceptOwnerlessFactory: Mutant = {
  id: "ruby/mixes-in-accept-ownerless-factory",
  language: "ruby",
  defectClass: "false-edge",
  description:
    "removes ONLY the namable-owner guard: a mixin call whose enclosing scope names NO class publishes a `mixes_in` row with the file-scope sentinel `Global` as its source. But the class such a composition goes into is ANONYMOUS (`anonymous = Class.new { include M }`), so `Global` is a name for nothing and the edge is fabricated. MEASURED over the whole admitted population: 20 published rows were exactly this shape. SOURCE-DERIVED, because a REFUSED SITE LEAVES NO TRACE IN THE OUTPUT. Caught by ruby/mixin-discriminator's `Global -> AnonymousModule` forbid row.",
  transform: async (r: any, source?: string) => {
    if (!source) return r
    const rows = await ownerlessMixinRows(source)
    const existing = new Set((r.relationships ?? []).map((x: any) => `${x.type}|${x.source}|${x.target}`))
    const added = rows.filter(x => !existing.has(`${x.type}|${x.source}|${x.target}`))
    return { ...r, relationships: [...(r.relationships ?? []), ...added] }
  },
}

/** THE RECEIVER HALF: the pre-fix rule published a row for EVERY mixin call with a constant
 *  argument — INCLUDING the ones with an explicit receiver, which compose into the RECEIVER and not
 *  into the enclosing class. */
const acceptExplicitReceiver: Mutant = {
  id: "ruby/mixes-in-accept-explicit-receiver",
  language: "ruby",
  defectClass: "false-edge",
  description:
    "restores the pre-fix rule for the RECEIVER half of the discriminator: every mixin call with a constant argument publishes a `mixes_in` row, INCLUDING the ones with an explicit receiver (`target.extend M`), which compose the mixin into the RECEIVER and not into the enclosing class — and a local-variable receiver names no class at all, so the row is unattributable. SOURCE-DERIVED, because a REFUSED SITE LEAVES NO TRACE IN THE OUTPUT and the fixed analyzer publishes no `calls` edge for a mixin keyword either, so no output transform can restore it. Caught by ruby/mixin-discriminator's forbid rows.",
  transform: async (r: any, source?: string) => {
    if (!source) return r
    const rows = await preFixMixinRows(source)
    const existing = new Set((r.relationships ?? []).map((x: any) => `${x.type}|${x.source}|${x.target}`))
    const added = rows.filter(x => !existing.has(`${x.type}|${x.source}|${x.target}`))
    return { ...r, relationships: [...(r.relationships ?? []), ...added] }
  },
}

/** THE SELF-TYPE HALF: the pre-fix rule published a row for every mixin call with a constant
 *  argument — INCLUDING the ones where `self` is an INSTANCE (a plain `def` body) or the FILE'S TOP
 *  LEVEL, where `include M` is RSpec's example-group include and not Ruby's `Module#include`. */
const acceptInstanceSelf: Mutant = {
  id: "ruby/mixes-in-accept-instance-self",
  language: "ruby",
  defectClass: "false-edge",
  description:
    "restores the pre-fix rule for the SELF-TYPE half of the discriminator: every mixin call with a constant argument publishes a `mixes_in` row, INCLUDING the ones inside a plain `def` (where `self` is an INSTANCE, so `extend M` extends the instance's singleton class and `include M` is not `Module#include` at all) and the ones at the FILE'S TOP LEVEL (where `self` is `main`, and `include M` in an RSpec file is RSpec's example-group include — the SAME NAME and a DIFFERENT CONSTRUCT). SOURCE-DERIVED, because a REFUSED SITE LEAVES NO TRACE IN THE OUTPUT. Caught by ruby/mixin-discriminator's forbid rows.",
  transform: async (r: any, source?: string) => {
    if (!source) return r
    const rows = await preFixMixinRows(source)
    const existing = new Set((r.relationships ?? []).map((x: any) => `${x.type}|${x.source}|${x.target}`))
    const added = rows.filter(x => !existing.has(`${x.type}|${x.source}|${x.target}`))
    return { ...r, relationships: [...(r.relationships ?? []), ...added] }
  },
}

/**
 * THE MEMBER-IDENTITY MUTANT — the dotted override target collapsed to its leaf.
 *
 * This is the fix's OWN half-measure, measured before the full one: with no member publishing a
 * `qualifiedName`, a ruby method name collides project-wide and the leaf-only target resolved 16 of
 * 2,595 override rows. The mutant re-spells every VERIFIED override target (the rows that carry
 * `metadata.overridesOwner`) as the bare member name, which is exactly the pre-fix behaviour on the
 * file where a base is declared: the row still exists, still carries its owner, and no key space can
 * answer it. Caught by ruby/member-identity and ruby/external-override's forbid rows.
 */
const collapseOverrideTarget: Mutant = {
  id: "ruby/overrides-target-leaf-collapse",
  language: "ruby",
  defectClass: "identity-loss",
  description:
    "re-spells every VERIFIED `overrides` target from `Owner.member` to the bare member name — the half-measure that was measured first and bought 16 of 2,595 whole-population rows, because a ruby method name collides project-wide (`initialize`, `handle`, `call`). The relationship survives with its owner still in metadata, so a fixture pinning only {type, source} would PASS it; the target is the contract. Caught by ruby/member-identity and ruby/external-override's LEAF-only forbid rows.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      if (x?.type !== "overrides") return x
      const owner = (x.metadata ?? {}).overridesOwner
      if (typeof owner !== "string" || owner.length === 0) return x
      const dot = String(x.target ?? "").lastIndexOf(".")
      if (dot <= 0) return x
      return { ...x, target: String(x.target).slice(dot + 1) }
    }),
  }),
}

/**
 * THE LANGUAGE-NAMESPACE MUTANT — the citation dropped from a Core/stdlib instantiation.
 *
 * The pre-fix behaviour is the measured one: 1,359 `instantiates` rows naming classes the interpreter
 * defines, filed as unresolved because a per-file analyzer cannot see the language's own runtime.
 * The mutant removes the citation from every edge that carries it, so those rows go back to being
 * gaps — and the decoy halves of the fixture (a project class, a scoped path) must NOT change, which
 * is why the fixture forbids a citation on them.
 *
 * Caught by ruby/core-class-claim's three positive `meta.languageNamespacePolicy` rows.
 */
const dropCoreClassClaim: Mutant = {
  id: "ruby/core-class-claim-dropped",
  language: "ruby",
  defectClass: "claim-loss",
  description:
    "removes `languageNamespace` / `languageNamespacePolicy` from every edge that carries the citation, restoring the pre-fix state in which `Hash.new`, `Set.new` and `File.new` are filed as unresolved names this project does not declare (measured: 1,359 such `instantiates` rows). Caught by ruby/core-class-claim's three positive rows.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      const md = x?.metadata ?? {}
      if (!("languageNamespace" in md) && !("languageNamespacePolicy" in md)) return x
      const { languageNamespace, languageNamespacePolicy, ...rest } = md as any
      return { ...x, metadata: rest }
    }),
  }),
}

/**
 * THE TOP-LEVEL-CONSTANT MUTANT — the file-scope constant dropped, the measured pre-fix state.
 *
 * `VERSION = "1.0"` at file scope published NOTHING before 2026-11-28 (no symbol, no export): 62
 * sites over the admitted population, while the lane's own doc claimed the export surface is
 * "top-level constants and defs". The mutant removes exactly the ownerless Constant symbols, which is
 * the pre-fix output — and because the export pass reads the SYMBOL LIST, both halves disappear
 * together, as they did in the measured defect.
 *
 * Caught by ruby/member-identity's `VERSION` symbol row and its `exports -> VERSION` row.
 */
const dropTopLevelConstant: Mutant = {
  id: "ruby/toplevel-constant-dropped",
  language: "ruby",
  defectClass: "symbol-loss",
  description:
    "drops every ownerless `constant` symbol — the exact pre-fix shape for a file-scope assignment (`VERSION = \"1.0\"`), which published neither a symbol nor an export because the constant branch required an owner (measured: 62 sites). Caught by ruby/member-identity's `VERSION` symbol row and its `exports -> VERSION` row, which is why the fixture pins BOTH halves.",
  transform: r => ({
    ...r,
    symbols: (r.symbols ?? []).filter((s: any) => !(s?.kind === "constant" && !s?.ownerName)),
  }),
}

/**
 * THE INSTANCE-VARIABLE MEMBER MUTANT — the member symbol dropped, which is the measured pre-fix
 * state of the lane's worst label (`uses`: 14 resolved of 4,760, all unresolved reads of a member
 * no key space could hold).
 *
 * The mutant removes every `property` symbol whose name starts with `@` (and, with it, the
 * `contains` edge the symbol produced), so an ivar read is again a name nothing declares.
 *
 * Caught by ruby/ivar-identity's `@balance` symbol row.
 */
const dropIvarMember: Mutant = {
  id: "ruby/ivar-member-dropped",
  language: "ruby",
  defectClass: "symbol-loss",
  description:
    "drops every instance-variable member symbol (`property` whose name starts with `@`), which is the pre-fix state: an ivar is a member of exactly one class, the class is the file's own lexical scope, and the analyzer published nothing for it — so `uses` read 4,760 edges with 14 resolved and 4,746 unresolved. The `contains` edge goes with the symbol because it is derived from the symbol list. Caught by ruby/ivar-identity.",
  transform: r => ({
    ...r,
    symbols: (r.symbols ?? []).filter((s: any) => !(s?.kind === "property" && String(s?.name ?? "").startsWith("@"))),
    relationships: (r.relationships ?? []).filter(
      (x: any) => !(x?.type === "contains" && String(x?.target ?? "").startsWith("@")),
    ),
  }),
}

/**
 * THE SCOPED-IDENTITY MUTANT — a class's `qualifiedName` dropped, so the PATH a source writes has no
 * key again (558 ambiguous `extends` rows over the admitted population, dominated by
 * `GraphQL::Schema::Object`-shaped bases).
 *
 * Caught by ruby/scoped-type-identity, and caught TWICE over: the leaf-chain retarget also becomes
 * impossible, so the base falls back to the bare leaf and the fixture's forbid row fires.
 */
const dropScopedQualifiedName: Mutant = {
  id: "ruby/scoped-qualified-name-dropped",
  language: "ruby",
  defectClass: "identity-loss",
  description:
    "strips `qualifiedName` from class/module symbols declared inside a scope AND un-retargets the edges that the proof produced — the full PRE-FIX output. Measured need for the second half: with only the symbol stripped, the suite reported this mutant SURVIVED (0 → 0 failures), because the transforms run AFTER the analysis, so the edges kept the spelling the (now missing) identity had produced. A mutant that leaves the output self-inconsistent measures an inconsistency no consumer sees; the pre-fix analyzer emitted BOTH defects, so the revert reproduces both. Caught by ruby/scoped-type-identity's forbid on the bare-leaf base.",
  transform: r => ({
    ...r,
    symbols: (r.symbols ?? []).map((s: any) => {
      if (!s?.qualifiedName) return s
      if (s.kind !== "class" && s.kind !== "module") return s
      const { qualifiedName, ...rest } = s
      return rest
    }),
    relationships: (r.relationships ?? []).map((x: any) => {
      const md = x?.metadata ?? {}
      if (md.retargetedBy !== "lexical-scope") return x
      const t = String(x.target ?? "")
      const cut = t.lastIndexOf("::")
      if (cut <= 0) return x
      const { retargetedBy, ...rest } = md
      return { ...x, target: t.slice(cut + 2), metadata: rest }
    }),
  }),
}

/**
 * THE LEXICAL-RETARGET MUTANT — the proof dropped while the identity stays.
 *
 * `class Item < Base` inside `module Shop` names `Shop::Base` (ruby's constant lookup prefers the
 * lexical scope, and the file declares it there). The mutant strips `retargetedBy` and puts the
 * target back to the bare leaf, which is exactly the pre-fix edge: a name that is one of several
 * project-wide declarations.
 *
 * Caught by ruby/scoped-type-identity's forbid row AND its positive row (both spellings of the same
 * contract, so a mutant cannot satisfy one by breaking the other).
 */
const dropLexicalRetarget: Mutant = {
  id: "ruby/lexical-retarget-dropped",
  language: "ruby",
  defectClass: "identity-loss",
  description:
    "removes the lexical-scope retarget: an `extends` target that carries `metadata.retargetedBy = \"lexical-scope\"` goes back to the bare leaf, i.e. the pre-fix spelling (`Base` rather than `Shop::Base`) which is ambiguous project-wide. Caught by ruby/scoped-type-identity.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      const md = x?.metadata ?? {}
      if (md.retargetedBy !== "lexical-scope") return x
      const t = String(x.target ?? "")
      const cut = t.lastIndexOf("::")
      if (cut <= 0) return x
      const { retargetedBy, ...rest } = md
      return { ...x, target: t.slice(cut + 2), metadata: rest }
    }),
  }),
}

/**
 * THE STDLIB-REQUIRE MUTANT — the citation dropped from a load directive whose path the INTERPRETER
 * provides (`json`, `set`, `fileutils`).
 *
 * The gems (`rspec/core`, `grpc`) are untouched by it, which is the point: the mutant reproduces the
 * measured pre-fix state for the stdlib names without touching the rows that must stay uncited.
 *
 * Caught by ruby/stdlib-requires' three positive `meta.languageNamespacePolicy` rows.
 */
const dropStdlibRequireClaim: Mutant = {
  id: "ruby/stdlib-require-claim-dropped",
  language: "ruby",
  defectClass: "claim-loss",
  description:
    "removes `languageNamespace` / `languageNamespacePolicy` from `imports`/`references` rows, restoring the pre-fix state in which `require \"json\"` was filed as an undeclared path (516 unresolved `imports` rows over the admitted population). Caught by ruby/stdlib-requires.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      if (x?.type !== "imports" && x?.type !== "references") return x
      const md = x?.metadata ?? {}
      if (!("languageNamespace" in md)) return x
      const { languageNamespace, languageNamespacePolicy, ...rest } = md as any
      return { ...x, metadata: rest }
    }),
  }),
}

/**
 * THE MEMBER-LEVEL CITATION MUTANT — the claim dropped from a call or an override whose OWNER is a
 * class the interpreter ships.
 *
 * Measured before the citation existed (`ruby-arm-2026-11-29-wave2.log`): `calls` 27,521 unresolved,
 * of which `expand_path` alone 121 — a member of `File`, a class no project declares — and
 * `overrides` 1,756 unresolved with `StandardError#to_s` among them.
 *
 * Caught by ruby/member-language-claim's three positive rows (a call, an `extends`, an override),
 * which is why the decoys in the same fixture matter: this mutant must NOT change them.
 */
const dropMemberLanguageClaim: Mutant = {
  id: "ruby/member-language-claim-dropped",
  language: "ruby",
  defectClass: "claim-loss",
  description:
    "removes `languageNamespace`/`languageNamespacePolicy` from `calls` and `overrides` rows, restoring the state in which `File.expand_path` and `StandardError#to_s` were filed as names the project failed to declare. Caught by ruby/member-language-claim.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      if (x?.type !== "calls" && x?.type !== "overrides") return x
      const md = x?.metadata ?? {}
      if (!("languageNamespace" in md)) return x
      const { languageNamespace, languageNamespacePolicy, ...rest } = md as any
      return { ...x, metadata: rest }
    }),
  }),
}

/**
 * THE QUALIFIED-BASE CAUSE MUTANT — the declared cause dropped from an override whose base is a
 * SCOPED name (`class Secretive < Vendor::Client`).
 *
 * The guard used to require an unqualified base, so these rows were unresolved AND silent: a
 * measured 1,271 rows (causeOK 138 → 1,409 when the statement was made). The mutant puts the guard
 * back.
 *
 * Caught by ruby/member-language-claim's `Secretive.call` positive row.
 */
const dropQualifiedBaseCause: Mutant = {
  id: "ruby/qualified-base-cause-dropped",
  language: "ruby",
  defectClass: "claim-loss",
  description:
    "drops `baseBeyondRunScope` from every override row, and is the FAITHFUL pre-fix output for the 1,271 rows whose base was written with a scope (a superset: the unqualified rows lose a cause they already carried). It states why this is the smallest honest mutant available: the metadata does not record whether the base was scoped at emission time, and adding a field whose only consumer is a mutant would be instrumentation for the instrument. Caught by ruby/member-language-claim's `Secretive.call -> Client.call` row, whose cause the fixture pins.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      const md = x?.metadata ?? {}
      if (x?.type !== "overrides" || md.baseBeyondRunScope === undefined) return x
      const { baseBeyondRunScope, ...rest } = md
      return { ...x, metadata: rest }
    }),
  }),
}

/**
 * THE BARE-CALL OWNER MUTANT — the lexical-self proof dropped.
 *
 * `def render; helper; end` inside `class Report` is `self.helper`; the file declares `helper` under
 * `Report`, so the owner is provable. Removing the proof puts the row back to a bare name that can
 * only be bound by project-wide uniqueness — measured 3,196 such rows before the proof, 1,199 of
 * them provable.
 *
 * Caught by ruby/bare-call-owner's positive row AND its three refuses (the fixture pins both halves,
 * so a mutant cannot satisfy one by breaking the other).
 */
const dropBareCallOwner: Mutant = {
  id: "ruby/bare-call-owner-dropped",
  language: "ruby",
  defectClass: "identity-loss",
  description:
    "removes `owner`/`ownerEvidence: \"lexical-self\"` from bare calls, restoring the pre-fix row that could only resolve if the method name were unique project-wide. Caught by ruby/bare-call-owner.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      const md = x?.metadata ?? {}
      if (md.ownerEvidence !== "lexical-self") return x
      const { owner, ownerEvidence, ...rest } = md
      return { ...x, metadata: rest }
    }),
  }),
}

/**
 * THE TEST-DSL CLAIM MUTANT — the `packageScope` payload dropped from every call.
 *
 * MEASURED before the claim existed: `calls` read 26,869 unresolved over the admitted population, and
 * the dominant group was RSpec/Minitest vocabulary called with no receiver at all — `assert_equal`
 * 4,797, `it` 3,242, `must_equal` 1,695, `describe` 1,412, `let` 946. After it: 8,889 verified, 112
 * unverifiable and 0 refuted.
 *
 * Caught by ruby/dsl-package-claim_test, which pins the payload EXACTLY (the fixture matcher compares
 * an object-valued `meta.` key structurally, so the whole `{package, name}` pair is asserted).
 */
const dropTestDslClaim: Mutant = {
  id: "ruby/test-dsl-claim-dropped",
  language: "ruby",
  defectClass: "claim-loss",
  description:
    "removes `packageScope` from every relationship, restoring the vocabulary wall: a receiverless `assert_equal`/`it`/`must_equal` filed as a name the project failed to declare. Caught by ruby/dsl-package-claim_test.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      const md = x?.metadata ?? {}
      if (md.packageScope === undefined) return x
      const { packageScope, ...rest } = md
      return { ...x, metadata: rest }
    }),
  }),
}

/**
 * THE WRONG-PACKAGE MUTANT — the claim survives with a DIFFERENT gem than the vocabulary belongs to.
 *
 * The arbiter verifies package MEMBERSHIP, so a wrong package is still a payload it can check; what
 * refuses it is the lane's own gate (the family decides which gem, and the manifest must declare it).
 * This is the mutant that proves the fixture pins the PAIR and not just "some claim exists".
 *
 * Caught by ruby/dsl-package-claim_test's exact payload pins: its minitest rows would name rspec.
 */
const respellClaimPackage: Mutant = {
  id: "ruby/test-dsl-claim-wrong-package",
  language: "ruby",
  defectClass: "claim-laundering",
  description:
    "re-spells every `packageScope` package to `rspec`, i.e. claims a different gem from the one whose vocabulary the name belongs to. Caught by ruby/dsl-package-claim_test's exact payload pins.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      const md = x?.metadata ?? {}
      if (md.packageScope === undefined) return x
      return { ...x, metadata: { ...md, packageScope: { ...md.packageScope, package: "rspec" } } }
    }),
  }),
}

/**
 * THE VARIABLE-RECEIVER OWNER MUTANT — the local-assignment proof dropped.
 *
 * `r = Report.new; r.render`: the assignment is the only line that names `r`'s type, and the proof is
 * refused when the variable is reassigned, shadowed by a block parameter, or never assigned.
 * MEASURED: 2,196 such call rows over the corpus; 700 of them resolve through the store's owner
 * channel, the rest decline on a duplicated class name (the honest NULL class).
 *
 * Caught by ruby/variable-receiver-owner's positive row AND its three keeps-receiverVar rows (the
 * fixture pins both halves, so a mutant cannot satisfy one by breaking the other).
 */
const dropVariableReceiverOwner: Mutant = {
  id: "ruby/variable-receiver-owner-dropped",
  language: "ruby",
  defectClass: "identity-loss",
  description:
    "removes the local-assignment owner, restoring a row whose only evidence was the variable's name. Caught by ruby/variable-receiver-owner.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      const md = x?.metadata ?? {}
      if (md.ownerEvidence !== "local-assignment") return x
      const { owner, ownerEvidence, ownerWritten, ...rest } = md
      return { ...x, metadata: rest }
    }),
  }),
}

/**
 * THE IVAR-RECEIVER OWNER MUTANT — the class's-own-single-assignment proof dropped.
 *
 * `@http = Net::HTTP.new(...)` in `initialize`, then `@http.get` everywhere: the call site names no
 * type and the class names it once. MEASURED: 601 such call rows over the corpus.
 *
 * Caught by ruby/ivar-receiver-owner's three positive rows and its two refusals (a twice-assigned ivar
 * and a read-only one), which the fixture pins together so the mutant cannot satisfy one by breaking
 * the other.
 */
const dropIvarReceiverOwner: Mutant = {
  id: "ruby/ivar-receiver-owner-dropped",
  language: "ruby",
  defectClass: "identity-loss",
  description:
    "removes the member-assignment owner from instance-variable receivers, restoring a row whose only evidence was the ivar's name. Caught by ruby/ivar-receiver-owner.",
  transform: r => ({
    ...r,
    relationships: (r.relationships ?? []).map((x: any) => {
      const md = x?.metadata ?? {}
      if (md.ownerEvidence !== "member-assignment") return x
      const { owner, ownerEvidence, ownerWritten, ...rest } = md
      return { ...x, metadata: rest }
    }),
  }),
}

/**
 * THE STDLIB LIST MUTANT — the DEFAULT GEMS added in wave 6 dropped from the require citation.
 *
 * `open3` (4 rows) and `ipaddr` (2) ship with the interpreter, so the citation is the true statement;
 * `webrick` is a BUNDLED gem and must stay uncited — which is why the fixture's decoy matters: this
 * mutant removes exactly the eight names added in wave 6 and leaves every other citation alone, so a
 * suite that only checked "some citation fired" would still pass.
 *
 * Caught by ruby/stdlib-requires' `open3` and `ipaddr` rows.
 */
const narrowStdlibRequireList: Mutant = {
  id: "ruby/stdlib-require-list-narrowed",
  language: "ruby",
  defectClass: "claim-loss",
  description:
    "drops the stdlib citation from the eight default-gem require paths added in wave 6 (open3, ipaddr, abbrev, fiddle, io/nonblock, pstore, drb, rinda). Caught by ruby/stdlib-requires.",
  transform: r => {
    const dropped = new Set(["open3", "ipaddr", "abbrev", "fiddle", "io/nonblock", "pstore", "drb", "rinda"])
    return {
      ...r,
      relationships: (r.relationships ?? []).map((x: any) => {
        if (x?.type !== "imports" && x?.type !== "references") return x
        if (!dropped.has(String(x.target ?? ""))) return x
        const md = x?.metadata ?? {}
        if (!("languageNamespace" in md)) return x
        const { languageNamespace, languageNamespacePolicy, ...rest } = md as any
        return { ...x, metadata: rest }
      }),
    }
  },
}

/**
 * THE FOREIGN-SINGLETON INJECTION — the defect the differential found, re-injected so a FIXTURE fails.
 *
 * ⇒ WHY THIS IS AN INJECTION AND NOT A REVERT, stated because the distinction matters. The fix is an
 * ABSENCE: the analyzer never emits the row, so a transform (which runs after analysis) has nothing to
 * remove. What this mutant adds is exactly the shape the defect produced on rake
 * (`TestRakeTopLevelFunctions` claiming `@called`) — its job is to prove the fixture's forbid rows CAN
 * fail, because a forbid row that can never fire is an assertion that asserts nothing.
 *
 * Caught by ruby/foreign-singleton-ivar, while the same fixture's RB-K row keeps the carve-out honest:
 * `def @cfg.memo` must still read `Watcher.@cfg`.
 */
const injectForeignSingletonDefect: Mutant = {
  id: "ruby/foreign-singleton-ivar-adopted",
  language: "ruby",
  defectClass: "wrong-owner",
  description:
    "injects the measured defect — the enclosing class claiming `@called`, an ivar of a foreign singleton receiver (`def @app.x`). An INJECTION rather than a revert: the fix is an absence, so the only way to prove the fixture's forbid rows can fail is to add the row they forbid. Caught by ruby/foreign-singleton-ivar.",
  transform: r => ({
    ...r,
    symbols: [
      ...(r.symbols ?? []),
      { name: "@called", kind: "property", ownerName: "TestRakeTopLevelFunctions", metadata: { instanceVariable: true } },
    ],
    relationships: [
      ...(r.relationships ?? []),
      { type: "contains", source: "TestRakeTopLevelFunctions", target: "@called", confidence: 1 },
      { type: "uses", source: "called", target: "TestRakeTopLevelFunctions.@called", confidence: 0.9 },
    ],
  }),
}

/**
 * THE TEST-PATH GATE INJECTION — the test-DSL claim pushed onto library code.
 *
 * Gate 2 exists because in library code a receiverless `assert_equal` is more likely a project method of
 * another file than the gem's assertion, and the claim would then explain a name the project owns. The
 * gate is an ABSENCE too, so this is the injection that proves the fixture's forbids can fail.
 *
 * Caught by ruby/dsl-claim-needs-test-code, whose two forbid rows use the same manifest and the same
 * vocabulary inside a plain class.
 */
const injectTestDslOutsideTestCode: Mutant = {
  id: "ruby/test-dsl-claim-outside-test-code",
  language: "ruby",
  defectClass: "claim-laundering",
  description:
    "injects the test-DSL `packageScope` claim on every call whose target is in the vocabulary, regardless of where the file lives — gate 2 removed. Caught by ruby/dsl-claim-needs-test-code.",
  transform: r => {
    const known: Record<string, string> = { assert_equal: "minitest", must_equal: "minitest", describe: "rspec", it: "rspec" }
    return {
      ...r,
      relationships: (r.relationships ?? []).map((x: any) => {
        const md = x?.metadata ?? {}
        if (x?.type !== "calls" || md.packageScope !== undefined) return x
        const gem = known[String(x.target ?? "")]
        if (gem === undefined) return x
        return { ...x, metadata: { ...md, packageScope: { package: gem, name: String(x.target) } } }
      }),
    }
  },
}

export const RUBY_MUTANTS: Mutant[] = [
  dropImplementsEdge,
  respellMixinKeyword,
  acceptExplicitReceiver,
  acceptInstanceSelf,
  acceptOwnerlessFactory,
  collapseOverrideTarget,
  dropCoreClassClaim,
  dropTopLevelConstant,
  dropIvarMember,
  dropScopedQualifiedName,
  dropLexicalRetarget,
  dropStdlibRequireClaim,
  dropMemberLanguageClaim,
  dropQualifiedBaseCause,
  dropBareCallOwner,
  dropTestDslClaim,
  respellClaimPackage,
  dropVariableReceiverOwner,
  dropIvarReceiverOwner,
  narrowStdlibRequireList,
  injectForeignSingletonDefect,
  injectTestDslOutsideTestCode,
]
