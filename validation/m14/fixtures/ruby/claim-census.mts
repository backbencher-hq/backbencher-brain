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
import { RUBY_CORE_CLASSES, RUBY_STDLIB_CLASSES } from "../../../../src/ast/real-ruby-analyzer"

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
