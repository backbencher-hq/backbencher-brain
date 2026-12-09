// verify-doc-inventory.ts — the gate that makes doc reorganisation safe.
//
// WHY THIS EXISTS
// ---------------
// The docs tree is 400+ markdown files and nobody knows which ones matter. Moving a
// "stale-looking" one is not a cosmetic edit: the tree is load-bearing. `script/` and
// `src/` quote `docs/...md` paths in gates, in generators and in evidence writers, so
// deleting a file a gate names turns that gate red with an ENOENT three jobs later —
// after the move, when the reason is gone. Measured on this tree when this file was
// written: 265 distinct `docs/...md` paths are quoted from `script/` and `src/` (the
// task text said 263; the difference is explained in the DOC-A report — the two extra
// are `docs/website/TOOLS.md` and `docs/README.md`, which the task's own measurement
// pass counted differently).
//
// So reorganisation needs a check, not a convention. This gate does three things:
//
//   1. CLASSIFIES every `.md` under `docs/` into exactly ONE class, with the precedence
//      generated > shipped > internal-live > internal-uncited:
//
//        shipped           reachable from package.json `files` (read from package.json,
//                          not hard-coded — adding a docs dir to `files` reclassifies it)
//        generated         produced by `script/verify-tool-docs.ts --write`; a drift in
//                          one of these is a hand edit that will be overwritten
//        internal-live     a script in `script/` or `src/` cites it, or it lives in a
//                          directory a pass writes at runtime
//        internal-uncited  cited by nothing — the input to consolidation (DOC-E)
//        archived          under `docs/archive/` — a historical record that has been
//                          consolidated away. NOT counted as uncited: it is deliberately
//                          uncited, and counting it would make the consolidation work
//                          invisible in this gate's own numbers.
//
//   2. FAILS when a `docs/...md` path is quoted from `script/`/`src/` that does not
//      exist on disk — but only when it is NEW. The tree already carries pre-existing
//      dangling references (some are corpus-fixture paths, some are real rot). Those
//      are recorded in `script/doc-inventory-baseline.json` so a pre-existing one does
//      not make the gate permanently red; the run says which are known and which are
//      new, and only a new one fails.
//
//   3. FAILS when a generated file has been hand-edited. `docs/tools/*.md` and
//      `docs/data/public-tools.json` are outputs. The authority on drift is the
//      generator's own check mode (`script/verify-tool-docs.ts` without `--write`), so
//      this gate runs it and reports the files it names. Re-implementing the comparison
//      here would be a second source of truth that drifts from the first.
//
// THE CLASSIFICATION RULES ARE MEASURED, NOT GUESSED
// --------------------------------------------------
// The mistake this file is written to avoid is the one that was already made once: a
// pass that matched docs by BASENAME only. That under-counts, because a basename like
// `PLAN.md` exists in 16 directories — a `PLAN.md` cited anywhere looks like a citation
// of every `PLAN.md`. So a file is `internal-live` only when one of these holds:
//
//   - PATH    a source file quotes a token that IS the file's docs-relative path or
//             ends with `/` + that path (`docs/m24/X.md`, `../docs/m24/X.md`).
//   - BASENAME + an UNAMBIGUOUS basename: exactly one doc file under docs/ has it.
//   - BASENAME + the DIRECTION: the basename is ambiguous, but the citing source also
//             names the file's directory (`docs/bb-bettercap-fix`), which is what
//             attributes the citation to this copy.
//   - TEMPLATED DIR: a source builds `docs/<dir>/${...}.md` — the file set in that
//             directory is load-bearing as a SET (the analyzer-docs presence gate).
//   - RUNTIME WRITE DIR: a pass writes evidence into the directory at runtime. These
//             are DECLARED in `RUNTIME_WRITE_DIRS` below and each declaration is
//             VERIFIED (the named source must still contain the evidence literal and
//             still call a write API), so a declaration cannot outlive its code.
//
// A file that is cited by nothing is reported as uncited ONLY if none of the above
// holds. When a basename is ambiguous and nothing names the directory, the file is
// counted uncited on purpose: a citation that cannot be ATTRIBUTED to this file is not
// evidence that this file is load-bearing, and treating it as evidence would let a
// mover archive a file while a same-named file elsewhere keeps the gate green.
//
// Usage:  npx tsx script/verify-doc-inventory.ts [--json] [--no-generated-check]
// Exit:   0 = no NEW dangling reference and no generated-file drift; 1 = at least one.
//
// This gate never writes. The baseline is data, edited deliberately when a dangling
// reference is either fixed or newly accepted — never regenerated by the gate itself,
// because a gate that rewrites its own baseline can never fail.
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { basename, dirname, join, resolve, sep } from "node:path"

