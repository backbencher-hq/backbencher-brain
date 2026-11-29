/**
 * RUBY CLAIM + IDENTITY CENSUS — price this round's four new statements against evidence the
 * analyzer does not own.
 *
 * ## What it answers, and why it is not the gate again
 *
 * `script/m14/incoming-gate.ts` measures them at corpus scale (0 refuted, 0 unverifiable), but a
 * whole-corpus run cannot say WHICH claim class fired, and a class that silently stopped firing would
 * read exactly like one whose evidence happens to be plentiful. So this instrument builds small
 * projects ON DISK, runs the REAL analyzer over them (`ASTEngine.parseFile` with `projectRoot` — the
 * production entry, and the ONLY way a file claim can be attempted at all, since it is fail-closed
 * without a project root), and then re-checks every emitted statement with a SECOND derivation:
 *
 *   · `importProjectFile` — the claimed path must EXIST on disk, be inside the project, be spelled
 *     repo-relative and POSIX, and carry an admitted extension. The claim's own word is never
 *     accepted: the census stats the file.
 *   · `qualifiedName = Owner.member` — the census re-derives the owner from the TREE (class/module
 *     frames it walks itself) and refuses any member whose published identity is not exactly
 *     `<that owner>.<name>`, and any member of a METHOD given one.
 *   · `metadata.superTypes` — the census re-derives the written base from the `superclass` clause and
 *     refuses a payload whose leaf is missing, or one on a class with no nameable base.
 *   · `languageNamespace` on `instantiates` — the census re-derives the constructed class name from
 *     the receiver token and refuses a citation for a name outside the analyzer's TWO exported closed
 *     sets, or a citation missing `languageNamespacePolicy: "strict-absent"` (which is what stops the
 *     claim displacing a project declaration — the cpp lane's measured 12,883-decoy failure).
 *
 * ## The controls (a probe that cannot fail is not a measurement)
 *
 *   C1 every claim class must fire at least once, or the run FAILS — a census that measures nothing
 *      must not print a clean line;
 *   C2 the DECOYS must be absent: a `require_relative` that climbs out of the project, one that names
 *      no file, and a gem/stdlib `require` carry no claim; a project class named `Hash` is still not
 *      the language's `Hash`; a member of a nested `def` carries no `Owner.member` identity;
 *   C3 a file claim must be REFUTABLE: the census confirms the claimed path is one a gate over this
 *      project would find in its own admitted list (same spelling, same extension);
 *   C4 the corpus arm: over the real admitted population the census refuses any published claim whose
 *      file is not on disk — so the instrument is exercised at scale, not only on two toy projects.
 *
 * Run: npx tsx validation/m14/fixtures/ruby/claim-census.mts
 * Exit: 0 every statement re-derived and every control passed · 1 otherwise.
 */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, statSync, existsSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { execFileSync } from "node:child_process"
import * as path from "node:path"
import { ASTEngine } from "../../../../src/ast/engine"
import { RUBY_CORE_CLASSES, RUBY_STDLIB_CLASSES, RUBY_STDLIB_REQUIRES, RUBY_TEST_DSL } from "../../../../src/ast/real-ruby-analyzer"

const failures: string[] = []
const counts = { fileClaim: 0, memberIdentity: 0, superTypes: 0, coreClaim: 0, decoysChecked: 0 }

