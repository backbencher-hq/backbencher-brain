/**
 * MARKDOWN TERMINAL-REFERENT PROBE — the measurement half of the markdown lane's
 * resolution campaign, and the instrument that decides the lane's whole thesis.
 *
 * WHAT IT MEASURES. Of every referential edge a markdown analyzer can publish, how many
 * have a referent that is a TERMINAL FACT rather than a name that needs choosing:
 *
 *   arm P — FILE IDENTITY.       A link destination whose repo-relative spelling names a
 *                                file THIS PROJECT PUBLISHED (a `module` symbol whose
 *                                name IS its file's relative path). The analyzer already
 *                                emits that spelling; the store simply never binds it.
 *   arm H — SAME-DOCUMENT HEADING. A `#fragment` link the analyzer resolved to a heading
 *                                ITS OWN file declares, and whose target name is that
 *                                heading's published spelling in the edge's own file.
 *   arm S — SUBPROCESS BRIDGE.   A literal the edge's own `bridgeEvidence.invokedLiteral`
 *                                states was invoked, whose spelling names a published file.
 *
 * Everything else is NOT a terminal fact and must stay unresolved-with-a-reason: a broken
 * link, an external URI, or a name that five files declare.
 *
 * WHY THIS FILE EXISTS RATHER THAN A ONE-OFF SQL QUERY. The store is the SUBJECT, not the
 * judge: the whole question is whether the population the ANALYZER emits is bindable by a
 * structural predicate. So the probe reads the analyzer's own published rows and applies
 * the same predicates the store would apply, and it prints, per arm, exactly which rows it
 * would bind and which it refuses and why. It is read-only in the strictest sense: the
 * store is opened `mode=ro&immutable=1` and every statement is a SELECT.
 *
 * CLI:  npx tsx src/ast/markdown-terminal-referent-probe.ts [--json] [--verbose]
 *
 * Read-only. No web. No write to the store.
 */
import { execFileSync } from "node:child_process"

export const STORE =
  "file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1"

/** One run of a SELECT that returns rows of pipe-separated cells. */
export function sqlRows(statement: string, db: string = STORE): string[][] {
  const out = execFileSync("sqlite3", ["-separator", "\u001f", db, statement], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  })
  return out
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => line.split("\u001f"))
}

/** The canonical non-code language list, spelled here so the probe can report the gate's
 *  own class rather than paraphrase it. Kept as a literal (not imported) because the probe
 *  must run without the product's module graph — it is evidence, not a build dependency. */
export const NON_CODE_LANGUAGES = new Set([
  "markdown", "yaml", "toml", "json", "xml", "css", "scss", "less",
  "html", "htm", "vue", "svelte",
  "ini", "cfg", "conf", "properties", "env", "csv", "tsv", "text", "plaintext",
  "rst", "tex", "bib", "org", "adoc", "asciidoc",
])

export type Arm = "P" | "H" | "S" | "none"

export interface Row {
  id: string
  type: string
  target: string
  metadata: Record<string, unknown>
  sourcePath: string
  sourceFileId: string
  sourceSymbolId: string
  /** The symbol the STORE holds as this row's target, or ''. This is the fact the census
   *  reports; the arms below say what COULD be bound, and the two must be compared rather
   *  than conflated — an arm that is bindable but unbound is exactly the defect. */
  boundTargetId: string
  /** The store's generated `target_basis` for this row: 'symbol' | 'external' | 'unresolved'. */
  targetBasis: string
}

export interface Judged extends Row {
  arm: Arm
  /** Why this row is (or is not) a terminal referent. Never a guess: one of a closed set. */
  reason: string
  /** The symbol the probe would bind, when the arm is a terminal fact. */
  bindingId?: string
}

const md = (m: Record<string, unknown>, k: string): unknown => m[k]

/** Read the markdown lane's referential rows out of the store, read-only. */
export function readMarkdownReferential(db: string = STORE): Row[] {
  const rows = sqlRows(
    `SELECT r.id, r.relationship_type, COALESCE(r.target_external,''), COALESCE(r.metadata,'{}'),
            COALESCE(f.relative_path,''), COALESCE(s.file_id,''), COALESCE(r.source_symbol_id,''),
            COALESCE(r.target_symbol_id,''), COALESCE(r.target_basis,'')
       FROM brain_relationship r
       JOIN brain_symbol s ON s.id = r.source_symbol_id
       JOIN brain_file   f ON f.id = s.file_id
      WHERE f.language = 'markdown'
        AND r.relationship_type IN ('uses','references')`,
    db,
  )
  return rows.map(([id, type, target, metadata, sourcePath, sourceFileId, sourceSymbolId, boundTargetId, targetBasis]) => {
    let parsed: Record<string, unknown> = {}
    try {
      parsed = JSON.parse(metadata || "{}") as Record<string, unknown>
    } catch {
      parsed = {}
    }
    return {
      id: id!,
      type: type!,
      target: target!,
      metadata: parsed,
      sourcePath: sourcePath!,
      sourceFileId: sourceFileId!,
      sourceSymbolId: sourceSymbolId!,
      boundTargetId: boundTargetId!,
      targetBasis: targetBasis!,
    }
  })
}

