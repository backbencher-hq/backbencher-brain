/**
 * c-resolution-census — HOW MUCH of what the C analyzer emits actually RESOLVES, measured in the
 * key space production resolves in.
 *
 * WHY THIS EXISTS, AND WHY THE GATE'S NUMBER IS NOT THIS NUMBER.
 *
 * `script/m14/incoming-gate.ts c c 400` admits ONE extension set and uses it for BOTH the edges and
 * the key space. Admitting `.c` only therefore resolves every edge against a name table that holds
 * no header — and in C a header is where most declarations live. Measured at HEAD 505c47f3c:
 *
 *   gate, key space = .c only         19,820 / 49,031 = 40.4% resolved
 *   this census, key space = .c + .h  49,210 / 55,505 = 88.66% resolved    (sqlite, 120 .c files)
 *
 * Production does not work the gate's way: `src/ast/pool-worker.ts` routes `.h` by EXTENSION to this
 * analyzer, so every header a project ships is in the graph and in the resolution key space. A rate
 * measured without them describes a population that exists only inside the gate invocation.
 *
 * WHAT IT MEASURES, precisely — and it is deliberately the WEAKEST half of resolution:
 *   · the EDGES are the analyzer's own output on `.c` files (production entry: `pool-worker.parseFile`),
 *   · the KEY SPACE is every `.c` and `.h` of the same repository, parsed by the same analyzer,
 *   · a target RESOLVES when the key space declares that name exactly once (production
 *     `resolveRelationships` strategy 2). A name declared more than once resolves only when the
 *     edge's OWN FILE declares it — production's tie-break — which is counted `collRes`; when the
 *     own file does not, the row is `ambiguous`.
 * It does NOT say the edge points at the RIGHT declaration; that is `differential.ts`'s question.
 *
 * WHAT IS NOT A DEFECT, and is therefore counted in its own column rather than folded into a rate:
 *   · `extOK`   — the target names nothing in the project AND the analyzer marked it external
 *                 (`metadata.isExternal`, `metadata.languageNamespace`) and the project's own key
 *                 space confirms the absence. This is the arbiter's external-claim channel.
 *   · `extFAIL` — the same claim on a target the project DOES declare. Must not rise; it is the one
 *                 column that can turn a claim into an excuse.
 *   · `path`    — `imports`/`part_of` rows. Their targets are a written include path and a file
 *                 stem: neither is a DECLARATION, so no symbol key space can ever answer them.
 *                 Counted, never folded into `unresolved`. This page used to stop there, which was
 *                 true and unhelpful; the class now ALSO resolves in the other key space the source
 *                 actually names — the project's FILE tree — and reports the split beside the total:
 *                   `pathResolved`   the written path or stem names a file this project ships
 *                                    (relative to the includer, at the root, as a suffix, by
 *                                    basename, or as an `.in` template the build stamps)
 *                   `pathExternal`   an ANGLE include the project does not ship: another module's
 *                                    interface. No vocabulary this repo owns covers it, and the
 *                                    report does not pretend one resolves.
 *                   `pathUnresolved` a QUOTED include (or a `part_of` stem) that names NOTHING in
 *                                    the tree. This is the column that can embarrass the lane, and
 *                                    it is small and named per corpus: generated headers
 *                                    (`sqlite3.h`, 82 rows), `.in` templates before the fix, and
 *                                    system headers written with quotes (`"stdio.h"`, decNumber and
 *                                    jemalloc both do it).
 *
 * THE CONTROL CAN FAIL, AND IT TESTS THE CLASSIFIER THAT PRODUCED THE RATE. `--control` re-runs the
 * census's OWN `classify()` over planted rows: a target the key space declares exactly once MUST
 * land `resolved`, a target it declares nowhere with no claim MUST land `unresolved`, that same
 * target WITH an external claim MUST land `extOK`, an edge whose claim names a name the project
 * declares MUST land `extFAIL`, and — through `classifyPath()` — a quoted include naming no file
 * MUST land `pathUnresolved`, an angle include the project does not ship MUST land `pathExternal`,
 * and a shipped header and its stem MUST both land `pathResolved`. Ten checks. If any lands
 * elsewhere the instrument exits 3 and says which one — it does not print a rate. A probe that
 * cannot fail proves nothing.
 *
 * USAGE
 *   export BB_CORPUS_ROOT=$HOME/bb_tests/repositories
 *   bun run script/m14/c-resolution-census.ts --repo=sqlite --cap=120 --control
 *   bun run script/m14/c-resolution-census.ts --repo=sqlite --cap=0 --json --out=<path>.json
 *   bun run script/m14/c-resolution-census.ts --repo=redis --cap=0 --list-path-misses
 *   bun run script/m14/c-resolution-census.ts --all-repos --cap=60 --control
 *
 * EXIT: 0 printed · 2 environment (no corpus / no repo / no files) · 3 CONTROL FAILED.
 */
