/**
 * TYPESCRIPT — AN IMPORT ALIAS IS A BINDING, AND THE ANALYZER RECORDS IT ON THE WRONG ROWS.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE DEFECT
 *
 * `import { basename as pathBasename } from './path.js'` binds `pathBasename` to the declaration
 * `basename` in `base/common/path.ts`. A later `pathBasename(p)` call is that declaration — there
 * is nothing to infer.
 *
 * The TypeScript analyzer emits `metadata.alias` on SOME import rows and not others: measured on
 * the vscode-complete store, 3,177 of 162,742 `imports` rows carry an alias, and every one of them
 * is a DEFAULT-style binding (`amdX`, `dom`, `nls`) — while `import type { URI as ProtocolURI }`
 * records `target_external = 'URI'` with no alias at all. So the alias spelling that the SOURCE
 * uses (`ProtocolURI`) appears nowhere in the store, the resolver looks for a project symbol called
 * `ProtocolURI`, finds none, and the row lands in the GAP.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT THIS PASS PROVES, AND WHAT IT REFUSES TO
 *
 * It re-reads the CALLING FILE's own import clause for the exact alias, recovers the ORIGINAL name
 * and the specifier, resolves the specifier to a project file by the relative-path rule, and binds
 * the row to the declaration of the original name IN THAT FILE.
 *
 * That chain is entirely mechanical — it is the same fact the compiler reads:
 *
 *     alias  ->  (original, specifier)  ->  file  ->  declaration named `original`
 *
 * THE ONE HONEST LIMIT: import reachability proves which FILE a name came from and which NAME was
 * asked for. It does NOT prove which OBJECT a member call is on. So this pass binds only the
 * `references`/`uses`/`extends`/`implements` shapes where the edge's target IS the imported
 * declaration. A `calls` row is bound ONLY when the callee expression is the bare alias itself
 * (`pathBasename(...)`), never when it is a member access (`x.alias(...)`), because in the latter
 * case the alias is the receiver's type and the member is a different question.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE GUARDS
 *
 * 1. ONLY UNCLASSIFIED ROWS. No `bindingPolicy`, no `isExternalTarget`, no `externalReason`, no
 *    `target_symbol_id`. A declared-external or refused row is another arm's decision.
 * 2. THE ALIAS MUST BE DECLARED IN THE ROW'S OWN SOURCE FILE. An alias spelled in a different file
 *    is a different binding.
 * 3. THE SPECIFIER MUST BE RELATIVE (`./`, `../`). A bare specifier is an external package, so the
 *    original name is a declaration in someone else's package and no project symbol can be it —
 *    those rows are left for the externality arm or for nobody.
 * 4. THE RESOLVED FILE MUST DECLARE THE ORIGINAL NAME. If the file does not declare it, it is
 *    re-exported (a barrel), and the pass declines rather than guessing which barrel hop the alias
 *    came through.
 * 5. A CALL IS BOUND ONLY FROM A BARE-ALIAS CALLEE EXPRESSION. See above.
 * 6. THE TARGET MUST BE A MODULE-LEVEL DECLARATION, NEVER A NESTED MEMBER OF THE SAME NAME.
 *    MEASURED DEFECT (typescript lane, 2026-12-15; validation/typescript-lane/
 *    TYPESCRIPT-ALIAS-NESTED-PICK-FIX.md): the first version of this pass ordered candidates
 *    `ORDER BY s.line_start IS NULL, s.line_start LIMIT 1` and picked the EARLIEST-LINE same-name
 *    symbol in the module. That picked an `IPath`/`IExtUri` interface method at line 195/85/72 over
 *    the module-level `export const dirname`/`basename` at line 1582/366/364 in 32 of the 415 rows:
 *    `import { basename as pathBasename } from '../common/path.js'` names the module export, never a
 *    member of an interface that the import clause does not mention.
 *
 *    The import clause binds a MODULE-LEVEL binding, so the pass now selects ONLY a module-level
 *    declaration (`owner_symbol_id IS NULL`). Among module-level declarations a definition
 *    (`is_declaration` null/0) precedes a bare declaration (1) — the same order the indexer's own
 *    resolution uses — then the earliest line, then `s.id` as the final deterministic tie-break
 *    (`aliasTargetRank` / `ALIAS_TARGET_ORDER_SQL`). A name that exists ONLY as a nested member is
 *    not something an import can bind: the row is declined and counted in `keptNestedOnly`, never
 *    bound. `nestedPickAvoided` counts rows whose old earliest-line pick would have been a nested
 *    member while a module-level declaration existed; those rows now bind to the module-level
 *    declaration. Rows ALREADY mis-bound by the old rule are repaired by
 *    `validation/typescript-lane/repair_ts_alias_nested_picks.ts` (store-side, dry-run by default).
 *
 * IDEMPOTENT: a bound row holds a `target_symbol_id`, so the eligibility predicate skips it.
 */