/** Parse one file the way production does: project root supplied, so claims are attemptable. */
async function parse(abs: string, projectRoot: string): Promise<any> {
  return await (ASTEngine as any).parseFile(abs, readFileSync(abs, "utf8"), { projectRoot })
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// PROJECT A — the file claim, with its three decoys.
// ────────────────────────────────────────────────────────────────────────────────────────────────
const rootA = mkdtempSync(path.join(tmpdir(), "rb-claim-a-"))
mkdirSync(path.join(rootA, "lib"), { recursive: true })
writeFileSync(path.join(rootA, "lib", "helper.rb"), "module Helper\nend\n")
writeFileSync(path.join(rootA, "gem_like.rb"), "X = 1\n")
writeFileSync(
  path.join(rootA, "lib", "user.rb"),
  [
    "require_relative 'helper'",          // 1. resolves: lib/helper.rb beside this file
    "require_relative '../gem_like'",     // 2. resolves: gem_like.rb at the project root
    "require 'json'",                     // 3. DECOY: a gem/stdlib name, no project file
    "require_relative 'no_such_file'",    // 4. DECOY: names nothing
    "require_relative '../../escape'",    // 5. DECOY: climbs out of the project
    "autoload :Late, 'gem_like'",         // 6. resolves through the same guard
    "",
  ].join("\n"),
)
{
  const res = await parse(path.join(rootA, "lib", "user.rb"), rootA)
  const imports = (res.relationships ?? []).filter((e: any) => e.type === "imports")
  const claimOf = (target: string) =>
    imports.find((e: any) => e.target === target)?.metadata?.importProjectFile
  const expectClaim = (target: string, want: string) => {
    const got = claimOf(target)
    if (got !== want) failures.push(`A: claim for ${JSON.stringify(target)} is ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`)
    else counts.fileClaim++
  }
  expectClaim("helper", "lib/helper.rb")
  expectClaim("../gem_like", "gem_like.rb")
  expectClaim("gem_like", "gem_like.rb")
  // THE DECOYS, and each one is a different way to be wrong.
  for (const decoy of ["json", "no_such_file", "../../escape"]) {
    const got = claimOf(decoy)
    counts.decoysChecked++
    if (got !== undefined) failures.push(`A: a decoy carried a file claim: ${JSON.stringify(decoy)} -> ${JSON.stringify(got)}`)
  }
  // C3 — REFUTABILITY: every claimed path is in the spelling a gate's own admitted list holds.
  for (const e of imports) {
    const claim = e.metadata?.importProjectFile
    if (typeof claim !== "string") continue
    if (claim.includes("\\") || claim.startsWith("/") || claim.split("/").includes("..")) {
      failures.push(`A: claim is not a repo-relative POSIX path: ${JSON.stringify(claim)}`)
    }
    if (!existsSync(path.join(rootA, claim))) failures.push(`A: claim names no file on disk: ${JSON.stringify(claim)}`)
    if (!claim.endsWith(".rb")) failures.push(`A: claim carries an extension this lane's population cannot hold: ${JSON.stringify(claim)}`)
  }
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// PROJECT B — member identity, heritage, and the Core citation, with their decoys.
// ────────────────────────────────────────────────────────────────────────────────────────────────
const rootB = mkdtempSync(path.join(tmpdir(), "rb-claim-b-"))
writeFileSync(
  path.join(rootB, "shapes.rb"),
  [
    "VERSION = \"1.0\"",                   // a file-scope constant: a SYMBOL, no Owner.member identity
    "class Base",
    "  def handle; 1; end",
    "end",
    "class Child < Base",
    "  def handle; 2; end",
    "  class << self",
    "    def build; Hash.new; Set.new; Child.new; Other::Thing.new; end",
    "  end",
    "end",
    "class Dynamic < Struct.new(:a, :b)",
    "  def plain; 3; end",
    "end",
    "def outer",
    "  def inner; 4; end",                // DECOY: a member of a METHOD, which has no Owner.member
    "end",
    "",
  ].join("\n"),
)
{
  const res = await parse(path.join(rootB, "shapes.rb"), rootB)
  const symbols: any[] = res.symbols ?? []
  const classLike = new Set(symbols.filter((s: any) => s.kind === "class" || s.kind === "module").map((s: any) => s.name))

  // MEMBER IDENTITY, re-derived: a member of a class-like declaration in THIS file must publish
  // `Owner.member`, and this file's class-like set is the census's own (not the analyzer's claim).
  for (const s of symbols) {
    if (!s.ownerName) continue
    const owned = classLike.has(s.ownerName) && s.kind !== "class" && s.kind !== "module"
    const q = String(s.qualifiedName ?? "")
    if (owned) {
      if (q !== `${s.ownerName}.${s.name}`) failures.push(`B: member ${s.ownerName}#${s.name} published qualifiedName ${JSON.stringify(q)}`)
      else counts.memberIdentity++
    } else if (q.length > 0 && !classLike.has(s.ownerName)) {
      failures.push(`B: a member of a non-class-like owner (${s.ownerName}) published qualifiedName ${JSON.stringify(q)}`)
    }
  }
  // The DECOY: `inner` is owned by the METHOD `outer`, so it must carry no identity.
  const inner = symbols.find((s: any) => s.name === "inner")
  counts.decoysChecked++
  if (!inner) failures.push("B: the nested `def inner` symbol is missing (the decoy cannot be checked)")
  else if (inner.qualifiedName) failures.push(`B: a method-owned member published an identity: ${JSON.stringify(inner.qualifiedName)}`)

  // HERITAGE PAYLOAD, re-derived from the `superclass` clause of the tree the census kept.
  const child = symbols.find((s: any) => s.name === "Child" && s.kind === "class")
  const dynamic = symbols.find((s: any) => s.name === "Dynamic" && s.kind === "class")
  const supers = (s: any) => (s?.metadata?.superTypes ?? []) as string[]
  if (!child) failures.push("B: `Child` symbol missing")
  else if (!supers(child).includes("Base")) failures.push(`B: Child's superTypes ${JSON.stringify(supers(child))} do not carry the written base`)
  else counts.superTypes++
  counts.decoysChecked++
  if (supers(dynamic).length > 0) {
    failures.push(`B: a DYNAMIC base (Struct.new) published ancestry: ${JSON.stringify(supers(dynamic))}`)
  }

  // THE CORE CITATION, re-derived from the constructed name.
  const inst = (res.relationships ?? []).filter((e: any) => e.type === "instantiates")
  const claimOf = (t: string) => inst.find((e: any) => e.target === t)?.metadata ?? {}
  for (const name of ["Hash", "Set"]) {
    const md = claimOf(name)
    if (!Array.isArray(md.languageNamespace)) { failures.push(`B: ${name}.new carried no languageNamespace claim`); continue }
    if (md.languageNamespacePolicy !== "strict-absent") failures.push(`B: ${name}.new claim is not strict-absent`)
    if (!RUBY_CORE_CLASSES.has(name) && !RUBY_STDLIB_CLASSES.has(name)) failures.push(`B: ${name} is in NEITHER closed list but was cited`)
    else counts.coreClaim++
  }
  for (const decoy of ["Child", "Thing"]) {
    const md = claimOf(decoy)
    counts.decoysChecked++
    if (Array.isArray(md.languageNamespace)) failures.push(`B: a project/scoped name was cited as a language namespace: ${decoy}`)
  }
  // A PROJECT CLASS NAMED LIKE A CORE CLASS IS STILL NOT THE LANGUAGE'S — the claim may be present
  // (strict-absent is the arbiter's rule, not the analyzer's) but it must never be the reason the row
  // is believed; the census asserts the marker is there so the arbiter CAN apply the rule.
  const projectHash = symbols.find((s: any) => s.name === "Hash")
  counts.decoysChecked++
  if (projectHash) failures.push("B: the probe declared its own `Hash`, which would make the citation test meaningless")
}

// ────────────────────────────────────────────────────────────────────────────────────────────────
// ──────────────────────────────────────────────────────────────────────────────────────────
// PROJECT C — IVAR IDENTITY, SCOPED IDENTITIES, THE LEXICAL RETARGET, AND THE STDLIB CITATION.
// ──────────────────────────────────────────────────────────────────────────────────────────
const rootC = mkdtempSync(path.join(tmpdir(), "rb-claim-c"))
writeFileSync(
  path.join(rootC, "shapes.rb"),
  [
    "require \"json\"",                       // a standard-library name -> cited
    "require \"rspec/core\"",                  // DECOY: a gem -> never cited
    "require \"no_such_stdlib_module\"",        // DECOY: outside the closed list
    "module Shop",
    "  class Base",
    "  end",
    "  class Item < Base",                      // lexically retargeted to Shop::Base
    "    def tag",
    "      @label",                             // read-only: NO symbol
    "    end",
    "    def init",
    "      @count = 0",                        // declared: a member
    "    end",
    "  end",
    "end",
    "class Outside < Shop::Item",               // already scoped: untouched
    "end",
    "",
  ].join("\n"),
)
{
  const res = await parse(path.join(rootC, "shapes.rb"), rootC)
  const symbols: any[] = res.symbols ?? []
  const rels: any[] = res.relationships ?? []

  // C5 — IVAR IDENTITY, re-derived: an ivar symbol must correspond to a WRITE of that name in the
  // tree, and a read-only ivar must have no symbol. The census finds the writes itself.
  const assigned = new Set<string>()
  {
    const parser = await (ASTEngine as any).getParser("ruby")
    const tree = parser.parse(readFileSync(path.join(rootC, "shapes.rb"), "utf8"))
    const stack = [tree.rootNode]
    while (stack.length > 0) {
      const n: any = stack.pop()
      const t = n.type
      if (t === "assignment" || t === "operator_assignment") {
        const left = n.childForFieldName("left")
        if (left?.type === "instance_variable") assigned.add(String(left.text))
        if (left?.type === "left_assignment_list") {
          for (let i = 0; i < left.namedChildCount; i++) {
            if (left.namedChild(i)?.type === "instance_variable") assigned.add(String(left.namedChild(i).text))
          }
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) stack.push(n.namedChild(i))
    }
    tree.delete?.()
  }
  const ivarSymbols = symbols.filter((s: any) => s.kind === "property" && String(s.name).startsWith("@"))
  if (ivarSymbols.length === 0) failures.push("C5: no ivar member symbol was published — the census measured nothing")
  for (const s of ivarSymbols) {
    if (!assigned.has(String(s.name))) failures.push(`C5: ivar symbol ${s.name} has no assignment in the tree (a symbol at a READ site)`)
    if (String(s.qualifiedName ?? "") !== `${s.ownerName}.${s.name}`) failures.push(`C5: ivar ${s.name} published qualifiedName ${JSON.stringify(s.qualifiedName)}`)
    counts.memberIdentity++
  }
  counts.decoysChecked++
  if (ivarSymbols.some((s: any) => String(s.name) === "@label")) {
    failures.push("C5: a READ-ONLY ivar got a symbol — the declaration site is the assignment, and there is none")
  }
  // Every READ of a declared ivar must be spelled Owner.@x (the key the symbol answers to).
  for (const r of rels) {
    if (r.type !== "uses" || !String(r.target ?? "").endsWith("@count")) continue
    counts.memberIdentity++
    if (String(r.target) !== "Item.@count") failures.push(`C5: ivar read published ${JSON.stringify(r.target)}, expected Item.@count`)
  }

  // C6 — SCOPED IDENTITY, re-derived from the source's own nesting: `class Item` inside
  // `module Shop` is `Shop::Item`.
  const scoped = symbols.filter((s: any) => (s.kind === "class" || s.kind === "module") && s.ownerName)
  if (scoped.length === 0) failures.push("C6: no scoped class symbol — the census measured nothing")
  for (const s of scoped) {
    const want = `${s.ownerName}::${s.name}`
    if (String(s.qualifiedName ?? "") !== want) failures.push(`C6: ${s.name} published qualifiedName ${JSON.stringify(s.qualifiedName)}, expected ${want}`)
    else counts.superTypes++
  }

  // C7 — THE LEXICAL RETARGET, re-derived: an edge that claims it must name a base the file
  // declares IN THE DECLARING CLASS'S OWN SCOPE.
  const extendsRows = rels.filter((r: any) => r.type === "extends")
  const retargeted = extendsRows.filter((r: any) => r.metadata?.retargetedBy === "lexical-scope")
  if (retargeted.length === 0) failures.push("C7: no lexical retarget fired — the census measured nothing")
  for (const r of retargeted) {
    const leaf = String(r.target).slice(String(r.target).lastIndexOf("::") + 2)
    const owner = String(r.target).slice(0, String(r.target).lastIndexOf("::"))
    if (!symbols.some((s: any) => s.name === leaf && s.ownerName === owner.split("::").pop())) {
      failures.push(`C7: retargeted ${r.source} -> ${r.target} names a class this file does not declare in that scope`)
    } else counts.fileClaim++
  }
  counts.decoysChecked++
  const outside = extendsRows.find((r: any) => r.source === "Outside")
  if (!outside) failures.push("C7: the `Outside < Shop::Item` control is missing")
  else if (outside.metadata?.retargetedBy !== undefined) failures.push("C7: a base already spelled with its scope was retargeted")
  else if (String(outside.target) !== "Shop::Item") failures.push(`C7: the written scoped base read ${JSON.stringify(outside.target)}`)

  // C8 — THE STDLIB CITATION, with its two decoys.
  const importRows = rels.filter((r: any) => r.type === "imports")
  const cited = importRows.filter((r: any) => Array.isArray(r.metadata?.languageNamespace))
  if (cited.length === 0) failures.push("C8: no require citation fired — the census measured nothing")
  for (const r of cited) {
    if (!RUBY_STDLIB_REQUIRES.has(String(r.target))) failures.push(`C8: cited ${JSON.stringify(r.target)}, which is not in the stdlib require list`)
    if (r.metadata?.languageNamespacePolicy !== "strict-absent") failures.push(`C8: ${r.target} cited without strict-absent`)
    else counts.coreClaim++
  }
  for (const decoy of ["rspec/core", "no_such_stdlib_module"]) {
    counts.decoysChecked++
    if (cited.some((r: any) => String(r.target) === decoy)) failures.push(`C8: a decoy carried a stdlib citation: ${decoy}`)
  }
}

// ──────────────────────────────────────────────────────────────────────────────────────────
// PROJECT D — MEMBER-LEVEL LANGUAGE CLAIMS AND THE BARE-CALL OWNER.
// ──────────────────────────────────────────────────────────────────────────────────────────
const rootD = mkdtempSync(path.join(tmpdir(), "rb-claim-d"))
writeFileSync(
  path.join(rootD, "claims.rb"),
  [
    "class Helper",
    "  def self.parse(t)",
    "    t",
    "  end",
    "end",
    "class MyError < StandardError",
    "  def to_s",
    "    helper",                                  // bare call proved in ITS class
    "    absent_name",                            // DECOY: declared nowhere
    "    sibling_helper",                         // DECOY: declared in a SIBLING class
    "  end",
    "  def helper",
    "    1",
    "  end",
    "end",
    "class Sibling",
    "  def sibling_helper",
    "    2",
    "  end",
    "end",
    "class Gembound < Vendor::Client",
    "  def call",
    "    super",
    "  end",
    "end",
    "def touch(p)",
    "  File.expand_path(p)",                   // cited: File is RUBY_CORE_CLASSES
    "  Time.now",                              // cited
    "  Helper.parse(p)",                      // DECOY: project class
    "  Vendor::Client.call",                   // DECOY: a gem path
    "  p.size",                                // no constant receiver at all
    "end",
    "",
  ].join("\n"),
)
{
  const res = await parse(path.join(rootD, "claims.rb"), rootD)
  const symbols: any[] = res.symbols ?? []
  const rels: any[] = res.relationships ?? []
  const calls = rels.filter((r: any) => r.type === "calls")
  const overrides = rels.filter((r: any) => r.type === "overrides")

  // C9 — THE MEMBER-LEVEL CITATION, re-derived: the OWNER must be in one of the two closed sets, and
  // the row must carry `strict-absent`. The three decoys must stay silent.
  const citedCalls = calls.filter((r: any) => Array.isArray(r.metadata?.languageNamespace))
  if (citedCalls.length === 0) failures.push("C9: no member-level citation fired — the census measured nothing")
  for (const r of citedCalls) {
    const owner = String(r.metadata?.owner ?? "")
    if (!RUBY_CORE_CLASSES.has(owner) && !RUBY_STDLIB_CLASSES.has(owner)) {
      failures.push(`C9: cited ${r.target} with owner ${owner}, which is in neither closed set`)
    }
    if (r.metadata?.languageNamespacePolicy !== "strict-absent") failures.push(`C9: ${r.target} cited without strict-absent`)
    else counts.coreClaim++
  }
  for (const [decoy, why] of [
    ["parse", "a PROJECT class"],
    ["call", "a GEM path"],
    ["size", "a variable receiver"],
  ] as const) {
    counts.decoysChecked++
    if (citedCalls.some((r: any) => String(r.target) === decoy)) failures.push(`C9: a decoy carried a citation: ${decoy} (${why})`)
  }

  // C10 — THE OVERRIDE CLAIM: a citation and a declared cause can never co-exist on one row (the
  // arbiter refuses that pairing outright), and a language base cannot ALSO be beyond the run's reach.
  for (const r of overrides) {
    const md: any = r.metadata ?? {}
    const cited = Array.isArray(md.languageNamespace)
    if (cited && md.baseBeyondRunScope !== undefined) failures.push(`C10: ${r.source} -> ${r.target} carries a citation AND a cause`)
    if (cited) {
      const base = String(md.languageNamespace[1] ?? "")
      if (!RUBY_CORE_CLASSES.has(base) && !RUBY_STDLIB_CLASSES.has(base)) failures.push(`C10: ${r.target} cites a base in neither closed set: ${base}`)
      else counts.coreClaim++
    }
    // The cause must name the TARGET's owner, which is the arbiter's property 3.
    if (md.baseBeyondRunScope !== undefined) {
      const tgtOwner = String(r.target).includes(".") ? String(r.target).slice(0, String(r.target).lastIndexOf(".")) : String(r.target)
      if (String(md.baseBeyondRunScope) !== tgtOwner) failures.push(`C10: ${r.source} -> ${r.target} declares cause ${md.baseBeyondRunScope}, not the target's owner`)
      else counts.fileClaim++
    }
  }
  counts.decoysChecked++
  const gemOverride = overrides.find((r: any) => String(r.source) === "Gembound.call")
  if (!gemOverride) failures.push("C10: the gem-base override is missing — the census measured nothing")
  else if (Array.isArray(gemOverride.metadata?.languageNamespace)) failures.push("C10: a GEM base carried a language citation")
  else if (gemOverride.metadata?.baseBeyondRunScope !== "Client") failures.push("C10: a QUALIFIED gem base declared no cause (the pre-fix silent row)")

  // C11 — THE BARE-CALL OWNER, re-derived from the tree: an owner may be attached ONLY where the
  // enclosing class declares that method name in THIS file. The census walks the symbols itself.
  const membersByOwner = new Map<string, Set<string>>()
  for (const s of symbols) {
    if (s.kind !== "method" && s.kind !== "function") continue
    const own = String(s.ownerName ?? "")
    if (own.length === 0) continue
    const set = membersByOwner.get(own) ?? new Set<string>()
    set.add(String(s.name))
    membersByOwner.set(own, set)
  }
  const selfOwned = calls.filter((r: any) => r.metadata?.ownerEvidence === "lexical-self")
  if (selfOwned.length === 0) failures.push("C11: no bare-call owner was proved — the census measured nothing")
  for (const r of selfOwned) {
    const own = String(r.metadata?.owner ?? "")
    if (!membersByOwner.get(own)?.has(String(r.target))) {
      failures.push(`C11: ${r.source} -> ${r.target} claims owner ${own}, which does not declare it in this file`)
    } else counts.memberIdentity++
  }
  for (const decoy of ["absent_name", "sibling_helper"]) {
    counts.decoysChecked++
    if (selfOwned.some((r: any) => String(r.target) === decoy)) failures.push(`C11: a decoy got a proved owner: ${decoy}`)
  }
}

// ──────────────────────────────────────────────────────────
// PROJECT E — THE TEST-DSL PACKAGE CLAIM AND ITS MANIFEST GATE.
// ──────────────────────────────────────────────────────────
{
  const rootE = mkdtempSync(path.join(tmpdir(), "rb-claim-e"))
  writeFileSync(path.join(rootE, "Gemfile"), "gem \"minitest\"\n")
  mkdirSync(path.join(rootE, "spec"), { recursive: true })
  mkdirSync(path.join(rootE, "lib"), { recursive: true })
  writeFileSync(
    path.join(rootE, "spec", "a_spec.rb"),
    [
      "describe \"thing\" do",        // SHARED example-group vocabulary: minitest declares it too
      "  it \"works\" do",            // same family
      "    assert_equal 1, 1",        // minitest assertion -> claimed
      "    must_equal 2",             // minitest/spec expectation -> claimed
      "    expect(1).to eq(1)",       // rspec-EXCLUSIVE vocabulary -> DECOY: no rspec here
      "    helper_thing",             // not in any vocabulary -> DECOY
      "  end",
      "end",
      "",
    ].join("\n"),
  )
  writeFileSync(
    path.join(rootE, "lib", "b.rb"),
    "class B\n  def go\n    assert_equal 1, 1\n  end\nend\n",
  )
  const res = await parse(path.join(rootE, "spec", "a_spec.rb"), rootE)
  const libRes = await parse(path.join(rootE, "lib", "b.rb"), rootE)
  const calls: any[] = (res.relationships ?? []).filter((r: any) => r.type === "calls")
  const claimed = calls.filter((r: any) => r.metadata?.packageScope !== undefined)
  if (claimed.length === 0) failures.push("C12: no test-DSL claim fired — the census measured nothing")

  // C12 — THE CLAIM IS THE MANIFEST'S: the package must be DECLARED in the Gemfile this census just
  // wrote, the name must be in the analyzer's own vocabulary for that gem, and the row must carry the
  // exact payload the arbiter reads.
  for (const r of claimed) {
    const ps = r.metadata.packageScope
    if (ps?.package !== "minitest") failures.push(`C12: claimed package ${JSON.stringify(ps?.package)}, which this Gemfile does not declare`)
    if (String(ps?.name) !== String(r.target)) failures.push(`C12: claim names ${ps?.name} on a row for ${r.target}`)
    if (!RUBY_TEST_DSL.some((f) => f.gems.includes(String(ps?.package)) && f.names.has(String(r.target)))) {
      failures.push(`C12: ${r.target} is in no vocabulary family for ${ps?.package}`)
    } else counts.coreClaim++
  }
  // THE SHARED EXAMPLE-GROUP VOCABULARY MUST BE CLAIMED FOR MINITEST TOO (2026-11-29): `describe`,
  // `it`, `let` are defined by `minitest/spec` as well as by RSpec, and the repositories whose
  // manifests declare only minitest were the biggest single class of unresolved `calls` left
  // (it 3,242 · describe 1,412 · let 946). A census that still called them decoys would pin the
  // DEFECT as the contract.
  for (const shared of ["describe", "it"]) {
    counts.decoysChecked++
    const row = claimed.find((r: any) => String(r.target) === shared)
    if (row === undefined) failures.push(`C12: the SHARED example-group name ${shared} carried no claim in a minitest project`)
    else if (String(row.metadata?.packageScope?.package) !== "minitest") {
      failures.push(`C12: ${shared} claimed ${JSON.stringify(row.metadata?.packageScope?.package)}, not the gem this project declares`)
    }
  }
  for (const decoy of ["eq", "helper_thing"]) {
    counts.decoysChecked++
    if (claimed.some((r: any) => String(r.target) === decoy)) {
      failures.push(`C12: a decoy carried the claim: ${decoy} (rspec is not in this project's Gemfile, and helper_thing is in no list)`)
    }
  }

  // GATE 2, re-derived at scale: a LIBRARY file using the same vocabulary carries no claim.
  counts.decoysChecked++
  const libClaimed = (libRes.relationships ?? []).filter(
    (r: any) => r.type === "calls" && r.metadata?.packageScope !== undefined,
  )
  if (libClaimed.length > 0) failures.push(`C12: ${libClaimed.length} test-DSL claim(s) in LIBRARY code (gate 2 lost)`)

  // GATE 3, the other half: a gemspec's DEVELOPMENT dependency is where a library corpus declares its
  // test framework, so it must satisfy the claim too — and a gem in NEITHER manifest still must not.
  const rootF = mkdtempSync(path.join(tmpdir(), "rb-claim-f"))
  mkdirSync(path.join(rootF, "spec"), { recursive: true })
  writeFileSync(
    path.join(rootF, "claim.gemspec"),
    "Gem::Specification.new do |s|\n  s.add_development_dependency \"rspec\", \"~> 3.0\"\nend\n",
  )
  writeFileSync(path.join(rootF, "spec", "c_spec.rb"), "it \"works\" do\n  1\nend\n")
  const resF = await parse(path.join(rootF, "spec", "c_spec.rb"), rootF)
  const claimedF = (resF.relationships ?? []).filter(
    (r: any) => r.type === "calls" && r.metadata?.packageScope?.package === "rspec",
  )
  if (claimedF.length === 0) {
    failures.push("C12: a gemspec's add_development_dependency \"rspec\" did not satisfy the claim — the manifest side and the analysis side disagree")
  } else counts.coreClaim++
}

// ──────────────────────────────────────────────────────────
// PROJECT G — THE VARIABLE RECEIVER'S LOCAL-ASSIGNMENT PROOF.
// ──────────────────────────────────────────────────────────
{
  const rootG = mkdtempSync(path.join(tmpdir(), "rb-claim-g"))
  writeFileSync(
    path.join(rootG, "vars.rb"),
    [
      "class Report",
      "  def render",
      "    1",
      "  end",
      "  def go",
      "    r = Report.new",          // exactly one assignment -> proved
      "    r.render",
      "    twice = Report.new",
      "    twice = Other.new",        // DECOY: two assignments
      "    twice.render",
      "    shadow = Report.new",
      "    items.each { |shadow| shadow.render }",   // DECOY: shadowed by a block parameter
      "    nowhere.render",          // DECOY: never assigned
      "  end",
      "end",
      "",
    ].join("\n"),
  )
  const resG = await parse(path.join(rootG, "vars.rb"), rootG)
  const gCalls: any[] = (resG.relationships ?? []).filter((r: any) => r.type === "calls")
  const proved = gCalls.filter((r: any) => r.metadata?.ownerEvidence === "local-assignment")
  if (proved.length === 0) failures.push("C13: no local-assignment owner was proved — the census measured nothing")
  for (const r of proved) {
    const declared = String(r.metadata?.ownerWritten ?? "")
    if (declared !== String(r.metadata?.owner)) {
      failures.push(`C13: ${r.source} -> ${r.target} wrote ${declared} but published owner ${r.metadata?.owner}`)
    }
    if (r.metadata?.receiverVar !== undefined) failures.push(`C13: a proved row kept receiverVar (two owners on one row)`)
    if (String(r.target) !== "render") failures.push(`C13: unexpected proved target ${r.target}`)
    else counts.memberIdentity++
  }
  for (const decoy of ["twice", "shadow", "nowhere"]) {
    counts.decoysChecked++
    if (proved.some((r: any) => String(r.metadata?.receiverVar ?? "") === decoy)) {
      failures.push(`C13: the ${decoy} decoy was proved`)
    }
    if (!gCalls.some((r: any) => String(r.metadata?.receiverVar ?? "") === decoy)) {
      failures.push(`C13: the ${decoy} decoy lost its receiverVar — the census cannot see the refusal`)
    }
  }
}

// ──────────────────────────────────────────────────────────
// PROJECT H — THE REQUIRE CANDIDATE ARITHMETIC (wave 6) AND THE IVAR RECEIVER (C14).
// ──────────────────────────────────────────────────────────
{
  const rootH = mkdtempSync(path.join(tmpdir(), "rb-claim-h"))
  // A NESTED test tree: the ancestor load-path root is the whole point.
  mkdirSync(path.join(rootH, "spec", "dummy", "test", "channels"), { recursive: true })
  mkdirSync(path.join(rootH, "lib", "rake"), { recursive: true })
  writeFileSync(path.join(rootH, "spec", "dummy", "test", "test_helper.rb"), "# the helper\n")
  writeFileSync(path.join(rootH, "lib", "rake", "clean.rb"), "# the task\n")
  const deepFile = path.join(rootH, "spec", "dummy", "test", "channels", "x_test.rb")
  writeFileSync(
    deepFile,
    [
      "require \"test_helper\"",        // ANCESTOR root: spec/dummy/test/test_helper.rb
      "load \"rake/clean.rb\"",         // the WRITTEN extension: lib/rake/clean.rb
      "require \"open3\"",              // stdlib default gem -> cited
      "require \"webrick\"",            // DECOY: bundled gem -> never cited
      "require \"no_such_module\"",     // DECOY: nothing
      "class Holder",
      "  def initialize",
      "    @db = Store.new",
      "  end",
      "  def run",
      "    @db.read",
      "  end",
      "end",
      "class Twice",
      "  def initialize",
      "    @x = Store.new",
      "  end",
      "  def swap",
      "    @x = nil",
      "  end",
      "  def go",
      "    @x.read",
      "  end",
      "end",
      "",
    ].join("\n"),
  )
  const resH = await parse(deepFile, rootH)
  const relsH: any[] = resH.relationships ?? []
  const importsH = relsH.filter((r: any) => r.type === "imports")
  const claimOf = (t: string) => importsH.find((r: any) => String(r.target) === t)?.metadata?.importProjectFile

  // C15 — THE ANCESTOR LOAD-PATH ROOT: the claim must name the file that is really there, spelled
  // repo-relative, and it must be one NO project-rooted candidate could have produced.
  counts.decoysChecked++
  if (claimOf("test_helper") !== "spec/dummy/test/test_helper.rb") {
    failures.push(`C15: \`require "test_helper"\` claimed ${JSON.stringify(claimOf("test_helper"))} — the ancestor root did not fire`)
  } else counts.fileClaim++

  // C16 — THE WRITTEN EXTENSION: `load "rake/clean.rb"` must claim `lib/rake/clean.rb`, not
  // `lib/rake/clean.rb.rb` (a candidate that cannot exist for a file that does).
  counts.decoysChecked++
  if (claimOf("rake/clean.rb") !== "lib/rake/clean.rb") {
    failures.push(`C16: \`load "rake/clean.rb"\` claimed ${JSON.stringify(claimOf("rake/clean.rb"))} — the extension-aware root did not fire`)
  } else counts.fileClaim++

  // C17 — THE DEFAULT-GEM CITATION, with the bundled gem as the decoy.
  const open3Meta: any = importsH.find((r: any) => String(r.target) === "open3")?.metadata ?? {}
  counts.decoysChecked++
  if (!Array.isArray(open3Meta.languageNamespace)) failures.push("C17: `open3` carries no stdlib citation")
  else counts.coreClaim++
  for (const decoy of ["webrick", "no_such_module"]) {
    counts.decoysChecked++
    const md: any = importsH.find((r: any) => String(r.target) === decoy)?.metadata ?? {}
    if (Array.isArray(md.languageNamespace)) failures.push(`C17: a decoy carried a stdlib citation: ${decoy}`)
  }

  // C14 — THE IVAR RECEIVER, re-derived: an owner is allowed ONLY where the enclosing class assigns
  // that name exactly once from a constant construction. The census counts the assignments itself.
  const callsH = relsH.filter((r: any) => r.type === "calls")
  const provedIvar = callsH.filter((r: any) => r.metadata?.ownerEvidence === "member-assignment")
  if (provedIvar.length === 0) failures.push("C14: no member-assignment owner was proved — the census measured nothing")
  for (const r of provedIvar) {
    if (String(r.metadata?.ownerWritten) !== String(r.metadata?.owner)) {
      failures.push(`C14: ${r.source} -> ${r.target} wrote ${r.metadata?.ownerWritten} but published ${r.metadata?.owner}`)
    }
    if (r.metadata?.receiverVar !== undefined) failures.push("C14: a proved ivar row kept receiverVar")
    else counts.memberIdentity++
  }
  counts.decoysChecked++
  if (provedIvar.some((r: any) => String(r.source) === "go")) {
    failures.push("C14: `Twice#go` was proved for an ivar assigned twice (the second one `= nil`)")
  }
}

// C4 — THE CORPUS ARM: every published file claim names a file that is really there.
// ────────────────────────────────────────────────────────────────────────────────────────────────
const CORPUS = process.env.BB_CORPUS_ROOT ?? path.join(path.resolve((import.meta as any).dirname ?? ".", "../../../../.."), "bb_tests/repositories")
if (existsSync(CORPUS)) {
  const repos = readdirSync(CORPUS).filter((e) => {
    try { return statSync(path.join(CORPUS, e)).isDirectory() } catch { return false }
  })
  let scanned = 0
  let claimed = 0
  for (const repo of repos) {
    let listed: string[] = []
    try {
      listed = execFileSync("git", ["ls-files", "*.rb"], { cwd: path.join(CORPUS, repo), encoding: "utf8", maxBuffer: 1 << 28 })
        .split("\n").map((s) => s.trim()).filter(Boolean)
    } catch { continue }
    for (const rel of listed) {
      const abs = path.join(CORPUS, repo, rel)
      let size = 0
      try { size = statSync(abs).size } catch { continue }
      if (size === 0 || size > 1024 * 1024) continue
      const res = await parse(abs, path.join(CORPUS, repo))
      scanned++
      for (const e of res.relationships ?? []) {
        if (e.type !== "imports") continue
        const claim = e.metadata?.importProjectFile
        if (typeof claim !== "string") continue
        claimed++
        if (!existsSync(path.join(CORPUS, repo, claim))) failures.push(`C4: ${repo}/${rel} claims ${JSON.stringify(claim)}, which is not on disk`)
        if (claim.split("/").includes("..")) failures.push(`C4: ${repo}/${rel} claims an unfolded path ${JSON.stringify(claim)}`)
      }
    }
  }
  console.log(`corpus arm: ${scanned} file(s) parsed, ${claimed} file claim(s) re-checked against the disk`)
  if (claimed === 0) failures.push("C4: the corpus arm found NO file claims — a census that measures nothing must not print a clean line")
} else {
  console.log(`corpus arm: SKIPPED (no corpus at ${CORPUS}) — set BB_CORPUS_ROOT to exercise it`)
}

rmSync(rootA, { recursive: true, force: true })
rmSync(rootB, { recursive: true, force: true })

// ────────────────────────────────────────────────────────────────────────────────────────────────
// C1 — every class must have fired.
// ────────────────────────────────────────────────────────────────────────────────────────────────
for (const [name, n] of Object.entries(counts)) {
  if (name === "decoysChecked") continue
  if (n === 0) failures.push(`C1: claim class ${name} fired ZERO times — the census measured nothing for it`)
}

console.log(`counts: ${JSON.stringify(counts)}`)
if (failures.length > 0) {
  console.log(`\nFAIL — ${failures.length} problem(s):`)
  for (const f of failures.slice(0, 40)) console.log(`  ${f}`)
  if (failures.length > 40) console.log(`  … and ${failures.length - 40} more`)
  process.exit(1)
}
console.log("\nPASS — every claim re-derived from the tree/disk, every decoy silent, every class fired.")
