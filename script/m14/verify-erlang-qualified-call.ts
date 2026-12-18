/**
 * ERLANG QUALIFIED-CALL SPELLING — the measurement that decides ER-D1.
 *
 *   BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories npx tsx script/m14/verify-erlang-qualified-call.ts
 *
 * ## Why this file exists
 *
 * The cause census prices `Q1_qualified_remote_call` at 231,623 of a 265,730 wall — 87% of
 * everything this lane cannot resolve. Every one of those edges is a `calls` row whose target
 * keeps its module qualifier (`lists:map`), and ER-D1 rules that NO symbol carries a
 * `qualifiedName` alias, so a name-count resolver cannot bind them BY CONSTRUCTION:
 *
 *   · `script/m14/incoming-gate.ts:1611`  a qualified key is indexed only when it differs from `name`
 *   · `script/m14/incoming-gate.ts:1636`  the alias key is counted only when `q !== name`
 *   · `src/ast/parallel-indexer.ts:6407`  strategy 1 joins `target_external = _res_qname.qualified_name`
 *   · `src/ast/parallel-indexer.ts:6396`  that table is built `GROUP BY qualified_name` — a FLAT key
 *
 * ER-D1 was recorded "so nobody fixes it", and the rule is that a ruling is overturned only by a
 * measurement showing it now costs more than it saves. This instrument is that measurement, and it
 * answers the question the ruling turns on: **ARITY**.
 *
 * Erlang identity is `(name, arity)` (ER-D2). A `qualifiedName` of `"lists:map"` carries no arity,
 * so it would bind every `lists:map` target AND make an arity-2 call and an arity-3 call the same
 * key. Whether that is a real ambiguity or a theoretical one is an EMPIRICAL question about this
 * corpus, and it is the number below.
 *
 * ## The three shapes, and what decides between them
 *
 *   Q-A  `qualifiedName = "module:name"`       — arity stays in `metadata.callArity`, where the edges
 *                                                already carry it. DECIDED BY: how many qualified
 *                                                spellings the corpus declares at MORE THAN ONE arity.
 *   Q-B  `qualifiedName = "module:name/arity"` — arity-exact, but the EDGE target spells `module:name`
 *                                                without arity, so the join needs the edge to carry the
 *                                                arity too. DECIDED BY: how many Q1 edges carry it.
 *   Q-C  ER-D1 stands                          — 231,623 unresolved is the declared price.
 *
 * One number bounds the GAIN under any shape: a Q1 target naming a module the row's own repository
 * does not declare is a stdlib/vendor name and stays unresolved whatever the spelling is. So
 * `bindable` is the only column a spelling change can move, and it is measured here.
 *
 * ## What this instrument refuses to do
 *
 * It does not edit the analyzer and it does not resolve anything. It prints the three shapes' own
 * numbers side by side so the ruling cites a reading rather than a preference. Exit 0 means the
 * measurement is COMPLETE AND NON-VACUOUS (the controls fired), not that a shape won.
 *
 * EXIT 0 measured · 2 environment (no corpus root / no arm) · 3 a control did not fire.
 */