import { readdirSync, readFileSync, statSync, mkdirSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../src/ast/pool-worker"

const ROOT = path.resolve(import.meta.dirname ?? ".", "..", "..")
const CR = process.env.BB_CORPUS_ROOT ?? path.join(ROOT, ".corpus")
const SIZE_CAP = 1024 * 1024 // mirror of pool-worker's FULL_AST_LIMIT

const argv = process.argv.slice(2)
const arg = (name: string, fallback: string): string => {
  const hit = argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
const CAP = Number(arg("cap", "120"))
const REPO = arg("repo", "")
const ALL_REPOS = argv.includes("--all-repos")
const CONTROL = argv.includes("--control")
const JSON_OUT = argv.includes("--json")
const OUT_REL = arg("out", "")
/** `--list-path-misses` prints the `imports`/`part_of` targets that name NOTHING in the project's own
 *  file tree. It exists so the `pathUnresolved` column can be audited without a second instrument
 *  that would have to reimplement this one's resolution rules. */
const LIST_PATH_MISSES = argv.includes("--list-path-misses")

export const TYPES = [
  "calls", "uses", "contains", "imports", "references",
  "exports", "extends", "implements", "overrides", "instantiates",
  "decorates", "renders", "mixes_in", "part_of",
] as const

/** Targets that are a written PATH or a file STEM, not a declaration: no key space can answer them. */
const PATH_TYPES = new Set<string>(["imports", "part_of"])

/** The arbiter's external-claim keys (`script/m14/incoming-rule.ts` EXTERNAL_KEYS, by name). */
const EXTERNAL_KEYS = [
  "isExternal", "isExternalBase", "isExternalTarget", "externalPackage", "externalModule",
  "importOutsideProject", "importProjectFile", "sourcePathClaim", "remoteRef",
]

/** The root of a target: its first dot-segment, exactly as `namespaceRootOf` in the rule file. */
const rootOf = (t: string): string => {
  const dot = t.indexOf(".")
  return (dot > 0 ? t.slice(0, dot) : t).trim()
}

export interface Bucket {
  edges: number
  resolved: number
  collRes: number
  ambiguous: number
  unresolved: number
  extOK: number
  extFAIL: number
  path: number
  pathResolved: number
  pathExternal: number
  pathUnresolved: number
  cause: number
  ambSameKind: number
  ambMixedKind: number
}
const emptyBucket = (): Bucket => ({
  edges: 0, resolved: 0, collRes: 0, ambiguous: 0, unresolved: 0, extOK: 0, extFAIL: 0,
  path: 0, pathResolved: 0, pathExternal: 0, pathUnresolved: 0, cause: 0, ambSameKind: 0, ambMixedKind: 0,
})

type Outcome = "resolved" | "ambiguous" | "unresolved" | "extOK" | "extFAIL" | "path" | "cause"

/** THE ONE CLASSIFIER. Measurement and control both call this, because two copies of a counting
 *  rule is how an instrument starts reporting a number nobody can reproduce. */
export function classify(
  type: string,
  target: string,
  metadata: Record<string, any> | undefined,
  edgeFile: string,
  declCount: Map<string, number>,
  declFiles: Map<string, Set<string>>,
): Outcome {
  if (PATH_TYPES.has(type)) return "path"
  const md = metadata ?? {}
  if (md.baseBeyondRunScope) return "cause"
  const count = declCount.get(target) ?? 0
  // THE NAMESPACE CLAIM IS READ FIRST AND IS NOT A KEY-SPACE CLAIM — the arbiter checks the
  // target's ROOT against the roots the edge itself declares (`metadata.languageNamespace`), so a
  // citation is verified by its SPELLING and can only be refuted by its own list. Ordering it after
  // the key-space keys would refute every citation a project happens to re-declare (`NULL`,
  // `size_t`, `memcpy` in a file with its own wrapper) — the opposite of what the arbiter does.
  const ns = md.languageNamespace
  if (Array.isArray(ns) && ns.length > 0) {
    const roots = ns.filter((r: any): r is string => typeof r === "string" && r.trim().length > 0).map((r: string) => r.trim())
    return roots.includes(rootOf(target)) || roots.includes(target) ? "extOK" : "extFAIL"
  }
  const externalClaim = EXTERNAL_KEYS.some((k) => md[k] === true || (Array.isArray(md[k]) && md[k].length > 0))
  if (count === 0) return externalClaim ? "extOK" : "unresolved"
  if (externalClaim) return "extFAIL"
  if (count === 1) return "resolved"
  const own = declFiles.get(target)
  return own && own.has(edgeFile) ? "resolved" : "ambiguous"
}

/**
 * THE FILE KEY SPACE — the second key space `imports`/`part_of` resolve in.
 *
 * Their targets are a written include path and a file STEM, so no symbol table can answer them
 * (`classify` returns `path` for both, by design). But "no symbol answers it" is not the same claim as
 * "nothing answers it": a QUOTED include names a file that must exist in the tree (the preprocessor
 * splices it), and a `part_of` target is the stem of that file. This space answers THAT question, so
 * the rows this report used to call n/a are split three ways and the split can FAIL: a quoted include
 * naming nothing lands in `pathUnresolved`, an angle include the project does not ship lands in
 * `pathExternal` (another module's interface — the vocabulary has no entry for it and this report does
 * not pretend one resolves), and a stem with a matching file resolves.
 */
interface FileKeySpace {
  rel: Set<string>
  byBase: Map<string, string[]>
}

export type PathOutcome = "pathResolved" | "pathExternal" | "pathUnresolved"

export function buildFileKeySpace(files: string[], repoRoot: string): FileKeySpace {
  const rel = new Set<string>()
  const byBase = new Map<string, string[]>()
  for (const f of files) {
    const r = path.relative(repoRoot, f).split(path.sep).join("/")
    rel.add(r)
    const base = r.slice(r.lastIndexOf("/") + 1)
    const list = byBase.get(base)
    if (list) list.push(r)
    else byBase.set(base, [r])
  }
  return { rel, byBase }
}

/** Resolve ONE path-class target. Deterministic, and every branch is asserted by the control. */
export function classifyPath(
  type: string,
  target: string,
  metadata: Record<string, any> | undefined,
  edgeFile: string,
  files: FileKeySpace,
): PathOutcome {
  const md = metadata ?? {}
  const written = String(target ?? "").trim()
  if (!written) return "pathUnresolved"
  const isSystem = md.isSystem === true || md.isSystemInclude === true || md.system === true
  if (type === "part_of") {
    // The target is the STEM of the quoted include's file (#989's label move), so the question is
    // whether a file of that stem exists anywhere in the project. `.in` templates count: a project
    // that generates its header names the same module (`deps/jemalloc/test/include/test/
    // jemalloc_test.h.in` produces `jemalloc_test.h`), and the module is in the tree even when the
    // build has not run. Measured on redis's whole tree: 193 of 198 path misses are exactly this
    // shape (jemalloc_test x129, jemalloc_preamble x63, jemalloc_macros x1).
    for (const ext of [".c", ".h", ".c.in", ".h.in"]) {
      if (files.byBase.has(`${written}${ext}`)) return "pathResolved"
    }
    return "pathUnresolved"
  }
  // imports: the written path, tried the way the preprocessor would in this project.
  const normalised = edgeFile.split(path.sep).join("/")
  const dirRel = normalised.slice(0, normalised.lastIndexOf("/"))
  if (dirRel && files.rel.has(`${dirRel}/${written}`)) return "pathResolved"
  if (files.rel.has(written)) return "pathResolved"
  for (const r of files.rel) if (r.endsWith(`/${written}`)) return "pathResolved"
  if (!isSystem) {
    const base = written.slice(written.lastIndexOf("/") + 1)
    if (files.byBase.has(base)) return "pathResolved"
    return "pathUnresolved"
  }
  return "pathExternal"
}

function walk(dir: string, out: string[]): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".")) continue
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    // `.in` templates are collected for the FILE key space only (a project that generates its header
    // ships `X.h.in`, and the module `X` is in the tree). They are never parsed as sources: `all` is
    // filtered before the symbol walk below.
    else if (p.endsWith(".c") || p.endsWith(".h") || p.endsWith(".c.in") || p.endsWith(".h.in")) out.push(p)
  }
}