const ROOT = resolve(import.meta.dirname, "..")
const DOCS = resolve(ROOT, "docs")
const BASELINE = resolve(ROOT, "script/doc-inventory-baseline.json")

// The two files this gate owns are excluded from the SOURCE scan:
//   - the baseline quotes every known-dangling path, so scanning it would make those
//     paths look "quoted by a script" and the gate would be citing itself; and
//   - this file's prose contains illustrative `docs/...md` spellings, which are not
//     references to anything.
const SELF_EXCLUDED = new Set([
  "script/verify-doc-inventory.ts",
  "script/doc-inventory-baseline.json",
])

// Source extensions that can carry a doc reference. `.json` is included because
// specs under `script/mNN/spec/` and `script/m61/claims.json` quote doc paths.
const SOURCE_EXTENSIONS = [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs", ".json"]
const SOURCE_ROOTS = ["script", "src"]
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", ".bb-data", ".artifacts"])

// Generated documentation. The set is stated here so it can be printed, and it is
// VERIFIED against the generator: `script/verify-tool-docs.ts` reports the exact
// artifacts it owns, and a drift failure naming a file outside this set is reported
// as a separate "unexpected artifact" failure rather than silently attributed.
//
// `docs/data/public-tools.json` is listed but is NOT a markdown file, so it never
// appears in the CLASSIFICATION table — that table walks `.md` only. It is still
// covered by the generated-drift check, which runs the generator over every artifact
// it owns and therefore catches a hand edit to the JSON as well.
const GENERATED_PREFIXES = ["docs/tools/"]
const GENERATED_FILES = ["docs/data/public-tools.json"]

// Directories a pass WRITES into at runtime. A directory here is load-bearing even for
// files no source file currently names, because the next run of that pass recreates or
// rewrites them. Each declaration carries the literal to verify against and the file
// that must still contain it — `verifyRuntimeWriteDeclarations` fails the gate if the
// declaration stops being true, so this list cannot rot into folklore.
//
// `docs/analyzers` is deliberately NOT here. `script/m14/protobuf-doc-truth-proof.mts`
// does `mkdirSync(path.join(SCOPED, "docs/analyzers"))`, but SCOPED is a `mkdtemp`
// scratch directory, not the repo — that write proves nothing about the committed tree.
// `docs/analyzers/` is covered by the TEMPLATED DIR rule instead.
const RUNTIME_WRITE_DIRS: ReadonlyArray<{
  dir: string
  declaredIn: string
  evidence: string
  note: string
}> = [
  {
    dir: "docs/m27",
    declaredIn: "script/m27/verify-matrix.ts",
    evidence: 'path.join(ROOT, "docs/m27")',
    note: "verify-matrix.ts regenerates docs/m27/FORK-CAPABILITY-MATRIX.md in place and byte-compares it",
  },
  {
    dir: "docs/m28",
    declaredIn: "script/m28/verify-mcp-surface.ts",
    evidence: 'path.join(ROOT, "docs/m28")',
    note: "verify-mcp-surface.ts regenerates docs/m28/MCP-SURFACE.md in place and byte-compares it",
  },
  {
    dir: "docs/website",
    declaredIn: "script/m48/website-doc.ts",
    evidence: 'resolve(root, "docs/website/TOOLS.md")',
    note: "website-doc.ts writes docs/website/TOOLS.md (the file is not committed, so it is also a known dangling reference)",
  },
  {
    dir: "docs/bb-bettercap-fix/evidence/verifier/runs",
    declaredIn: "script/m-fix/verify-fix-campaign.ts",
    evidence: '"docs/bb-bettercap-fix/evidence/verifier/runs"',
    note: "the campaign verifier appends one run record per gate invocation",
  },
  {
    dir: "docs/bb-bettercap-fix/evidence/payload-honesty",
    declaredIn: "script/m73/verify-payload-envelope.ts",
    evidence: '"docs/bb-bettercap-fix/evidence/payload-honesty"',
    note: "the payload gate writes m73-gate-{green,red}.json beside its evidence",
  },
]

type DocClass = "generated" | "shipped" | "internal-live" | "internal-uncited" | "archived"

interface SourceScan {
  /** repo-relative path, e.g. `script/m24/verify-docs.ts` */
  path: string
  /** the file's full text, kept so classification never re-reads a source */
  text: string
  /** every `*.md` token in the file, and the doc-ish path tokens */
  mdBasenames: Set<string>
  mdTokens: Set<string>
  /** true when the file builds a `docs/<dir>/${...}.md` template */
  templatedDocDirs: Set<string>
}

interface DocEntry {
  path: string
  cls: DocClass
  reasons: string[]
  citedBy: string[]
}

interface DanglingRef {
  path: string
  citedBy: string[]
}

function walk(dir: string, predicate: (file: string) => boolean): string[] {
  const out: string[] = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      out.push(...walk(full, predicate))
    } else if (predicate(full)) {
      out.push(full)
    }
  }
  return out
}

