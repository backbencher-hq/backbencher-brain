/**
 * GENERALISATION PROBE — does `binding-resolution.ts` decide imports OUTSIDE JavaScript?
 *
 * The pass has no language gate: it reads `imports` relationship edges, clause members from
 * `metadata.importedBindings`, and file/symbol evidence from the built index. So whether it
 * "works on TypeScript" or "works on Python" is NOT a question about the pass — it is a question
 * about whether those analyzers publish the same evidence shape.
 *
 * This instrument answers it by MEASUREMENT rather than by reading code:
 *
 *   1. index the corpus through the real indexer
 *   2. build the BindingIndex (language-agnostic)
 *   3. report, PER LANGUAGE, what the index actually holds
 *   4. report what the pass actually decided, per language
 *   5. TEST the same decision rule end-to-end: for rows the pass attached, re-derive the
 *      expectation from SOURCE and check it agrees
 *
 * THE PER-LANGUAGE EVIDENCE CENSUS IS THE POINT. A language can show "0 rows decided" for three
 * completely different reasons, and they need different fixes:
 *
 *   NO IMPORTS EDGES      the analyzer publishes module dependencies some other way
 *   EDGES BUT NO CLAUSES  `imports` exists, `importedBindings` is empty -> the pass is blind by
 *                         construction (this is the JavaScript `brain_import.imported_as` disease)
 *   CLAUSES BUT NO FILES  the module specifier does not name an indexed file (Python's dotted
 *                         module paths are the expected case: `import os.path` is not a path)
 *   DECIDED               the pass attached or corrected a row
 *
 *   npx tsx script/m14/lang-generalisation-probe.ts --corpus=<dir> [--label=<name>]
 */
import { readFileSync, readdirSync, statSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import * as os from "node:os"
import { execFileSync } from "node:child_process"

const arg = (n: string, d?: string) =>
  process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? d
const CR = arg("corpus")!
const LABEL = arg("label", path.basename(CR))

const git = (cwd: string, ...a: string[]): string => {
  try { return execFileSync("git", ["-C", cwd, ...a], { encoding: "utf8" }).trim() } catch { return "(unknown)" }
}
const repoRoot = process.cwd()
const commit = git(repoRoot, "rev-parse", "HEAD")

const workdir = mkdtempSync(path.join(os.tmpdir(), "bb-lang-probe-"))
const projDir = path.join(workdir, "proj")
const copyTree = (src: string, dst: string) => {
  mkdirSync(dst, { recursive: true })
  for (const ent of readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name)
    const d = path.join(dst, ent.name)
    if (ent.isDirectory()) copyTree(s, d)
    else if (ent.isFile()) writeFileSync(d, readFileSync(s))
  }
}
copyTree(CR, projDir)
const dataDir = path.join(workdir, "data")
mkdirSync(dataDir, { recursive: true })
process.env.BB_DATA_DIR = dataDir
process.env.BB_EMBEDDING_DISABLED = "1"

const isExternal = (spec: string) =>
  !(spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === "..")