interface SymbolRow {
  id: string
  name: string
  qname: string
  kind: string
  fileId: string
  relPath: string
  language: string
}

/** Every symbol the store publishes, keyed for the two structural lookups. Bounded by the
 *  store, not by the probe: this is one pass over `brain_symbol`, which is what any
 *  resolver must do anyway. */
export function readSymbols(db: string = STORE): { byName: Map<string, SymbolRow[]>; byFileIdentity: Map<string, SymbolRow> } {
  const rows = sqlRows(
    `SELECT s.id, s.name, COALESCE(s.qualified_name,''), s.symbol_type, s.file_id,
            f.relative_path, COALESCE(f.language,'')
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id`,
    db,
  )
  const byName = new Map<string, SymbolRow[]>()
  const byFileIdentity = new Map<string, SymbolRow>()
  for (const [id, name, qname, kind, fileId, relPath, language] of rows) {
    const row: SymbolRow = { id: id!, name: name!, qname: qname!, kind: kind!, fileId: fileId!, relPath: relPath!, language: language! }
    const list = byName.get(row.name)
    if (list) list.push(row)
    else byName.set(row.name, [row])
    // THE FILE IDENTITY, exactly as the store would have to spell it: a `module` symbol
    // whose NAME is the file's own repo-relative path. That is what the markdown analyzer
    // publishes as its document symbol, and it is the only spelling that can bind a link
    // without choosing between candidates.
    if (row.kind === "module" && row.name === row.relPath) byFileIdentity.set(row.relPath, row)
  }
  return { byName, byFileIdentity }
}

/**
 * Judge ONE row. The arms are ordered by strength, and every failing branch states the
 * reason the row is refused rather than silently dropping it — an unbound row whose reason
 * is invisible is the defect class this whole campaign exists to remove.
 */
export function judge(r: Row, symbols: { byName: Map<string, SymbolRow[]>; byFileIdentity: Map<string, SymbolRow> }): Judged {
  // An external claim is not a terminal referent for a LOCAL binding: the claim says the
  // target is outside the project, so binding it would be a false statement.
  if (md(r.metadata, "isExternal") === true || md(r.metadata, "isExternalTarget") === true) {
    return { ...r, arm: "none", reason: "external-claim" }
  }
  // arm P — a link whose destination names a file this project published.
  const fileRow = symbols.byFileIdentity.get(r.target)
  if (fileRow) {
    // AN ARM P ROW IS A *LINKS* EDGE. A `references` edge in this lane is reserved for a
    // destination the source FILE declares (a heading); a cross-file path is `uses` by the
    // lane's own pinned labelling (MD-L1). So arm P only binds `uses`.
    if (r.type !== "uses") return { ...r, arm: "none", reason: "armP-wrong-type:" + r.type }
    return { ...r, arm: "P", reason: "file-identity", bindingId: fileRow.id }
  }
  // arm H — a same-document heading, where the edge's own file declares the target name.
  if (r.type === "references") {
    const sameFile = (symbols.byName.get(r.target) ?? []).filter(
      (s) => s.fileId === r.sourceFileId && s.kind === "type",
    )
    if (sameFile.length === 1) return { ...r, arm: "H", reason: "same-document-heading", bindingId: sameFile[0]!.id }
    if (sameFile.length > 1) return { ...r, arm: "none", reason: "ambiguous-heading" }
    return { ...r, arm: "none", reason: "no-heading-in-own-file" }
  }
  // arm S — the edge's own bridge evidence names an invoked file literal.
  const bridge = r.metadata.bridgeEvidence as { invokedLiteral?: unknown } | undefined
  const literal = typeof bridge?.invokedLiteral === "string" ? bridge.invokedLiteral : ""
  if (literal.length > 0) {
    const b = symbols.byFileIdentity.get(literal)
    if (b) return { ...r, arm: "S", reason: "subprocess-file-literal", bindingId: b.id }
  }
  // Nothing structural. State the shape of the target so a reader can see WHY.
  const candidates = symbols.byName.get(r.target) ?? []
  if (candidates.length === 0) return { ...r, arm: "none", reason: "nothing-in-project-has-this-name" }
  const kinds = [...new Set(candidates.map((c) => `${c.kind}@${c.language}`))].sort().join(",")
  return { ...r, arm: "none", reason: `name-coincidence-only:${kinds}` }
}