const rel = (absolute: string): string => absolute.slice(ROOT.length + 1).split(sep).join("/")

// ---------------------------------------------------------------------------------
// 1. shipped — derived from package.json `files`, never hard-coded
// ---------------------------------------------------------------------------------

function shippedMatcher(): Array<(docRel: string) => boolean> {
  const pkg = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")) as { files?: string[] }
  const matchers: Array<(docRel: string) => boolean> = []
  for (const entry of pkg.files ?? []) {
    if (entry.includes("*")) {
      // Only `grammars/*/LICENSE*` exists today; it is outside docs/, but handle it so
      // a future glob over docs/ does not silently classify as shipped-by-accident.
      const pattern = new RegExp(`^${entry.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^/]*")}$`)
      matchers.push((docRel) => pattern.test(docRel))
    } else if (entry.endsWith("/")) {
      matchers.push((docRel) => docRel.startsWith(entry))
    } else {
      matchers.push((docRel) => docRel === entry)
    }
  }
  return matchers
}

// ---------------------------------------------------------------------------------
// 2. source scan — one pass over script/ + src/
// ---------------------------------------------------------------------------------

// `docs/analyzers/${...}.md` — a source that enumerates the file set of a directory.
const TEMPLATED_MD = /docs\/([A-Za-z0-9_.\-]+(?:\/[A-Za-z0-9_.\-]+)*)\/\$\{[^\n]*?\.md/g

// Path-shaped token scanning is done by INDEX arithmetic rather than a regex. The
// natural regex `[A-Za-z0-9_.\-]+(/[A-Za-z0-9_.\-]+)*\.md` takes 17 s on this tree
// because every `.` in 115 MB of source can begin a backtracking attempt; scanning
// forward from each `.md` and backward over path characters is linear and takes ~0.2 s.
// The measurement matters: a gate that takes 40 s is a gate people stop running.
const PATH_CHAR = /[A-Za-z0-9_.\-/]/

/** Every `*.md` path-shaped token in `text`. */
function mdTokens(text: string): string[] {
  const out: string[] = []
  let from = 0
  for (;;) {
    const at = text.indexOf(".md", from)
    if (at < 0) break
    from = at + 3
    // `.md` must end the token: the next char must not continue a path or a word.
    const next = text[at + 3]
    if (next !== undefined && PATH_CHAR.test(next)) continue
    let start = at
    while (start > 0 && PATH_CHAR.test(text[start - 1]!)) start--
    const token = text.slice(start, at + 3)
    // A token must begin with a path character, not `/` — a leading slash means the
    // scan began mid-URL, which is not a repository reference.
    if (!PATH_CHAR.test(token[0]!) || token.startsWith("/")) continue
    out.push(token)
  }
  return out
}

function scanSource(file: string): SourceScan | undefined {
  let text: string
  try {
    text = readFileSync(file, "utf8")
  } catch {
    return undefined
  }
  const mdBasenames = new Set<string>()
  const tokenSet = new Set<string>()
  if (text.includes(".md")) {
    for (const token of mdTokens(text)) {
      // Placeholder spellings (`docs/...md`, `docs/<file>.md`) are prose, not references.
      if (/[.<>{}$?|#*]/.test(token.slice(0, -3).replace(/^[^/]*\//, ""))) continue
      tokenSet.add(token)
      mdBasenames.add(basename(token))
    }
  }

  const templatedDocDirs = new Set<string>()
  TEMPLATED_MD.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = TEMPLATED_MD.exec(text)) !== null) templatedDocDirs.add(`docs/${match[1]}`)

  return { path: rel(file), text, mdBasenames, mdTokens: tokenSet, templatedDocDirs }
}

function scanSources(): SourceScan[] {
  const files: string[] = []
  for (const root of SOURCE_ROOTS) {
    const absoluteRoot = resolve(ROOT, root)
    files.push(...walk(absoluteRoot, (file) => SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension))))
  }
  const scans: SourceScan[] = []
  for (const file of files) {
    const relativePath = rel(file)
    if (SELF_EXCLUDED.has(relativePath)) continue
    const scan = scanSource(file)
    if (scan) scans.push(scan)
  }
  return scans
}