const main = async () => {
  const { getProjectId } = await import(path.join(repoRoot, "src/cli/index.ts"))
  const { indexProjectParallel } = await import(path.join(repoRoot, "src/ast/parallel-indexer.ts"))
  const { BrainDatabase } = await import(path.join(repoRoot, "src/brain/database.ts"))
  const { buildBindingIndex } = await import(path.join(repoRoot, "src/ast/build-binding-index.ts"))
  const { resolveImportBoundTargets } = await import(path.join(repoRoot, "src/ast/binding-resolution.ts"))

  const pid = (getProjectId as any)(projDir)
  await indexProjectParallel(pid, projDir, { onProgress: () => {} } as any)

  const raw: any = await BrainDatabase.getRawInstance(pid)
  const { index, stats } = buildBindingIndex(raw, pid)

  // ── THE EVIDENCE CENSUS, PER LANGUAGE ───────────────────────────────────────────────────────
  // Language comes from the FILE table so a row with no source symbol is still attributed.
  const langOfFile = new Map<string, string>()
  for (const f of raw.prepare(`SELECT id, language FROM brain_file WHERE project_id = ?`).all(pid) as any[]) {
    langOfFile.set(String(f.id), String(f.language ?? "unknown"))
  }
  const langOfPath = new Map<string, string>()
  for (const f of raw.prepare(`SELECT relative_path, language FROM brain_file WHERE project_id = ?`).all(pid) as any[]) {
    langOfPath.set(String(f.relative_path), String(f.language ?? "unknown"))
  }

  type Census = {
    files: number
    importEdges: number
    edgesWithClauses: number
    edgesExternalSpec: number
    importBindings: number
    filesWithBindings: number
  }
  const census = new Map<string, Census>()
  const bump = (lang: string): Census => {
    let c = census.get(lang)
    if (!c) {
      c = { files: 0, importEdges: 0, edgesWithClauses: 0, edgesExternalSpec: 0, importBindings: 0, filesWithBindings: 0 }
      census.set(lang, c)
    }
    return c
  }
  for (const [, lang] of langOfPath) bump(lang).files++
  for (const r of raw.prepare(`SELECT source_external AS src, target_external AS tgt, metadata FROM brain_relationship
      WHERE project_id = ? AND relationship_type = 'imports'`).all(pid) as any[]) {
    const lang = langOfPath.get(String(r.src ?? "")) ?? "unknown"
    const c = bump(lang)
    c.importEdges++
    let md: any = {}
    try { md = JSON.parse(String(r.metadata ?? "{}")) } catch { md = {} }
    if (Array.isArray(md.importedBindings) && md.importedBindings.length > 0) c.edgesWithClauses++
    const spec = String(md.module ?? String(r.tgt ?? "").split(":")[0] ?? "")
    if (spec && isExternal(spec)) c.edgesExternalSpec++
  }
  for (const [fid, list] of index.importsByFile) {
    const lang = langOfFile.get(fid) ?? "unknown"
    const c = bump(lang)
    c.importBindings += list.length
    c.filesWithBindings++
  }

  // ── WHAT THE PASS DECIDED, PER LANGUAGE ────────────────────────────────────────────────────
  const outcome = resolveImportBoundTargets(raw, pid, { index })
  const decided: Record<string, number> = {}
  for (const r of raw.prepare(`SELECT r.id AS id, r.relationship_type AS t, r.target_external AS tgt,
        sf.language AS lang, r.target_symbol_id AS tid
      FROM brain_relationship r
      LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      LEFT JOIN brain_file sf ON sf.id = ss.file_id
      WHERE r.project_id = ?`).all(pid) as any[]) {
    const planned = outcome.actions?.find?.((a: any) => String(a.id) === String(r.id))
    if (!planned) continue
    const lang = String(r.lang ?? "unknown")
    decided[lang] = (decided[lang] ?? 0) + 1
  }

  // ── THE SAME DECISION RULE, RE-DERIVED FROM SOURCE ─────────────────────────────────────────
  // For every row the pass bound to a target, the target must be a symbol that the row's own
  // file IMPORTS. This is the check that separates "the pass attached" from "the pass attached
  // the RIGHT thing", and it is language-agnostic in the same way the pass is: it asks only
  // whether the bound symbol's name appears in an import clause of the importing file.
  let verified = 0, unverified = 0, noSource = 0
  const verifiedByLang: Record<string, number> = {}
  const unverifiedByLang: Record<string, number> = {}
  const rows = raw.prepare(`SELECT r.id AS id, r.target_external AS tgt, sf.relative_path AS sfile,
      sf.language AS lang, ts.name AS tname
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file sf ON sf.id = ss.file_id
    JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    WHERE r.project_id = ? AND r.relationship_type IN ('calls','uses','references','instantiates')`).all(pid) as any[]
  const srcCache = new Map<string, string>()
  for (const r of rows) {
    const rel = String(r.sfile)
    let src = srcCache.get(rel)
    if (src === undefined) {
      try { src = readFileSync(path.join(projDir, rel), "utf8") } catch { src = "" }
      srcCache.set(rel, src)
    }
    if (!src) { noSource++; continue }
    const lang = String(r.lang ?? "unknown")
    const name = String(r.tname ?? "")
    if (!name) { noSource++; continue }
    // Does the file name this symbol in ANY import-shaped line? Language-agnostic on purpose:
    // `import { x } from`, `from m import x`, `const x = require(...)`, `use m::x`.
    const named = new RegExp(`(?:import|require|from|use)\\b[^\\n]*\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(src)
    if (named) {
      verified++
      verifiedByLang[lang] = (verifiedByLang[lang] ?? 0) + 1
    } else {
      unverified++
      unverifiedByLang[lang] = (unverifiedByLang[lang] ?? 0) + 1
    }
  }

  const pad = (s: string, n: number) => (s.length >= n ? s : s + " ".repeat(n - s.length))
  console.log("")
  console.log("═══════════ LANGUAGE GENERALISATION PROBE ═══════════")
  console.log(`corpus        : ${CR}`)
  console.log(`label         : ${LABEL}`)
  console.log(`store commit  : ${commit}`)
  console.log(`stats.importBindings : ${stats.importBindings}${stats.importBindings === 0 ? "   <-- NO-OP" : "   (non-zero)"}`)
  console.log(`no-op gate    : ${outcome.byReason["no-op-empty-import-index"] ?? 0} rows`)
  console.log(`pass result   : scanned ${outcome.scanned} · attached ${outcome.attached} · corrected ${outcome.corrected} · detached ${outcome.detached} · agreed ${outcome.agreed}`)
  console.log("")
  console.log("── EVIDENCE CENSUS, PER LANGUAGE (" + `1 row per language) ──`)
  console.log(`${pad("language", 14)}${pad("files", 8)}${pad("impEdges", 10)}${pad("w/clauses", 11)}${pad("externalSpec", 14)}${pad("bindings", 10)}${pad("filesW/bind", 12)}${pad("decided", 9)}`)
  for (const lang of [...census.keys()].sort()) {
    const c = census.get(lang)!
    console.log(`${pad(lang, 14)}${pad(String(c.files), 8)}${pad(String(c.importEdges), 10)}${pad(String(c.edgesWithClauses), 11)}${pad(String(c.edgesExternalSpec), 14)}${pad(String(c.importBindings), 10)}${pad(String(c.filesWithBindings), 12)}${pad(String(decided[lang] ?? 0), 9)}`)
  }
  console.log("")
  console.log("── BOUND TARGETS RE-DERIVED FROM SOURCE ──")
  console.log(`${pad("language", 14)}${pad("verified", 10)}${pad("unverified", 12)}`)
  for (const lang of [...new Set([...Object.keys(verifiedByLang), ...Object.keys(unverifiedByLang)])].sort()) {
    console.log(`${pad(lang, 14)}${pad(String(verifiedByLang[lang] ?? 0), 10)}${pad(String(unverifiedByLang[lang] ?? 0), 12)}`)
  }
  console.log(`${pad("TOTAL", 14)}${pad(String(verified), 10)}${pad(String(unverified), 12)}   (no source/unreadable: ${noSource})`)
  console.log("")
  console.log(`store kept at: ${dataDir}`)
}

main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1) })