import { readFileSync } from "node:fs"

/**
 * The corpus root, reconstructed FROM THE STORE ALONE (`path` minus `relative_path`).
 *
 * The alias spelling exists only in the SOURCE TEXT, so this pass must read files — and its first
 * version therefore declined whenever no root was passed to it, which is why it went unwired while
 * `runPostProcessing` had no `projectPath` in scope. The root does not need to be passed: every
 * `brain_file` row carries both the absolute `path` and the `relative_path`, and their difference IS
 * the root. This is the same derivation `typescript-i13-scoping-refusal.ts` uses.
 *
 * Returns null when no row can supply both halves; the pass then declines rather than guessing a
 * root, because reading the wrong directory would "find" no alias imports and report a clean zero.
 */
export function deriveProjectRootFromStore(rawDb: any, projectId: string): string | null {
  let row: any
  try {
    row = rawDb
      .prepare(`SELECT path, relative_path FROM brain_file WHERE project_id = ? AND path IS NOT NULL LIMIT 1`)
      .get(projectId)
  } catch { return null }
  if (!row?.path || !row?.relative_path) return null
  if (!String(row.path).endsWith(String(row.relative_path))) return null
  const root = String(row.path).slice(0, String(row.path).length - String(row.relative_path).length).replace(/\/+$/, "")
  return root || null
}

export interface TypeScriptAliasRebindResult {
  /** Unclassified rows whose leaf appears as an `as` alias somewhere in their own file. */
  scanned: number
  /** Rows bound to the declaration the alias names. */
  rebound: number
  /** Alias found, but the specifier was not relative (an external package). */
  keptExternalSpecifier: number
  /** Alias found and relative, but the module file is not in the index. */
  keptModuleMissing: number
  /** Alias found and file resolved, but that file declares no such name (a barrel re-export). */
  keptNotDeclaredInModule: number
  /** Rows skipped because the edge shape cannot be proved by import reachability. */
  keptWrongShape: number
  /** Rows whose old earliest-line pick would have been a nested member while a module-level
   *  declaration of the same name existed in the declaring module (the measured 32-row defect). */
  nestedPickAvoided: number
  /** Alias found and file resolved, but the name appears ONLY as a nested member (no module-level
   *  declaration) — an import cannot bind a nested member, so the row is left for another arm. */
  keptNestedOnly: number
}

/** A rebind is a RESULT; the basis names the chain so a reader can re-derive it. */
export const TS_ALIAS_REBIND_BASIS = "r3-import-alias-name-resolved-through-declaring-module"

const REFERENTIAL_KINDS = ["references", "uses", "extends", "implements", "instantiates", "calls"] as const

/** One same-name candidate in the declaring module, as `aliasTargetRank` orders it. */
export interface AliasTargetCandidate {
  id: string
  ownerSymbolId: string | null
  lineStart: number | null
  isDeclaration: number | null
}

/**
 * The deterministic rank of a same-name candidate in the declaring module.
 *
 * THE IMPORT CLAUSE BINDS A MODULE-LEVEL BINDING, so a module-level declaration (`owner_symbol_id
 * IS NULL`) precedes every nested member whatever its line; among module-level declarations a
 * definition (`is_declaration` null/0) precedes a bare declaration (1); then earliest line; then the
 * symbol id — the total order that makes two runs on the same store pick the same row.
 *
 * Negative means `a` precedes `b`. Exported so the store-side repair
 * (validation/typescript-lane/repair_ts_alias_nested_picks.ts) and the falsifier use this exact
 * order rather than a re-typed copy of it.
 */