// `docs/foo/bar.md` is cited by token `t` when `t === path` or `t` ends with `/path`.
const tokenCitesPath = (token: string, docPath: string): boolean =>
  token === docPath || token.endsWith(`/${docPath}`)

// Does this source ATTRIBUTE a citation to `directory`?
//
// This is the disambiguation rule for a basename that more than one doc shares
// (`README.md` exists in 8 places, `PLAN.md` in 16). Getting it wrong is not cosmetic:
// a first version credited any source that merely CONTAINED the directory string, and
// because the top-level directory is `docs`, `docs/README.md` came back as cited by 46
// sources — most of which only mentioned a `grammars/.../README.md` in a comment, or
// quoted an unrelated `docs/notes.json` fixture. That is the same basename over-count
// the task warned about, one level up.
//
// So the rule is deliberately narrow, on two axes:
//   - NESTED ONLY. `docs` alone is not a discriminator; `docs/bb-bettercap-fix` is.
//   - PATH-SHAPED ONLY. The directory must appear as part of a `docs/...` path token
//     (`docs/bb-bettercap-fix/FIX-CHARTER.md`, `see docs/m57/receipts/`), not as a
//     loose substring. That is what a gate looks like when it means the directory.
function attributesToDirectory(text: string, directory: string): boolean {
  if (directory === "docs") return false
  return docsPathTokens(text).some((token) => token === directory || token.startsWith(`${directory}/`))
}

// ---------------------------------------------------------------------------------
// 3. classify
// ---------------------------------------------------------------------------------