export interface Census {
  total: number
  arms: Record<Arm, number>
  /** HOW MANY ARE ACTUALLY BOUND, split the same way. `arms` is what COULD bind; this is
   *  what the store HOLDS. The gap between them is the defect this lane measured. */
  bound: { total: number; byTargetBasis: Record<string, number>; unresolved: number }
  reasons: Record<string, number>
  /** Rows whose target file exists in the project but in a NON-CODE language — the class a
   *  previous reading mistook for "external", and which the P02 gate refuses on purpose. */
  nonCodeFileTargets: number
  codeFileTargets: number
}

export function census(input: Judged[]): Census {
  const arms: Record<Arm, number> = { P: 0, H: 0, S: 0, none: 0 }
  const reasons: Record<string, number> = {}
  const byTargetBasis: Record<string, number> = {}
  let bound = 0
  for (const j of input) {
    arms[j.arm]++
    reasons[j.reason] = (reasons[j.reason] ?? 0) + 1
    byTargetBasis[j.targetBasis] = (byTargetBasis[j.targetBasis] ?? 0) + 1
    if (j.boundTargetId.length > 0) bound++
  }
  return {
    total: input.length,
    arms,
    bound: { total: bound, byTargetBasis, unresolved: input.length - bound },
    reasons,
    nonCodeFileTargets: 0,
    codeFileTargets: 0,
  }
}

/** Read-only entry point. Returns the whole judgement, so a gate can assert on it. */
export function measure(db: string = STORE): Census {
  const rows = readMarkdownReferential(db)
  const symbols = readSymbols()
  const judged = rows.map((r) => judge(r, symbols))
  const c = census(judged)
  // The two file-target classes, computed from the store's own language labels rather
  // than from the probe's assumption, so the split cannot drift from the index.
  const { byFileIdentity } = symbols
  for (const j of judged) {
    if (j.arm === "P" || j.arm === "S") continue
    const f = byFileIdentity.get(j.target)
    if (!f) continue
    if (NON_CODE_LANGUAGES.has(f.language.toLowerCase())) c.nonCodeFileTargets++
    else c.codeFileTargets++
  }
  return c
}

function main(): void {
  const argv = process.argv.slice(2)
  const json = argv.includes("--json")
  const verbose = argv.includes("--verbose")
  const dbArg = argv.indexOf("--db")
  const db = dbArg >= 0 ? argv[dbArg + 1]! : STORE
  if (json) {
    console.log(JSON.stringify(measure(db), null, 2))
    return
  }
  const rows = readMarkdownReferential(db)
  const symbols = readSymbols(db)
  const judged = rows.map((r) => judge(r, symbols))
  const c = measure(db)
  console.log("MARKDOWN TERMINAL-REFERENT PROBE  (read-only, store=" + STORE + ")")
  console.log("")
  console.log(`referential rows (uses + references, markdown sources): ${rows.length}`)
  console.log("")
  console.log("by ARM (a terminal fact that can be bound without choosing):")
  console.log(`  P  file identity          ${c.arms.P}`)
  console.log(`  H  same-document heading  ${c.arms.H}`)
  console.log(`  S  subprocess file literal ${c.arms.S}`)
  console.log(`  -  none (stays unresolved) ${c.arms.none}`)
  console.log("")
  console.log("ACTUALLY BOUND IN THE STORE (the fact, not the possibility):")
  for (const [k, v] of Object.entries(c.bound.byTargetBasis).sort((a, b) => b[1] - a[1])) {
    console.log(`  target_basis=${k.padEnd(12)} ${v}`)
  }
  console.log(`  bound ${c.bound.total} / ${c.total}  (unresolved ${c.bound.unresolved})`)
  console.log("")
  console.log("by REASON (what the arm WOULD bind, and why every other row cannot):")
  for (const [k, v] of Object.entries(c.reasons).sort((a, b) => b[1] - a[1])) {
    console.log(`  ${String(v).padStart(4)}  ${k}`)
  }
  if (verbose) {
    console.log("")
    for (const j of judged) {
      console.log(`${j.arm}  ${j.reason}  ${j.type}  ${JSON.stringify(j.target).slice(0, 70)}  <- ${j.sourcePath}`)
    }
  }
}

const isMain = (() => {
  const entry = process.argv[1] ?? ""
  return entry.endsWith("markdown-terminal-referent-probe.ts") || entry.endsWith("markdown-terminal-referent-probe.js")
})()
if (isMain) main()