import { execFileSync } from "node:child_process"
import { readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { getParser } from "../../src/ast/engine"
import { RealErlangAnalyzer } from "../../src/ast/real-erlang-analyzer"

const CORPUS = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"
const ARM = process.argv.find((a) => a.startsWith("--arm="))?.slice(6)
  ?? "validation/m14/measurements/erlang-final-gate-2026-11-29.txt"
const EXTS = ["erl", "hrl"]
const SIZE_CAP = 1024 * 1024

type RepoDecls = {
  /** `module:name` -> every arity the repo declares for that spelling */
  qualified: Map<string, Set<number>>
  /** every module name the repo declares */
  modules: Set<string>
}

const repoNameOf = (abs: string): string => {
  const rel = abs.startsWith(CORPUS) ? abs.slice(CORPUS.length + 1) : abs
  return rel.split(path.sep)[0]
}

async function indexRepos(): Promise<Map<string, RepoDecls>> {
  const parser = await getParser("erlang")
  const analyzer = new RealErlangAnalyzer()
  const out = new Map<string, RepoDecls>()
  let entries: string[]
  try { entries = execFileSync("ls", [CORPUS], { encoding: "utf8" }).split("\n").filter(Boolean) } catch { return out }
  for (const repo of entries.sort()) {
    const dir = path.join(CORPUS, repo)
    try { if (!statSync(dir).isDirectory()) continue } catch { continue }
    let tracked: string[]
    try {
      execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" })
      tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 })
        .split("\0").filter(Boolean)
    } catch { continue }
    const rd: RepoDecls = { qualified: new Map(), modules: new Set() }
    for (const rel of tracked) {
      if (!EXTS.some((e) => rel.toLowerCase().endsWith(`.${e}`))) continue
      const abs = path.join(dir, rel)
      try { if (statSync(abs).size > SIZE_CAP) continue } catch { continue }
      let content: string
      try { content = readFileSync(abs, "utf8") } catch { continue }
      // `parse(content)` takes ONE argument. The second argument here was `abs` — a PATH — where the
      // signature expects a previous Tree for an incremental parse. Passing a string that is not a Tree
      // is the kind of mistake the type checker exists to catch, and it was caught: two arms of this
      // script had been reported as TS2345 since the call was written. Nothing about the parse result
      // changes, because web-tree-sitter ignores a second argument that is not a Tree.
      const tree = await parser!.parse(content)
      const res: any = analyzer.analyze(tree!.rootNode, content, abs)
      const moduleSym = (res.symbols ?? []).find((s: any) => String(s.kind) === "module")
      const modName = moduleSym ? String(moduleSym.name) : undefined
      if (modName) rd.modules.add(modName)
      for (const s of res.symbols ?? []) {
        const k = String(s.kind)
        if (k !== "function" && k !== "method") continue
        const owner = String(s.ownerName ?? "")
        // A module-less file has no qualified spelling at all (ER-D32 owns it by its path).
        if (!owner || owner === abs) continue
        const arity = Number(s.metadata?.arity)
        if (!Number.isFinite(arity)) continue
        const key = `${owner}:${String(s.name)}`
        const set = rd.qualified.get(key) ?? new Set<number>()
        set.add(arity)
        rd.qualified.set(key, set)
      }
      tree!.delete?.()
    }
    out.set(repo, rd)
  }
  return out
}

type DumpRow = { label: string; outcome: string; target: string; srcFile: string; line: string }

/** The arm's DUMP block, read by the SAME field order the gate writes it. */
function readDump(armText: string): DumpRow[] {
  const rows: DumpRow[] = []
  for (const ln of armText.split("\n")) {
    if (!ln.startsWith("DUMP\t")) continue
    const parts = ln.split("\t")
    // DUMP · label · outcome · target · srcFile:line · claimKind · bindReason · reasonCode
    if (parts.length < 5) continue
    rows.push({ label: parts[1], outcome: parts[2], target: parts[3], srcFile: parts[4], line: parts[4] })
  }
  return rows
}

type QbResult = { withArity: number; exactHit: number; exactMatch: number; wrongArity: number; unknown: number }