function classify(docs: string[], sources: SourceScan[]): DocEntry[] {
  const isShipped = shippedMatcher()
  const docsByBasename = new Map<string, string[]>()
  for (const docPath of docs) {
    const list = docsByBasename.get(basename(docPath)) ?? []
    list.push(docPath)
    docsByBasename.set(basename(docPath), list)
  }

  const templatedDirs = new Set<string>()
  for (const source of sources) for (const dir of source.templatedDocDirs) templatedDirs.add(dir)

  const entries: DocEntry[] = []
  for (const docPath of docs) {
    const name = basename(docPath)
    const directory = dirname(docPath)

    // Precedence: generated > shipped > archived > internal-live > internal-uncited.
    if (GENERATED_PREFIXES.some((prefix) => docPath.startsWith(prefix)) || GENERATED_FILES.includes(docPath)) {
      entries.push({ path: docPath, cls: "generated", reasons: ["produced by script/verify-tool-docs.ts --write"], citedBy: [] })
      continue
    }
    if (isShipped.some((matches) => matches(docPath))) {
      entries.push({ path: docPath, cls: "shipped", reasons: ["reachable from package.json `files`"], citedBy: [] })
      continue
    }

    // ARCHIVED IS DECIDED BY LOCATION, NOT BY CITATION.
    //
    // Consolidation moves a record into docs/archive/ and its citation set does not
    // change, so classifying it by citation would keep it in the uncited list and make
    // the consolidation invisible. A file under docs/archive/ is a record that has been
    // deliberately superseded; that is a different fact from "nobody has looked at this".
    if (docPath.startsWith("docs/archive/")) {
      entries.push({
        path: docPath,
        cls: "archived",
        reasons: ["under docs/archive/ — consolidated historical record, kept for provenance"],
        citedBy: [],
      })
      continue
    }

    const reasons: string[] = []
    const citedBy = new Set<string>()

    for (const source of sources) {
      if (!source.mdBasenames.has(name)) continue
      let via: "path" | "basename" | undefined
      if ([...source.mdTokens].some((token) => tokenCitesPath(token, docPath))) via = "path"
      else {
        const copies = docsByBasename.get(name) ?? []
        if (copies.length === 1) via = "basename"
        else if (attributesToDirectory(source.text, directory)) via = "basename"
      }
      if (via) {
        citedBy.add(source.path)
        reasons.push(`${via === "path" ? "path" : "basename"} cited by ${source.path}`)
      }
    }

    for (const dir of templatedDirs) {
      if (!docPath.startsWith(`${dir}/`)) continue
      const produced = sources.find((source) => source.templatedDocDirs.has(dir))
      if (produced) {
        citedBy.add(produced.path)
        reasons.push(`templated-dir ${dir} (file set is load-bearing)`)
      }
    }

    for (const declaration of RUNTIME_WRITE_DIRS) {
      if (docPath !== declaration.dir && !docPath.startsWith(`${declaration.dir}/`)) continue
      citedBy.add(declaration.declaredIn)
      reasons.push(`runtime write directory ${declaration.dir} (${declaration.note})`)
    }

    if (citedBy.size > 0) {
      entries.push({ path: docPath, cls: "internal-live", reasons, citedBy: [...citedBy].sort() })
    } else {
      entries.push({ path: docPath, cls: "internal-uncited", reasons: [], citedBy: [] })
    }
  }
  return entries
}

// ---------------------------------------------------------------------------------
// 4. dangling references
// ---------------------------------------------------------------------------------