export function aliasTargetRank(a: AliasTargetCandidate, b: AliasTargetCandidate): number {
  const own = Number(a.ownerSymbolId != null) - Number(b.ownerSymbolId != null)
  if (own !== 0) return own
  const decl = Number(a.isDeclaration ?? 0) - Number(b.isDeclaration ?? 0)
  if (decl !== 0) return decl
  const al = a.lineStart == null ? 1 : 0
  const bl = b.lineStart == null ? 1 : 0
  if (al !== bl) return al - bl
  if (a.lineStart != null && b.lineStart != null && a.lineStart !== b.lineStart) return a.lineStart - b.lineStart
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/**
 * The SQL ordering that implements `aliasTargetRank` for `symbolIn`, on a `brain_symbol s` alias.
 * Keep in lockstep with `aliasTargetRank` — the falsifier checks both on the same candidates.
 */
export const ALIAS_TARGET_ORDER_SQL =
  "(s.owner_symbol_id IS NOT NULL), COALESCE(s.is_declaration, 0), s.line_start IS NULL, s.line_start, s.id"

/**
 * Read the import clause that binds `alias`, from ONE source file's text.
 *
 * Returns the ORIGINAL name and the specifier. Deliberately textual and narrow: it only accepts the
 * `X as ALIAS` / `X as ALIAS,` / `type X as ALIAS` spellings inside a `{...}` import list, so a
 * default import or a namespace import cannot be mistaken for one.
 */
export function findAliasImport(
  text: string,
  alias: string,
): { original: string; specifier: string } | null {
  if (!text || !alias) return null
  const escaped = alias.replace(/[$]/g, "\\$")
  const re = new RegExp(`\\bas\\s+${escaped}\\b`, "g")
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? -1
    if (idx < 0) continue
    const open = text.lastIndexOf("{", idx)
    const close = text.indexOf("}", idx)
    if (open < 0 || close < 0 || close < open) continue
    // The specifier is the `from '...'` that closes THIS import statement.
    const tail = text.slice(close)
    const from = tail.match(/from\s+['"]([^'"]+)['"]/)
    if (!from) continue
    for (const part of text.slice(open + 1, close).split(",")) {
      const pm = part.trim().match(/^(?:type\s+)?([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/)
      if (pm && pm[2] === alias) return { original: pm[1]!, specifier: from[1]! }
    }
  }
  return null
}

/** Resolve a relative TypeScript specifier to an indexed project path, or null. */
export function resolveRelativeSpecifier(
  sourcePath: string,
  specifier: string,
  fileExists: (p: string) => boolean,
): string | null {
  if (!specifier.startsWith(".")) return null
  const dir = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/")) : ""
  const out = dir ? dir.split("/") : []
  for (const seg of specifier.split("/")) {
    if (seg === "." || seg === "") continue
    if (seg === "..") out.pop()
    else out.push(seg)
  }
  const joined = out.join("/")
  // TypeScript ESM writes `./x.js` for a `x.ts` SOURCE; the .js suffix denotes the emitted form.
  const candidates = [
    joined,
    joined.replace(/\.js$/, ".ts"),
    joined.replace(/\.js$/, ".tsx"),
    joined.replace(/\.js$/, ".d.ts"),
    joined.replace(/\.js$/, ".mts"),
    `${joined}.ts`,
    `${joined}.tsx`,
    `${joined}/index.ts`,
    `${joined}/index.tsx`,
  ]
  for (const c of candidates) if (fileExists(c)) return c
  return null
}

/**
 * Bind TypeScript rows whose target is an import ALIAS to the declaration the alias names.
 *
 * @param rawDb better-sqlite3-shaped handle.
 * @param projectId project to examine.
 * @param projectRoot filesystem root of the source corpus. Needed because the alias spelling exists
 *        only in the SOURCE TEXT — the analyzer dropped it — so the claim is re-derived from the
 *        file rather than read from a metadata key that is not there. When the root is not given
 *        the pass declines (`scanned: 0`) rather than binding on the store's incomplete alias data.
 */
export function applyTypeScriptAliasRebind(
  rawDb: any,
  projectId: string,
  projectRoot: string | null = null,
): TypeScriptAliasRebindResult {
  const out: TypeScriptAliasRebindResult = {
    scanned: 0,
    rebound: 0,
    keptExternalSpecifier: 0,
    keptModuleMissing: 0,
    keptNotDeclaredInModule: 0,
    keptWrongShape: 0,
    nestedPickAvoided: 0,
    keptNestedOnly: 0,
  }
  // The root is derived FROM THE STORE when the caller cannot supply one — see the doc comment on
  // `deriveProjectRootFromStore`. This is what makes the pass wireable where `projectPath` is absent.
  const root = projectRoot ?? deriveProjectRootFromStore(rawDb, projectId)
  if (!root) return out

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS kind, r.target_external AS leaf,
              sf.relative_path AS path,
              json_extract(r.metadata, '$.calleeExpression') AS callee,
              ss.parameters AS sourceParams
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(sf.language) IN ('typescript','tsx')
          AND r.target_symbol_id IS NULL
          AND r.relationship_type IN (${REFERENTIAL_KINDS.map(() => "?").join(",")})
          AND COALESCE(r.target_external, '') <> ''
          AND COALESCE(json_extract(r.metadata, '$.bindingPolicy') IS NOT NULL, 0) = 0
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget') IS NOT NULL, 0) = 0
          AND COALESCE(json_extract(r.metadata, '$.externalReason') IS NOT NULL, 0) = 0`,
    )
    .all(projectId, ...REFERENTIAL_KINDS) as any[]

  const fileExists = (p: string): boolean =>
    Boolean(rawDb.prepare(`SELECT 1 FROM brain_file WHERE project_id = ? AND relative_path = ? LIMIT 1`).get(projectId, p))

  // MODULE-LEVEL ONLY (guard 6): the import clause binds a module-level binding. A declaration
  // with `owner_symbol_id IS NULL` is the only thing an `import { original as alias } from
  // './module.js'` can name; a nested member of the same name (an interface/class method) is NOT
  // what the import clause binds. The old `ORDER BY s.line_start IS NULL, s.line_start LIMIT 1`
  // picked an interface method at line 40-199 over the module-level export at 360-1586 in 32 rows.
  // Restricting to module-level candidates means a name that exists ONLY nested is declined
  // (`keptNestedOnly`), never bound. See `aliasTargetRank` / `ALIAS_TARGET_ORDER_SQL` for the
  // deterministic order, mirrored by the repair script.
  const symbolIn = rawDb.prepare(
    `SELECT s.id AS id, s.owner_symbol_id AS ownerSymbolId, s.line_start AS lineStart,
            s.is_declaration AS isDeclaration
       FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND f.relative_path = ? AND s.name = ?
        AND s.owner_symbol_id IS NULL
      ORDER BY ${ALIAS_TARGET_ORDER_SQL} LIMIT 1`,
  )
  // Whether ANY declaration (module-level or nested) of the name exists in the module, so a
  // module that declares only a nested member is reported as `keptNestedOnly`, not as "absent".
  const anyIn = rawDb.prepare(
    `SELECT s.id AS id, s.owner_symbol_id AS ownerSymbolId FROM brain_symbol s
       JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND f.relative_path = ? AND s.name = ? LIMIT 1`,
  )
  // What the OLD rule would have picked (same module, same name, earliest line) — only used to count
  // `nestedPickAvoided`, never to bind.
  const earliestLineIn = rawDb.prepare(
    `SELECT s.id AS id, s.owner_symbol_id AS ownerSymbolId FROM brain_symbol s
       JOIN brain_file f ON f.id = s.file_id
      WHERE s.project_id = ? AND f.relative_path = ? AND s.name = ?
      ORDER BY s.line_start IS NULL, s.line_start, s.id LIMIT 1`,
  )

  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?, is_cross_file = 1,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', ?,
              '$.aliasRebind', json_object('alias', ?, 'original', ?, 'specifier', ?, 'module', ?),
              '$.aliasRebindProof', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  const textCache = new Map<string, string>()
  const sourceText = (p: string): string => {
    let t = textCache.get(p)
    if (t === undefined) {
      try { t = readFileSync(`${root}/${p}`, "utf8") } catch { t = "" }
      textCache.set(p, t)
    }
    return t
  }

  const declaredInFile = new Map<string, Set<string>>()
  const namesOf = (p: string): Set<string> => {
    let s = declaredInFile.get(p)
    if (!s) {
      s = new Set()
      for (const r of rawDb.prepare(
        `SELECT s.name AS n FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
          WHERE s.project_id = ? AND f.relative_path = ?`,
      ).all(projectId, p) as any[]) s.add(String(r.n ?? ""))
      declaredInFile.set(p, s)
    }
    return s
  }

  for (const r of rows) {
    const alias = String(r.leaf).includes(":") ? String(r.leaf).split(":").pop()! : String(r.leaf)
    const text = sourceText(String(r.path ?? ""))
    const found = findAliasImport(text, alias)
    if (!found) continue
    out.scanned++

    // GUARD 5: a member access on a receiver is not the imported declaration. Only a BARE alias
    // callee (`pathBasename(...)`) is provably the imported binding; `x.alias(...)` asks about the
    // MEMBER, and import reachability says nothing about which object `x` is.
    if (String(r.kind) === "calls") {
      const callee = typeof r.callee === "string" ? r.callee : ""
      if (callee !== alias) { out.keptWrongShape++; continue }
    }
    // GUARD 7 (TS-B3-007): a PARAMETER of the row's source symbol SHADOWS the import. `function
    // f(pb: any) { return pb() }` binds `pb` to the parameter, never to `import { basename as pb }`.
    // The scope-exact evidence is `brain_symbol.parameters`, the same rule the binding planner's
    // shadow gate already uses; binding here would be a wrong edge to the module export. Declines
    // (the parameter's own declaration is the answer, not this pass's).
    if (r.sourceParams) {
      let shadowed = false
      try {
        const params = JSON.parse(String(r.sourceParams))
        if (Array.isArray(params)) {
          shadowed = params.some((p: any) => {
            const nm = typeof p === "string" ? p : String(p?.name ?? "")
            return nm === alias
          })
        }
      } catch { /* an unparseable signature cannot exclude the name */ }
      if (shadowed) { out.keptWrongShape++; continue }
    }

    if (!found.specifier.startsWith(".")) { out.keptExternalSpecifier++; continue }
    const modulePath = resolveRelativeSpecifier(String(r.path ?? ""), found.specifier, fileExists)
    if (!modulePath) { out.keptModuleMissing++; continue }
    if (!namesOf(modulePath).has(found.original)) { out.keptNotDeclaredInModule++; continue }

    const sym = symbolIn.get(projectId, modulePath, found.original) as any
    if (!sym?.id) {
      // No module-level declaration. If the name exists only as a nested member, the import cannot
      // bind it — say so distinctly rather than calling it "not declared in the module".
      const anyDecl = anyIn.get(projectId, modulePath, found.original) as any
      if (anyDecl?.id) out.keptNestedOnly++
      else out.keptNotDeclaredInModule++
      continue
    }
    const oldPick = earliestLineIn.get(projectId, modulePath, found.original) as any
    if (oldPick && oldPick.id !== sym.id && oldPick.ownerSymbolId != null) {
      out.nestedPickAvoided++
    }

    const ok = bind.run(
      sym.id,
      TS_ALIAS_REBIND_BASIS,
      alias,
      found.original,
      found.specifier,
      modulePath,
      `the calling file imports '${found.original} as ${alias}' from '${found.specifier}', which resolves to ${modulePath}; that file declares '${found.original}', so the alias names that declaration`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.rebound++
  }
  return out
}