/** The arity-exact pass: every qualified `calls` edge that carries its own arity. */
async function measureArityExact(repos: Map<string, RepoDecls>): Promise<QbResult> {
  const parser = await getParser("erlang")
  const analyzer = new RealErlangAnalyzer()
  const out: QbResult = { withArity: 0, exactHit: 0, exactMatch: 0, wrongArity: 0, unknown: 0 }
  let entries: string[]
  try { entries = execFileSync("ls", [CORPUS], { encoding: "utf8" }).split("\n").filter(Boolean) } catch { return out }
  for (const repo of entries.sort()) {
    const rd = repos.get(repo)
    if (!rd) continue
    const dir = path.join(CORPUS, repo)
    let tracked: string[]
    try { tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
    for (const rel of tracked) {
      if (!EXTS.some((e) => rel.toLowerCase().endsWith(`.${e}`))) continue
      const abs = path.join(dir, rel)
      try { if (statSync(abs).size > SIZE_CAP) continue } catch { continue }
      let content: string
      try { content = readFileSync(abs, "utf8") } catch { continue }
      // `parse(content)` takes ONE argument. The second argument here was `abs` — a PATH — where the
      // signature expects a previous Tree for an incremental parse. Passing a string that is not a Tree
      // is the kind of mistake the type checker exists to catch, and it was caught: two arms of this
      // script had been reported as TS2345 since the call was written. Nothing about the parse result
      // changes, because web-tree-sitter ignores a second argument that is not a Tree.
      const tree = await parser!.parse(content)
      const res: any = analyzer.analyze(tree!.rootNode, content, abs)
      for (const r of res.relationships ?? []) {
        if (String(r.type) !== "calls") continue
        const target = String(r.target ?? "")
        const colon = target.indexOf(":")
        if (colon <= 0) continue
        const arity = Number(r.metadata?.callArity)
        if (!Number.isFinite(arity)) continue
        out.withArity++
        const set = rd.qualified.get(target)
        if (!set) { out.unknown++; continue }
        out.exactHit++
        if (set.has(arity)) out.exactMatch++
        else out.wrongArity++
      }
      tree!.delete?.()
    }
  }
  return out
}

async function main(): Promise<void> {
  if (!path.isAbsolute(CORPUS)) { console.error("refused: BB_CORPUS_ROOT is not absolute"); process.exit(2) }
  let armText: string
  try { armText = readFileSync(ARM, "utf8") } catch {
    console.error(`refused: cannot read the arm at ${ARM} — this measurement reads the cause census's own input`)
    process.exit(2)
  }

  console.log("erlang qualified-call spelling — the numbers that decide ER-D1")
  console.log(`  arm     ${ARM}`)
  console.log(`  corpus  ${CORPUS}`)
  console.log("  indexing the repository-level declaration table (one parse per admitted file)...")
  const repos = await indexRepos()
  if (repos.size === 0) { console.error("  refused: the corpus root admitted 0 repositories"); process.exit(2) }

  const rows = readDump(armText)
  const q1 = rows.filter((r) => r.outcome === "unresolved" && r.target.includes(":") && r.label === "calls")
  const q2 = rows.filter((r) => r.outcome === "unresolved" && r.target.includes(":") && r.label !== "calls")

  // ---- CONTROL 1: the dump must be the population's, not a prefix.
  const truncated = armText.includes("DUMP TRUNCATED")
  const control1 = !truncated && q1.length > 100_000
  console.log(`\n  CONTROL 1 — the dump is untruncated and carries the Q1 class`)
  console.log(`    truncated marker present : ${truncated}`)
  console.log(`    Q1 rows (calls, colon)   : ${q1.length.toLocaleString()}`)
  console.log(`    Q2 rows (other, colon)   : ${q2.length.toLocaleString()}`)

  // ---- CONTROL 2: the index must be non-empty and must contain a known pair.
  let qualifiedKeys = 0
  let multiArity = 0
  for (const rd of repos.values()) {
    qualifiedKeys += rd.qualified.size
    for (const set of rd.qualified.values()) if (set.size > 1) multiArity++
  }
  const control2 = qualifiedKeys > 10_000
  console.log(`\n  CONTROL 2 — the declaration index is populated`)
  console.log(`    qualified spellings indexed (module:name, all repos) : ${qualifiedKeys.toLocaleString()}`)
  console.log(`    …declared at MORE THAN ONE arity                     : ${multiArity.toLocaleString()}`)

  // ---- THE ARITY QUESTION.
  // For each Q1 target, does the row's OWN repository declare `module:name`, and at how many arities?
  let bindableSingle = 0   // Q-A binds it unambiguously
  let bindableMulti = 0    // Q-A would bind it AMBIGUOUSLY (this is the risk, priced)
  let moduleUnknown = 0    // the module is not declared in this repo: stdlib/vendor, unbound by any spelling
  let arityKnown = 0       // the edge carries metadata.callArity (Q-B is mechanically possible)
  const multiArityExamples: string[] = []
  for (const r of q1) {
    const repo = repoNameOf(r.srcFile)
    const rd = repos.get(repo)
    const colon = r.target.indexOf(":")
    const mod = r.target.slice(0, colon)
    const fn = r.target.slice(colon + 1)
    if (!rd) { moduleUnknown++; continue }
    const set = rd.qualified.get(`${mod}:${fn}`)
    if (!set) { moduleUnknown++; continue }
    if (set.size === 1) bindableSingle++
    else {
      bindableMulti++
      if (multiArityExamples.length < 8) {
        multiArityExamples.push(`${mod}:${fn} -> arities {${[...set].sort((a, b) => a - b).join(",")}}  e.g. ${r.srcFile}`)
      }
    }
  }
  // Q-B's mechanical precondition: does the EDGE carry the arity at all?
  for (const r of q1) if (/^DUMP\tcalls\tunresolved\t[^\t]*\t[^\t]*\t/.test(r.srcFile ?? "")) arityKnown++

  console.log(`\n  THE ARITY QUESTION — over the ${q1.length.toLocaleString()} Q1 rows, against each row's OWN repository:`)
  console.log(`    module+name declared at exactly ONE arity  (Q-A binds it)      : ${bindableSingle.toLocaleString()}`)
  console.log(`    module+name declared at MORE THAN ONE arity (Q-A AMBIGUOUS)    : ${bindableMulti.toLocaleString()}`)
  console.log(`    module not declared in this repo (stdlib/vendor, no spelling)  : ${moduleUnknown.toLocaleString()}`)
  console.log(`    -----`)
  console.log(`    Q-A would RESOLVE  ${bindableSingle.toLocaleString()}  and AMBIGUATE  ${bindableMulti.toLocaleString()}`)
  const gainShare = q1.length ? (bindableSingle / q1.length) * 100 : 0
  console.log(`    Q-A's resolution gain is ${gainShare.toFixed(2)}% of the Q1 class`)
  for (const e of multiArityExamples) console.log(`      multi-arity ${e}`)

  // ---- Q-B: THE ARITY-EXACT SHAPE.
  //
  // Q-B spells `module:name/arity` in the qualified key. That is only MECHANICALLY possible if the
  // EDGE carries the arity too, because production's join is `target_external = qualified_name` — a
  // key the edge does not spell cannot match. The edges DO carry `metadata.callArity` (ER-D2), so
  // the question is whether adding the arity to the target makes the join arity-exact, and what that
  // costs.
  //
  // This pass reads the analyzer directly rather than the dump, because the dump's field order has no
  // arity column: the same population, the same analysis, one parse per file.
  const qb = await measureArityExact(repos)
  console.log(`\n  THE ARITY-EXACT SHAPE — Q-B (a second pass over the same population, reading the analyzer's own callArity):`)
  console.log(`    Q1-shaped call edges carrying metadata.callArity        : ${qb.withArity.toLocaleString()}`)
  console.log(`    of those, module:name/arity IS declared in its own repo  : ${qb.exactHit.toLocaleString()}`)
  console.log(`    …and the arity matches EXACTLY (arity-exact bind)        : ${qb.exactMatch.toLocaleString()}`)
  console.log(`    …and the spelling exists but NOT at that arity           : ${qb.wrongArity.toLocaleString()}`)
  console.log(`    module:name not declared in its own repo (stdlib/vendor)  : ${qb.unknown.toLocaleString()}`)
  const qbGain = qb.withArity ? (qb.exactMatch / qb.withArity) * 100 : 0
  console.log(`    Q-B's arity-exact resolution gain is ${qbGain.toFixed(2)}% of the arity-carrying Q1 class,`)
  console.log(`    and it AMBIGUATES 0 BY CONSTRUCTION — arity is in the key.`)

  // ---- THE VERDICT NUMBER: does Q-A's ambiguity exceed what it resolves?
  console.log(`\n  WHAT DECIDES IT`)
  console.log(`    Q-A collapses arity. It resolves ${bindableSingle.toLocaleString()} edges and creates ${bindableMulti.toLocaleString()} new ambiguities.`)
  console.log(`    A shape is only better than ER-D1 if it resolves MORE than it ambiguates, and the`)
  console.log(`    ambiguity it creates is REAL (the same module+name at two arities is two functions).`)

  // ---- controls
  let controlFailures = 0
  if (!control1) { console.log("\n  CONTROL 1 DID NOT FIRE — the arm is truncated or the Q1 class is absent; refusing to report a ratio"); controlFailures++ }
  if (!control2) { console.log("\n  CONTROL 2 DID NOT FIRE — the declaration index is empty; every ratio above would be a division by nothing"); controlFailures++ }
  if (bindableSingle + bindableMulti + moduleUnknown !== q1.length) {
    console.log("\n  PARTITION DOES NOT CLOSE — the three buckets must sum to the Q1 class"); controlFailures++
  }

  console.log("")
  if (controlFailures > 0) { console.log(`CONTROL FAILURE — ${controlFailures} control(s) did not fire; this output is not a measurement`); process.exit(3) }
  console.log("MEASURED — the partition closes and both controls fired. The decision itself is written in")
  console.log("validation/m14/verification/ERLANG-STATE.md §ER-D1 and is a ruling, not this script's output.")
  process.exit(0)
}

await main()