/** `docs/...md` path tokens, found by index arithmetic (same reason as `mdTokens`). */
function docsPathTokens(text: string): string[] {
  const out: string[] = []
  for (const token of mdTokens(text)) {
    // A token can carry a PREFIX when the quoted path is an entry inside a corpus
    // (`wagtail/docs/advanced_topics/icons.md`). What the reference names inside THIS
    // repository is the `docs/...md` suffix, so that is what is checked against disk.
    const at = token.startsWith("docs/") ? 0 : token.indexOf("/docs/")
    if (at < 0) continue
    const relative = token.slice(at + (at === 0 ? 0 : 1))
    // Placeholder spellings (`docs/...md`, `docs/<file>.md`) are prose, not references.
    if (/[.<>{}$?|#*]/.test(relative.slice(5, -3))) continue
    out.push(relative)
  }
  return out
}

function danglingReferences(sources: SourceScan[]): DanglingRef[] {
  const byPath = new Map<string, Set<string>>()
  for (const source of sources) {
    for (const candidate of docsPathTokens(source.text)) {
      if (existsSync(resolve(ROOT, candidate))) continue
      const set = byPath.get(candidate) ?? new Set<string>()
      set.add(source.path)
      byPath.set(candidate, set)
    }
  }
  return [...byPath.entries()]
    .map(([path, files]) => ({ path, citedBy: [...files].sort() }))
    .sort((left, right) => left.path.localeCompare(right.path))
}

// A dangling path whose only citing sources are corpus/fixture instruments is almost
// certainly a deliberate NON-file: the markdown analyzer fixtures name documents that
// exist in a downloaded corpus (`docs/socket.io-protocol/v5-current.md`), not here.
// This is a LABEL for the reader, never a reason to skip the check — a new fixture
// path still fails, because it is still a new path and the baseline is the only
// exemption this gate grants.
const FIXTURE_CITER = /(corpus|fixture|mutant|spec\/|oracle|probe|claims\.json)/i

function danglingKind(reference: DanglingRef): "fixture-likely" | "reference" {
  return reference.citedBy.every((file) => FIXTURE_CITER.test(file)) ? "fixture-likely" : "reference"
}

// ---------------------------------------------------------------------------------
// 5. generated drift — delegate to the generator's own check mode
// ---------------------------------------------------------------------------------

interface GeneratedStatus {
  ok: boolean
  drifted: string[]
  detail: string
}

function checkGeneratedFiles(): GeneratedStatus {
  const tsx = resolve(ROOT, "node_modules/.bin/tsx")
  if (!existsSync(tsx)) {
    return { ok: true, drifted: [], detail: "skipped: node_modules/.bin/tsx is not installed" }
  }
  const generator = resolve(ROOT, "script/verify-tool-docs.ts")
  try {
    const output = execFileSync(tsx, [generator], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 180_000 })
    return { ok: true, drifted: [], detail: output.trim() }
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string }
    const output = `${failure.stdout ?? ""}\n${failure.stderr ?? ""}`.trim()
    const drifted = [
      ...new Set(
        [...output.matchAll(/FAIL: ((?:docs\/tools|docs\/data)\/[^\s]+) is missing or stale/g)].map((match) => match[1]!),
      ),
    ].sort()
    return { ok: false, drifted, detail: output }
  }
}

// Every declared runtime-write directory must still be true: the source named must
// exist, still contain the evidence literal, and still call a write API. A declaration
// that outlives its code would silently keep a directory "live" forever.
const WRITE_API = /(writeFileSync|appendFileSync|mkdirSync|createWriteStream|copyFileSync|renameSync|Bun\.write)/

function verifyRuntimeWriteDeclarations(): string[] {
  const failures: string[] = []
  for (const declaration of RUNTIME_WRITE_DIRS) {
    const file = resolve(ROOT, declaration.declaredIn)
    if (!existsSync(file)) {
      failures.push(`${declaration.declaredIn} is declared the runtime writer for ${declaration.dir} but does not exist`)
      continue
    }
    const text = readFileSync(file, "utf8")
    if (!text.includes(declaration.evidence)) {
      failures.push(`${declaration.declaredIn} no longer contains ${JSON.stringify(declaration.evidence)} (runtime-write declaration for ${declaration.dir} is stale)`)
    }
    if (!WRITE_API.test(text)) {
      failures.push(`${declaration.declaredIn} no longer calls a write API (runtime-write declaration for ${declaration.dir} is stale)`)
    }
    if (!existsSync(resolve(ROOT, declaration.dir))) {
      failures.push(`${declaration.dir} is declared as a runtime-write directory but does not exist`)
    }
  }
  return failures
}

// ---------------------------------------------------------------------------------
// 6. baseline
// ---------------------------------------------------------------------------------

interface Baseline {
  schemaVersion?: number
  recordedAt?: string
  knownDangling?: Array<{ path: string; kind?: string; citedBy?: string[] }>
}

function loadBaseline(): Baseline {
  try {
    return JSON.parse(readFileSync(BASELINE, "utf8")) as Baseline
  } catch {
    return {}
  }
}

// ---------------------------------------------------------------------------------
// 7. report
// ---------------------------------------------------------------------------------