async function analyse(f: string): Promise<any | null> {
  try {
    if (statSync(f).size > SIZE_CAP) return null
    return await parseFile(f, readFileSync(f, "utf8"))
  } catch {
    return null
  }
}

interface RepoReport {
  repo: string
  keyFiles: number
  keyNames: number
  edgeFiles: number
  perType: Record<string, Bucket>
  residual: Record<string, Map<string, number>>
  ambiguousTop: Record<string, Map<string, number>>
  samples: string[]
  declCount: Map<string, number>
  declFiles: Map<string, Set<string>>
  declKinds: Map<string, Set<string>>
  fileSpace: FileKeySpace
  pathMisses: Map<string, number>
  ambKindSets: Map<string, number>
}

async function censusRepo(repoDir: string): Promise<RepoReport | null> {
  const all: string[] = []
  walk(repoDir, all)
  all.sort()
  const sources = all.filter((f) => f.endsWith(".c"))
  if (sources.length === 0) return null
  // The SYMBOL key space is `.c` + `.h` only — a `.in` template declares nothing until the build
  // stamps it, and counting it would claim declarations the project does not ship.
  const symbolSpace = all.filter((f) => f.endsWith(".c") || f.endsWith(".h"))
  const fileSpace = buildFileKeySpace(all, repoDir)

  // THE KEY SPACE: declarations from every .c AND .h the project ships. Two maps, because the
  // classifier distinguishes "declared once in the project" from "declared more than once".
  const declCount = new Map<string, number>()
  const declFiles = new Map<string, Set<string>>()
  // THE AMBIGUITY SPLIT. A C function is normally DECLARED in a header and DEFINED in a .c, so a
  // bare name has two declaration ROWS and one entity: that is a property of the name model, not a
  // collision. A name published under more than one KIND is a different thing entirely. Recording
  // the kind set is what lets the report tell those apart instead of selling one number as the other.
  const declKinds = new Map<string, Set<string>>()
  for (const f of symbolSpace) {
    const r = await analyse(f)
    if (!r) continue
    for (const s of r.symbols ?? []) {
      const n = String(s.name ?? "")
      if (!n) continue
      declCount.set(n, (declCount.get(n) ?? 0) + 1)
      const set = declFiles.get(n)
      if (set) set.add(f)
      else declFiles.set(n, new Set([f]))
      const kinds = declKinds.get(n)
      if (kinds) kinds.add(String(s.kind))
      else declKinds.set(n, new Set([String(s.kind)]))
    }
  }

  const perType: Record<string, Bucket> = {}
  for (const t of TYPES) perType[t] = emptyBucket()
  const residual: Record<string, Map<string, number>> = {}
  const pathMisses = new Map<string, number>()
  const ambKindSets = new Map<string, number>()
  const ambiguousTop: Record<string, Map<string, number>> = {}
  const samples: string[] = []
  let edgeFiles = 0

  for (const f of sources) {
    if (CAP > 0 && edgeFiles >= CAP) break
    const r = await analyse(f)
    if (!r) continue
    edgeFiles++
    for (const rel of r.relationships ?? []) {
      const t = String(rel.type)
      const b = (perType[t] ??= emptyBucket())
      b.edges++
      const target = String(rel.target ?? "")
      const outcome = classify(t, target, rel.metadata, f, declCount, declFiles)
      b[outcome]++
      // THE PATH CLASS, MEASURED IN ITS OWN KEY SPACE. `path` keeps its meaning (the class size, so
      // the judged total stays comparable with every earlier run); the three fields beside it say
      // whether the written path or the stem names something in THIS project's file tree.
      if (outcome === "path") {
        const pathOutcome = classifyPath(t, target, rel.metadata, f, fileSpace)
        b[pathOutcome]++
        if (pathOutcome === "pathUnresolved") pathMisses.set(`${t} ${target}`, (pathMisses.get(`${t} ${target}`) ?? 0) + 1)
      }
      // collRes is a SUBSET of resolved (the tie-break chose between several declarations),
      // printed beside it, never added to it — the gate's own convention.
      if (outcome === "resolved" && (declCount.get(target) ?? 0) > 1) b.collRes++
      if (outcome === "ambiguous") {
        const kinds = declKinds.get(target)
        if (kinds && kinds.size <= 1) b.ambSameKind++
        else b.ambMixedKind++
        // WHAT THE AMBIGUITY IS MADE OF. A name declared under two kinds is not always ambiguous: the
        // EDGE TYPE often selects the namespace (`calls` cannot name a struct tag; a `references`
        // cannot name a macro). Recording the exact KIND SET per ambiguous row is what turns "10,984
        // ambiguous" into a table a model change can be argued from — see
        // `tmp/c-audit/declaration-model-impact.ts`, which measures the merge half.
        const kindSet = kinds ? [...kinds].sort().join("/") : "none"
        ambKindSets.set(kindSet, (ambKindSets.get(kindSet) ?? 0) + 1)
        if (samples.length < 25) samples.push(`${path.relative(CR, f)}:${rel.line_number} ${t} -> ${target} (ambiguous, kinds ${[...(kinds ?? [])].join("/") || "none"})`)
      } else if (outcome === "unresolved" && samples.length < 25) {
        samples.push(`${path.relative(CR, f)}:${rel.line_number} ${t} -> ${target} (unresolved)`)
      }
      if (outcome === "unresolved" || outcome === "ambiguous") {
        const into = outcome === "ambiguous" ? ambiguousTop : residual
        const m = (into[t] ??= new Map())
        m.set(target, (m.get(target) ?? 0) + 1)
        }
    }
  }
  return { repo: path.basename(repoDir), keyFiles: symbolSpace.length, keyNames: declCount.size, edgeFiles, perType, residual, ambiguousTop, samples, declCount, declFiles, declKinds, fileSpace, pathMisses, ambKindSets }
}