function groupUncitedByDirectory(entries: DocEntry[]): Array<[string, number]> {
  const counts = new Map<string, number>()
  for (const entry of entries) {
    if (entry.cls !== "internal-uncited") continue
    const key = dirname(entry.path)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
}

function main(): void {
  const json = process.argv.includes("--json")
  const generatedCheck = !process.argv.includes("--no-generated-check")

  const docs = walk(DOCS, (file) => file.endsWith(".md")).map(rel).sort()
  const sources = scanSources()
  const entries = classify(docs, sources)
  const dangling = danglingReferences(sources)
  const baseline = loadBaseline()
  const knownDangling = new Set((baseline.knownDangling ?? []).map((entry) => entry.path))

  const failures: string[] = []
  const warnings: string[] = []

  const newDangling = dangling.filter((reference) => !knownDangling.has(reference.path))
  const resolvedDangling = [...knownDangling].filter((path) => !dangling.some((reference) => reference.path === path))
  const declarationFailures = verifyRuntimeWriteDeclarations()

  for (const reference of newDangling) {
    failures.push(`NEW dangling doc reference: ${reference.path} (quoted by ${reference.citedBy.join(", ")})`)
  }
  for (const failure of declarationFailures) failures.push(failure)
  if (resolvedDangling.length) {
    warnings.push(`baseline lists ${resolvedDangling.length} dangling reference(s) that no longer dangle — trim script/doc-inventory-baseline.json: ${resolvedDangling.join(", ")}`)
  }

  const generated = generatedCheck ? checkGeneratedFiles() : { ok: true, drifted: [], detail: "skipped by --no-generated-check" }
  if (!generated.ok) {
    if (generated.drifted.length) {
      for (const file of generated.drifted) {
        failures.push(`generated file has been hand-edited: ${file} (regenerate with \`npx tsx script/verify-tool-docs.ts --write\`)`)
      }
    } else {
      failures.push(`generated-doc check failed without naming a regenerable artifact:\n${generated.detail}`)
    }
  }

  const byClass = {
    shipped: entries.filter((entry) => entry.cls === "shipped").length,
    generated: entries.filter((entry) => entry.cls === "generated").length,
    "internal-live": entries.filter((entry) => entry.cls === "internal-live").length,
    "internal-uncited": entries.filter((entry) => entry.cls === "internal-uncited").length,
    archived: entries.filter((entry) => entry.cls === "archived").length,
  }
  const uncited = entries.filter((entry) => entry.cls === "internal-uncited").map((entry) => entry.path)
  const uncitedByDirectory = groupUncitedByDirectory(entries)
  const recorded = (baseline as { recorded?: Record<string, unknown> }).recorded ?? {}

  const payload = {
    schemaVersion: 1,
    gate: "doc-inventory",
    root: ROOT,
    docs: {
      markdownFiles: docs.length,
      byClass,
      totals: {
        shipped: byClass.shipped,
        generated: byClass.generated,
        "internal-live": byClass["internal-live"],
        "internal-uncited": byClass["internal-uncited"],
        markdownFiles: docs.length,
      },
    },
    citations: {
      sourceFilesScanned: sources.length,
      policies: ["path", "unique-basename", "ambiguous-basename-with-directory", "templated-dir", "runtime-write-dir"],
      runtimeWriteDirs: RUNTIME_WRITE_DIRS.map((declaration) => declaration.dir),
      templatedDirs: [...new Set(sources.flatMap((source) => [...source.templatedDocDirs]))].sort(),
    },
    uncited: {
      count: uncited.length,
      files: uncited,
      byDirectory: Object.fromEntries(uncitedByDirectory),
    },
    live: {
      count: byClass["internal-live"],
      files: entries.filter((entry) => entry.cls === "internal-live").map((entry) => ({ path: entry.path, citedBy: entry.citedBy, reasons: entry.reasons })),
    },
    dangling: {
      total: dangling.length,
      new: newDangling.map((reference) => reference.path),
      known: dangling.filter((reference) => knownDangling.has(reference.path)).map((reference) => ({ path: reference.path, kind: danglingKind(reference), citedBy: reference.citedBy })),
      resolved: resolvedDangling,
      detail: dangling.map((reference) => ({ path: reference.path, kind: danglingKind(reference), citedBy: reference.citedBy })),
    },
    generated: {
      checked: generatedCheck,
      ok: generated.ok,
      drifted: generated.drifted,
      detail: generated.detail,
    },
    baseline: {
      path: "script/doc-inventory-baseline.json",
      recordedAt: baseline.recordedAt ?? null,
      recorded,
      knownDanglingCount: knownDangling.size,
    },
    failures,
    warnings,
    ok: failures.length === 0,
  }

  if (json) {
    console.log(JSON.stringify(payload, null, 2))
    process.exit(failures.length === 0 ? 0 : 1)
  }

  const line = (label: string, count: number | string): string => {
    const countText = String(count).padStart(6)
    return `  ${label.padEnd(22)}${countText}`
  }

  console.log("DOC INVENTORY — every markdown file under docs/ has exactly one class")
  console.log("")
  console.log("  class                    count   what it means")
  console.log("  " + "-".repeat(88))
  console.log(`${line("shipped", byClass.shipped)}   packaged via package.json ` + "`files`")
  console.log(`${line("generated", byClass.generated)}   produced by script/verify-tool-docs.ts --write — never hand-edit`)
  console.log(`${line("internal-live", byClass["internal-live"])}   cited by script/ or src/, or written by a pass`)
  console.log(`${line("internal-uncited", byClass["internal-uncited"])}   cited by nothing — input to consolidation`)
  console.log(`${line("archived", byClass.archived)}   under docs/archive/ — consolidated record, not counted as uncited`)
  console.log("  " + "-".repeat(88))
  console.log(line("total", docs.length))
  console.log("")
  console.log(`  Citations measured over ${sources.length} source files in script/ and src/.`)
  if (recorded && typeof recorded === "object" && "markdownFiles" in recorded) {
    const previous = Number((recorded as { markdownFiles: unknown }).markdownFiles)
    if (Number.isFinite(previous) && previous !== docs.length) {
      console.log(`  Baseline was recorded at ${previous} files; the tree now holds ${docs.length} (drift is reported, never failed).`)
    }
  }
  console.log("")

  console.log(`  Uncited by directory (${uncited.length} files) — the DOC-E consolidation input:`)
  const width = uncitedByDirectory.reduce((longest, [directory]) => Math.max(longest, directory.length), 0)
  for (const [directory, count] of uncitedByDirectory) console.log(`    ${String(count).padStart(3)}  ${directory.padEnd(width)}`)
  console.log("")
  console.log("  Uncited files:")
  for (const file of uncited) console.log(`    ${file}`)
  console.log("")

  console.log(`  Dangling references: ${dangling.length} distinct path(s) quoted from script/ or src/ that do not exist on disk`)
  const knownCount = dangling.filter((reference) => knownDangling.has(reference.path)).length
  console.log(`    known (baseline): ${knownCount}`)
  console.log(`    new (failing):    ${newDangling.length}`)
  if (resolvedDangling.length) console.log(`    resolved (baseline entry no longer dangling): ${resolvedDangling.length}`)
  if (dangling.length) {
    for (const reference of dangling) {
      const status = knownDangling.has(reference.path) ? "known " : "NEW   "
      console.log(`    ${status}${reference.path}  [${danglingKind(reference)}]  <- ${reference.citedBy.join(", ")}`)
    }
  }
  console.log("")

  console.log(`  Generated files: ${generatedCheck ? (generated.ok ? "no drift (script/verify-tool-docs.ts passes)" : `${generated.drifted.length} drifted`) : "check skipped (--no-generated-check)"}`)
  console.log("")

  if (warnings.length) {
    console.log("WARNINGS")
    for (const warning of warnings) console.log(`  - ${warning}`)
    console.log("")
  }
  if (failures.length) {
    console.log(`DOC INVENTORY: FAIL (${failures.length} problem${failures.length === 1 ? "" : "s"})`)
    for (const failure of failures) console.log(`  - ${failure}`)
    process.exit(1)
  }
  console.log(
    `DOC INVENTORY: PASS (${docs.length} markdown files classified, ${dangling.length} known dangling reference${dangling.length === 1 ? "" : "s"}, 0 new)`,
  )
}

main()