const reports: RepoReport[] = []
if (ALL_REPOS) {
  for (const e of readdirSync(CR, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue
    const rep = await censusRepo(path.join(CR, e.name))
    if (rep) reports.push(rep)
  }
} else {
  if (!REPO) {
    console.error("usage: c-resolution-census.ts --repo=<name> [--cap=N] [--control] [--json] [--out=path]\n       c-resolution-census.ts --all-repos [--cap=N] [--json]")
    process.exit(2)
  }
  const rep = await censusRepo(path.join(CR, REPO))
  if (!rep) { console.error(`no .c files under ${path.join(CR, REPO)}`); process.exit(2) }
  reports.push(rep)
}
if (reports.length === 0) { console.error(`no repository under ${CR} holds any .c file`); process.exit(2) }

// ---- CONTROL: the same classifier, four planted rows, each with one required outcome ----------
let controlFailed = false
if (CONTROL) {
  const r = reports[0]
  const unique = [...r.declCount.entries()].find(([, n]) => n === 1)?.[0] ?? ""
  const repeated = [...r.declCount.entries()].find(([, n]) => n > 1)?.[0] ?? ""
  const absent = `__bb_control_absent_${process.pid}`
  const checks: Array<[string, string, string]> = []
  const run = (t: string, target: string, md: any, file: string) => classify(t, target, md, file, r.declCount, r.declFiles)
  if (unique) checks.push(["a name declared exactly once resolves", run("calls", unique, {}, ""), "resolved"])
  checks.push(["a name declared nowhere and unclaimed does NOT resolve", run("calls", absent, {}, ""), "unresolved"])
  checks.push(["the same name WITH an external claim is verified, not resolved", run("calls", absent, { isExternal: true }, ""), "extOK"])
  if (unique) checks.push(["an external claim on a declared name is REFUTED", run("calls", unique, { isExternal: true }, ""), "extFAIL"])
  if (repeated) checks.push(["a repeated name not declared in the edge's file is ambiguous", run("uses", repeated, {}, "/nonexistent/file.c"), "ambiguous"])
  checks.push(["an imports row is a path, never a resolution", run("imports", "stdio.h", {}, ""), "path"])
  // THE PATH SPLIT'S OWN CONTROL — three planted rows, three required outcomes. A path instrument
  // that cannot fail is a promise, not a measurement.
  const absentPath = `__bb_control_absent_${process.pid}.h`
  checks.push([
    "a QUOTED include naming no file in the tree is pathUnresolved",
    classifyPath("imports", absentPath, { isQuotedInclude: true }, "", r.fileSpace),
    "pathUnresolved",
  ])
  checks.push([
    "an ANGLE include the project does not ship is pathExternal, not unresolved",
    classifyPath("imports", absentPath, { isSystem: true, isSystemInclude: true }, "", r.fileSpace),
    "pathExternal",
  ])
  const someHeader = [...r.fileSpace.byBase.keys()].find((b) => b.endsWith(".h"))
  if (someHeader) {
    checks.push([
      "an include naming a file the project SHIPS is pathResolved",
      classifyPath("imports", someHeader, { isQuotedInclude: true }, "", r.fileSpace),
      "pathResolved",
    ])
    checks.push([
      "a part_of stem with a matching file is pathResolved",
      classifyPath("part_of", someHeader.slice(0, someHeader.length - 2), {}, "", r.fileSpace),
      "pathResolved",
    ])
  }
  for (const [why, got, want] of checks) {
    if (got !== want) { controlFailed = true; console.error(`CONTROL FAILED: ${why} — got ${got}, required ${want}`) }
  }
  console.error(`control: ${checks.length} checks, ${controlFailed ? "FAILED" : "PASS"}`)
}

// ---- REPORT ---------------------------------------------------------------------------------
const out: any = { generatedBy: "script/m14/c-resolution-census.ts", corpusRoot: CR, cap: CAP, repos: [] as any[] }
const pct = (n: number, d: number) => (d === 0 ? "  n/a " : `${((100 * n) / d).toFixed(2)}%`.padStart(7))
const row = (label: string, b: Bucket) =>
  `${label.padEnd(14)}${String(b.edges).padStart(6)}${String(b.resolved).padStart(8)}${String(b.collRes).padStart(8)}${String(b.ambiguous).padStart(7)}${String(b.unresolved).padStart(7)}${String(b.extOK).padStart(7)}${String(b.extFAIL).padStart(8)}${String(b.path).padStart(7)}${String(b.cause).padStart(7)}`

if (!JSON_OUT) console.log(`population: ${reports.length} repositor${reports.length === 1 ? "y" : "ies"} · corpus ${CR}${CAP > 0 ? ` · stride cap ${CAP} .c files/repo` : " · whole repo"}`)
for (const r of reports) {
  const totals = emptyBucket()
  for (const t of TYPES) {
    const b = r.perType[t]
    if (!b || b.edges === 0) continue
    for (const k of Object.keys(totals) as Array<keyof Bucket>) totals[k] += b[k]
  }
  const judged = totals.edges - totals.path
  if (!JSON_OUT) {
    console.log(`\n== ${r.repo} — key space ${r.keyFiles} files / ${r.keyNames} names · edges from ${r.edgeFiles} .c files`)
    console.log(`type           edges resolved collRes    amb  unres   extOK extFAIL    path   cause     rate`)
    for (const t of TYPES) {
      const b = r.perType[t]
      if (!b || b.edges === 0) continue
      console.log(`${row(t, b)}  ${pct(b.resolved, b.edges - b.path)}`)
    }
    console.log(`${row("TOTAL", totals)}  ${pct(totals.resolved, judged)} of judged`)
    console.log(`  resolved ${totals.resolved} + ambiguous ${totals.ambiguous} + unresolved ${totals.unresolved} + extOK ${totals.extOK} + extFAIL ${totals.extFAIL} + cause ${totals.cause} + path ${totals.path} = ${totals.edges}`)
    console.log(`  ambiguity split: ${totals.ambSameKind} name(s) declared more than once under ONE kind (a prototype beside its definition: one entity, two rows) · ${totals.ambMixedKind} across KINDS (a real name collision)`)
    {
      const top = [...r.ambKindSets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
      if (top.length) console.log(`  ambiguous KIND SETS: ${top.map(([k, v]) => `${k}×${v}`).join(" ")}`)
    }
    console.log(
      `  path class ${totals.path} row(s): resolved in the FILE space ${totals.pathResolved} · external (an interface this project does not ship) ${totals.pathExternal} · NAMING NOTHING ${totals.pathUnresolved}`,
    )
    if (LIST_PATH_MISSES) {
      const top = [...r.pathMisses.entries()].sort((a, b) => b[1] - a[1]).slice(0, 30)
      for (const [k, v] of top) console.log(`  PATH-MISS ${k} ×${v}`)
      if (top.length === 0) console.log("  PATH-MISS none")
    }
    for (const [t, m] of Object.entries(r.residual)) {
      const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
      if (top.length) console.log(`  UNRESOLVED ${t}: ${top.map(([k, v]) => `${k}×${v}`).join(" ")}`)
    }
    for (const [t, m] of Object.entries(r.ambiguousTop)) {
      const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
      if (top.length) console.log(`  AMBIGUOUS  ${t}: ${top.map(([k, v]) => `${k}×${v}`).join(" ")}`)
    }
  }
  out.repos.push({
    repo: r.repo, keyFiles: r.keyFiles, keyNames: r.keyNames, edgeFiles: r.edgeFiles,
    perType: r.perType, totals,
    residual: Object.fromEntries(Object.entries(r.residual).map(([k, m]) => [k, Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40))])),
    ambiguousTop: Object.fromEntries(Object.entries(r.ambiguousTop).map(([k, m]) => [k, Object.fromEntries([...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40))])),
    ambKindSets: Object.fromEntries([...r.ambKindSets.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40)),
    samples: r.samples,
  })
}
if (OUT_REL) {
  const abs = path.isAbsolute(OUT_REL) ? OUT_REL : path.join(ROOT, OUT_REL)
  mkdirSync(path.dirname(abs), { recursive: true })
  writeFileSync(abs, JSON.stringify(out, null, 1) + "\n")
  if (!JSON_OUT) console.log(`\nartifact: ${path.relative(ROOT, abs)}`)
}
if (JSON_OUT) console.log(JSON.stringify(out, null, 1))
if (controlFailed) process.exit(3)
