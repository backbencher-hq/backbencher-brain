import { typescriptLibInterfaceMembers, typescriptLibMemberSets, typescriptLibVocabulary } from "./typescript-lib-external-declaration"
import { loadWorkspacePackages } from "./workspace-packages"

/**
 * TYPESCRIPT — AN UNBOUND CALL ON AN EXTERNALLY-TYPED RECEIVER, OR THROUGH A BARREL THAT
 * RE-EXPORTS FROM AN EXTERNAL PACKAGE, IS A DECLARED EXTERNAL, NOT AN UNMARKED GAP.
 *
 * ## The defect (TS-B3-008)
 *
 * On the element-plus store, 108 TS-source `calls` stayed unbound with NO `bindingPolicy`, NO
 * `isExternalTarget` and NO `externalReason` — the census's INTERNAL_UNRESOLVED bucket, which is
 * the ONE column that means "nobody has looked" (`script/m14/axis-b-type-coverage.ts`). Two
 * decidable classes sit inside that population:
 *
 *   1. MEMBER CALL ON AN EXTERNALLY-TYPED RECEIVER (61 rows). `color.tint(...)` carries
 *      `metadata.owner: "TinyColor"` (syntax-proven), and the SAME file imports `TinyColor` from
 *      `@ctrl/tinycolor` (`isExternalTarget: 1`). The member's declaration is in that external
 *      package; nothing in the project can own it.
 *
 *   2. CALL THROUGH A PROJECT BARREL THAT RE-EXPORTS AN EXTERNAL PACKAGE (27 rows). `vnode.ts`
 *      imports `isArray` from `../types`; `packages/utils/types.ts` re-exports `isArray` from
 *      `@vue/shared` (an external package). Every hop the project can resolve ends outside it.
 *
 * ## The rule
 *
 *   1. THE HOP MUST BE DECLARED AND UNSHADOWED. The owner type (or the leaf) must be imported by
 *      the ROW'S OWN FILE from a specifier the store already marked external, and the file must
 *      not declare the name itself (a local shadow is the project's own symbol). A name imported
 *      from a project path is NOT claimed: the hop must resolve (through re-export clauses) to an
 *      external specifier, with a cycle/depth bound.
 *   2. ONLY UNMARKED ROWS. `target_symbol_id IS NULL` and no policy / isExternalTarget /
 *      externalReason — the pass never moves a resolved row and never relabels another arm's
 *      decision.
 *   3. A DECISION, NOT A BINDING. It writes `bindingPolicy: 'declared-external'`, `externalReason`
 *      and an `externalProof` citing the specifier/hop. `target_symbol_id` stays NULL. The row
 *      moves from INTERNAL_UNRESOLVED to DECLARED-EXTERNAL and keeps its spelling.
 *
 * IDEMPOTENT: a claimed row carries a policy, so a second run selects nothing.
 */

export interface TypeScriptExternalReceiverResult {
  scanned: number
  declared: number
  ownerExternal: number
  barrelExternal: number
  notDecidable: number
  /** Withdrawn-unproven-receiver rows re-disposed as a lib-global receiver member (TS-R-054/058). */
  libReceiver: number
  /** Withdrawn-unproven-receiver rows scanned for the lib-global arm. */
  libReceiverScanned: number
  /** Rows declared external because the receiver is a parameter/local annotated with a lib type. */
  libMemberReceiver: number
  /** withdrawn-owner-without-provable-member rows declared external: owner is a lib interface. */
  ownerLibInterface: number
  /** withdrawn-owner-without-provable-member rows declared external: owner imported externally. */
  ownerExternalImport: number
  /** Rows declared external because the receiver is a local annotated with a lib type. */
  libLocalReceiver: number
}

export const TS_EXTERNAL_RECEIVER_POLICY = "declared-external"
export const TS_EXTERNAL_RECEIVER_REASON = "externally-typed-receiver"
export const TS_EXTERNAL_BARREL_REASON = "barrel-reexports-external"
export const TS_LIB_GLOBAL_RECEIVER_REASON = "lib-global-receiver"
export const TS_LIB_MEMBER_RECEIVER_REASON = "lib-member-of-typed-receiver"
export const TS_OWNER_LIB_INTERFACE_REASON = "owner-is-lib-interface"
export const TS_OWNER_EXTERNAL_IMPORT_REASON = "owner-imported-from-external"

type ImportFact = { declared: string; local: string; spec: string; external: boolean }

export function applyTypeScriptExternalReceiverDisposition(
  rawDb: any,
  projectId: string,
): TypeScriptExternalReceiverResult {
  const out: TypeScriptExternalReceiverResult = {
    scanned: 0,
    declared: 0,
    ownerExternal: 0,
    barrelExternal: 0,
    notDecidable: 0,
    libReceiver: 0,
    libReceiverScanned: 0,
    libMemberReceiver: 0,
    ownerLibInterface: 0,
    ownerExternalImport: 0,
    libLocalReceiver: 0,
  }

  // The unmarked-gap candidates: TS-family rows, still unbound, with NOTHING that says why.
  const gaps = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS kind, r.target_external AS leaf, r.metadata AS metadata,
              sf.relative_path AS srcPath, sf.id AS srcFile
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND lower(COALESCE(sf.language, '')) IN ('typescript','tsx','mts','cts')
          AND r.target_symbol_id IS NULL
          AND r.relationship_type IN ('calls','uses','instantiates','references')
          AND COALESCE(json_extract(r.metadata, '$.bindingPolicy') IS NULL, 1) = 1
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget') IS NULL, 1) = 1
          AND COALESCE(json_extract(r.metadata, '$.externalReason') IS NULL, 1) = 1`,
    )
    .all(projectId) as Array<{ id: string; kind: string; leaf: string; metadata: string; srcPath: string; srcFile: string }>
  out.scanned = gaps.length

  // Import facts per source file: local name -> the specifier it came from, and whether the
  // store already closed that specifier as external. Built from the imports rows only.
  const importsByFile = new Map<string, ImportFact[]>()
  for (const r of rawDb
    .prepare(
      `SELECT ir.source_external AS src, ir.target_external AS tgt, ir.metadata AS md
         FROM brain_relationship ir
        WHERE ir.project_id = ? AND ir.relationship_type = 'imports'`,
    )
    .all(projectId) as Array<{ src: string | null; tgt: string | null; md: string | null }>) {
    const src = String(r.src ?? "")
    if (!src) continue
    let md: Record<string, any> = {}
    try { md = JSON.parse(String(r.md ?? "{}")) ?? {} } catch { md = {} }
    const declared = typeof md.declaredName === "string" && md.declaredName !== "*" ? md.declaredName : ""
    const alias = typeof md.alias === "string" && md.alias.length > 0 ? md.alias : ""
    const tgt = String(r.tgt ?? "")
    const leaf = tgt.includes(":") ? tgt.split(":").pop()! : tgt
    const spec = typeof md.module === "string" ? md.module : ""
    if (!importsByFile.has(src)) importsByFile.set(src, [])
    importsByFile.get(src)!.push({
      declared: declared || leaf,
      local: alias || declared || leaf,
      spec,
      external: md.isExternalTarget === 1 || md.isExternalTarget === true,
    })
  }

  // Same-file declared names: a local declaration shadows any import.
  const declsByFile = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT sf.relative_path AS p, s.name AS n
         FROM brain_symbol s JOIN brain_file sf ON sf.id = s.file_id
        WHERE s.project_id = ?`,
    )
    .all(projectId) as Array<{ p: string | null; n: string | null }>) {
    const p = String(r.p ?? "")
    if (!p || !r.n) continue
    if (!declsByFile.has(p)) declsByFile.set(p, new Set())
    declsByFile.get(p)!.add(String(r.n))
  }

  // Project-relative file paths present in the store, and a helper that resolves a relative
  // specifier to a project path (the same shape the other TS passes use).
  const fileByPath = new Map<string, string>()
  for (const r of rawDb
    .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ?`)
    .all(projectId) as Array<{ id: string; relative_path: string }>) {
    fileByPath.set(String(r.relative_path), String(r.id))
  }
  // WORKSPACE PACKAGES (TS-A5-005 / round 5): a monorepo imports its own members by name
  // (`@element-plus/utils` -> `packages/utils`). After the workspace fix those specifiers are
  // project-local, so a name re-exported from an EXTERNAL package through a workspace member
  // (`import { isArray } from '@element-plus/utils'`, whose `types.ts` re-exports it from
  // `@vue/shared`) is otherwise left an unmarked gap. Resolve a bare specifier to its workspace
  // member directory from the project's OWN manifest, and follow the same re-export chain.
  const workspaceDirByName = new Map<string, string>()
  try {
    const rootRow = rawDb
      .prepare(`SELECT path, relative_path FROM brain_file WHERE project_id = ? AND path IS NOT NULL LIMIT 1`)
      .get(projectId) as { path?: string | null; relative_path?: string | null } | undefined
    const abs = String(rootRow?.path ?? "")
    const rel = String(rootRow?.relative_path ?? "")
    if (abs.length > 0 && rel.length > 0 && abs.endsWith(rel)) {
      const root = abs.slice(0, abs.length - rel.length).replace(/\/+$/, "")
      if (root.length > 0) {
        for (const m of loadWorkspacePackages(root)) {
          if (m.name && m.directory) workspaceDirByName.set(m.name, m.directory.split("\\").join("/"))
        }
      }
    }
  } catch {
    /* no readable manifest = no workspace claim; historical behaviour */
  }
  const workspaceFile = (spec: string): string | null => {
    if (spec === "" || spec.startsWith(".") || spec.startsWith("/") || spec.startsWith("#")) return null
    let best = ""
    for (const name of workspaceDirByName.keys()) {
      if ((spec === name || spec.startsWith(`${name}/`)) && name.length > best.length) best = name
    }
    if (!best) return null
    const dir = workspaceDirByName.get(best)!
    const sub = spec.slice(best.length).replace(/^\//, "")
    const base = sub ? `${dir}/${sub}` : dir
    for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, `${base}.cts`, `${base}.d.ts`, `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.d.ts`, `${base}/src/index.ts`, `${base}/src/index.tsx`]) {
      if (fileByPath.has(cand)) return cand
    }
    return null
  }
  const relPath = (spec: string, fromRel: string): string | null => {
    if (!spec.startsWith(".")) {
      // A BARE specifier: only a WORKSPACE member resolves to a project file (above); any other
      // bare specifier is a package and stays unresolved (external).
      return workspaceFile(spec)
    }
    const dir = fromRel.includes("/") ? fromRel.slice(0, fromRel.lastIndexOf("/")) : ""
    const parts = dir ? dir.split("/") : []
    for (const seg of spec.split("/")) {
      if (seg === "." || seg === "") continue
      if (seg === "..") parts.pop()
      else parts.push(seg)
    }
    const base = parts.join("/")
    for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, `${base}.cts`, `${base}.d.ts`, `${base}/index.ts`, `${base}/index.tsx`, `${base}/index.d.ts`]) {
      if (fileByPath.has(cand)) return cand
    }
    return null
  }

  /** Does `leaf`, imported from `spec` in `fromRel`, resolve (through at most 6 re-export hops)
   *  to a specifier the store marked external? Returns the external specifier, or null. */
  const barrelExternalSpec = (fromRel: string, spec: string, leaf: string, depth = 0): string | null => {
    if (depth > 6) return null
    if (!spec.startsWith(".")) {
      // A WORKSPACE member is project code: follow its re-export chain (below). Any other bare
      // specifier names a package, i.e. outside the project.
      const wsFile = workspaceFile(spec)
      if (!wsFile) return spec.length > 0 ? spec : null
      // follow the workspace member's barrel like any project file
      return followBarrel(wsFile, leaf, depth)
    }
    const file = relPath(spec, fromRel)
    if (!file) return null
    return followBarrel(file, leaf, depth)
  }
  /** The clause for `leaf` in project barrel `file`: an imports row (isReExport) naming the
   *  module it came from; an external target ends the chain, a project module recurses. */
  const followBarrel = (file: string, leaf: string, depth: number): string | null => {
    if (depth > 6) return null
    // The clause for `leaf` in that barrel: an imports row (isReExport) naming the module it
    // came from. The analyzer records the target file under source_external.
    const rows = rawDb
      .prepare(
        `SELECT target_external AS tgt, metadata AS md FROM brain_relationship
          WHERE project_id = ? AND relationship_type = 'imports' AND source_external = ?`,
      )
      .all(projectId, file) as Array<{ tgt: string | null; md: string | null }>
    // Pass 1: a NAMED clause that names this leaf.
    for (const r of rows) {
      let md: Record<string, any> = {}
      try { md = JSON.parse(String(r.md ?? "{}")) ?? {} } catch { md = {} }
      const declared = typeof md.declaredName === "string" ? md.declaredName : ""
      const exportedAs = typeof md.exportedAs === "string" ? md.exportedAs : ""
      const tgt = String(r.tgt ?? "")
      const tgtLeaf = tgt.includes(":") ? tgt.split(":").pop()! : tgt
      const namesLeaf = declared === leaf || exportedAs === leaf || tgtLeaf === leaf
      if (!namesLeaf) continue
      if (md.isExternalTarget === 1 || md.isExternalTarget === true) {
        return typeof md.module === "string" && md.module.length > 0 ? md.module : "external package"
      }
      const nextSpec = typeof md.module === "string" ? md.module : ""
      if (nextSpec) {
        const hit = barrelExternalSpec(file, nextSpec, declared || leaf, depth + 1)
        if (hit) return hit
      }
    }
    // Pass 2: a STAR re-export (`export * from './types'`) carries every name of the target, so
    // the leaf may travel through it. `packages/utils/index.ts` is all star clauses: the
    // consumer's `import { isArray } from '@element-plus/utils'` reaches `./types`, which
    // re-exports `isArray` from `@vue/shared`. The named pass finds nothing in the star form, so
    // without this descent a workspace barrel was never followed.
    for (const r of rows) {
      let md: Record<string, any> = {}
      try { md = JSON.parse(String(r.md ?? "{}")) ?? {} } catch { md = {} }
      if (md.isReExport !== true && md.isReExport !== 1) continue
      if (md.starForm !== "all" && md.starForm !== "namespace") continue
      const nextSpec = typeof md.module === "string" ? md.module : ""
      if (!nextSpec) continue
      const hit = barrelExternalSpec(file, nextSpec, leaf, depth + 1)
      if (hit) return hit
    }
    return null
  }

  const declare = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', ?,
              '$.externalDisposition', 'typescript-external-receiver-disposition')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
        AND json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') IS NULL`,
  )

  for (const g of gaps) {
    let md: Record<string, any> = {}
    try { md = JSON.parse(String(g.metadata ?? "{}")) ?? {} } catch { md = {} }
    const srcPath = String(g.srcPath)
    const srcDecls = declsByFile.get(srcPath) ?? new Set<string>()
    const facts = importsByFile.get(srcPath) ?? []
    const owner = typeof md.owner === "string" ? md.owner : ""

    // ── 1. externally-typed receiver ───────────────────────────────────────────────────────
    let reason: string | null = null
    let proof: string | null = null
    if (owner && !srcDecls.has(owner)) {
      const ownImport = facts.find((f) => f.external && (f.local === owner || f.declared === owner))
      if (ownImport) {
        reason = TS_EXTERNAL_RECEIVER_REASON
        proof = `the call's receiver is typed '${owner}' (metadata.owner), and this file imports '${owner}' from the external package '${ownImport.spec}'; the member's declaration is outside the project`
      }
    }
    // ── 2. barrel that re-exports an external package ──────────────────────────────────────
    if (!reason) {
      const leaf = String(g.leaf ?? "").includes(":") ? String(g.leaf).split(":").pop()! : String(g.leaf ?? "")
      if (!srcDecls.has(leaf)) {
        const imp = facts.find((f) => f.local === leaf || f.declared === leaf)
        // A RELATIVE import or a WORKSPACE-package import (project-local after TS-A5-005) can
        // both be a re-export barrel; a genuinely EXTERNAL specifier is not followed here.
        if (imp && (imp.spec.startsWith(".") || workspaceFile(imp.spec) !== null)) {
          const hit = barrelExternalSpec(srcPath, imp.spec, imp.declared || leaf)
          if (hit) {
            reason = TS_EXTERNAL_BARREL_REASON
            proof = `this file imports '${leaf}' from '${imp.spec}', a project module whose clause re-exports '${imp.declared || leaf}' from the external package '${hit}'; no project declaration can own it`
          }
        }
      }
    }
    if (!reason || !proof) { out.notDecidable++; continue }

    const res = declare.run(reason, proof, TS_EXTERNAL_RECEIVER_POLICY, String(g.id), projectId)
    if (Number((res as any)?.changes ?? 0) > 0) {
      out.declared++
      if (reason === TS_EXTERNAL_RECEIVER_REASON) out.ownerExternal++
      else out.barrelExternal++
    }
  }

  // ── LIB-GLOBAL RECEIVER MEMBERS (TS-R-054 / TS-R-058) ─────────────────────────────────────
  //
  // The largest class in `withdrawn-unproven-receiver` is a MEMBER CALL ON A LANGUAGE GLOBAL:
  // `Math.max`, `Object.keys`, `Array.from`, `Number.parseInt`, `document.createElement`,
  // `window.addEventListener`, `JSON.parse`, `Promise.all`. The receiver carries no declared
  // type, so the shared owner channel withdrew the row as "unproven receiver" — but the
  // receiver's NAME is a global that the TypeScript standard library declares
  // (`lib.dom.d.ts`, `lib.es5.d.ts`, ...), so the member's declaration is in the language's own
  // library and no project symbol can ever be its target. Measured on the fresh element-plus
  // store: 587 of 2,770 withdrawn-unproven-receiver rows have a lib-vocabulary receiver head,
  // 581 of them unshadowed by a same-file declaration or import.
  //
  // THE RULE IS DECIDABLE, NOT A GUESS:
  //   1. the row is currently `withdrawn-unproven-receiver` (the bare member spelling, e.g.
  //      `max`, not the qualified `Math.max` — a dotted target belongs to another arm);
  //   2. `metadata.calleeExpression` is `Head.member` and `Head` is a name the TypeScript lib
  //      vocabulary declares (the same derived vocabulary the lib external declaration uses —
  //      never a hand list);
  //   3. the file does NOT declare `Head` (a local `const Math = ...`, a param, a class) and
  //      does NOT import it (`import { Math } from ...`) — a shadow makes the receiver the
  //      file's own, not the language global. Those rows stay withdrawn.
  // It writes the external claim and CLEARS the withdrawal policy (the withdrawal is superseded
  // by the more specific decision): `bindingPolicy: declared-external`, `isExternalTarget: 1`,
  // `externalReason: lib-global-receiver`, and a proof citing the lib file that declares `Head`.
  try {
    const vocab = typescriptLibVocabulary()
    if (vocab) {
      const libRows = rawDb
        .prepare(
          `SELECT r.id AS id, r.target_external AS leaf, r.metadata AS metadata, sf.relative_path AS srcPath
             FROM brain_relationship r
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
             JOIN brain_file   sf ON sf.id = ss.file_id
            WHERE r.project_id = ?
              AND lower(COALESCE(sf.language, '')) IN ('typescript','tsx','mts','cts')
              AND r.target_symbol_id IS NULL
              AND r.relationship_type IN ('calls','uses','instantiates','references')
              AND json_extract(r.metadata, '$.bindingPolicy') = 'withdrawn-unproven-receiver'`,
        )
        .all(projectId) as Array<{ id: string; leaf: string; metadata: string; srcPath: string }>
      out.libReceiverScanned = libRows.length
      const declareLib = rawDb.prepare(
        `UPDATE brain_relationship
            SET metadata = json_set(
                  json_remove(COALESCE(metadata, '{}'), '$.reasonCode'),
                  '$.isExternalTarget', 1,
                  '$.externalReason', ?,
                  '$.externalProof', ?,
                  '$.bindingPolicy', ?,
                  '$.externalDisposition', 'typescript-external-receiver-disposition')
          WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
            AND json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = 'withdrawn-unproven-receiver'`,
      )
      for (const r of libRows) {
        let md: Record<string, any> = {}
        try { md = JSON.parse(String(r.metadata ?? "{}")) ?? {} } catch { md = {} }
        const callee = String(md.calleeExpression ?? "")
        const dot = callee.indexOf(".")
        if (dot <= 0) continue
        const head = callee.slice(0, dot)
        // A plain identifier only (no regex literal in this lane): a root like `a.b` or a
        // template/optional-chain spelling is not a global name.
        let plain = head.length > 0
        for (let i = 0; i < head.length; i++) {
          const ch = head.charCodeAt(i)
          const ok =
            (ch >= 97 && ch <= 122) || (ch >= 65 && ch <= 90) || (ch >= 48 && ch <= 57) || ch === 95 || ch === 36
          if (!ok || (i === 0 && ch >= 48 && ch <= 57)) { plain = false; break }
        }
        if (!plain) continue
        const declaredIn = vocab.names.get(head)
        if (!declaredIn) continue
        // The head must carry no receiver of its own (`a.b.c()` has head `a` — still fine: the
        // root is what names the global; `a.b` root `a` is not in the vocabulary so it skips).
        const srcDecls = declsByFile.get(String(r.srcPath)) ?? new Set<string>()
        if (srcDecls.has(head)) continue
        const srcImports = importsByFile.get(String(r.srcPath)) ?? []
        if (srcImports.some((f) => f.local === head || f.declared === head)) continue
        const proof = `the call's receiver '${head}' is a global declared by the TypeScript standard library (${declaredIn}); the member's declaration is in the language library and no project symbol can be its target`
        const res = declareLib.run(TS_LIB_GLOBAL_RECEIVER_REASON, proof, TS_EXTERNAL_RECEIVER_POLICY, String(r.id), projectId)
        if (Number((res as any)?.changes ?? 0) > 0) out.libReceiver++
      }
    }
  } catch {
    // A store without the lib files or the metadata column declines cleanly; the rows stay
    // withdrawn, which is the historical state.
  }

  // ── PROTOTYPE MEMBER OF A TYPED RECEIVER (TS-R-054) ───────────────────────────────────────
  //
  // The lib-global arm above covers `Math.max` / `document.createElement` — a member call on a
  // lib GLOBAL. A TYPED PARAMETER/LOCAL (`components: Plugin[]`, `name: string`, `cls: string`)
  // is equally language-known: `components.forEach` is `Array.prototype.forEach` and
  // `name.startsWith` is `String.prototype.startsWith` — the receiver's TYPE is the compiler's
  // own, so the member's declaration is in the lib, not the project. The type annotation is
  // already stored on the enclosing symbol (`brain_symbol.parameters`: [{name, type}]), so the
  // class is decidable without guessing.
  //
  // THE RULE:
  //   1. currently `withdrawn-unproven-receiver`; TS-family; `calleeExpression` is exactly
  //      `IDENT.member` (one hop, no chain, no bracket/literal receiver — those are separate
  //      shapes and handled, if at all, by their own rule);
  //   2. `IDENT` is a PARAMETER of the row's source symbol with a type that is a lib type:
  //      `string` / `String`, any `X[]` / `Array<X>` / `ReadonlyArray<X>`, or a tuple `[A, B]`;
  //   3. `member` is a METHOD of that lib interface (parsed from the shipped lib files —
  //      Array / ReadonlyArray / String member sets, never a hand list);
  //   4. the source file declares/imports `IDENT` only as the parameter (a same-name import in
  //      the file does not matter: the parameter shadows it in scope, and the type is what the
  //      parameter says).
  // It writes the external claim + proof and clears the withdrawal policy. A member not in the
  // interface's method set (e.g. a project-defined property of the element type) stays
  // withdrawn: for `arr.map(cb)` the member is Array.prototype's; for `arr.customProp` it
  // is not and the row is left alone.
  try {
    const sets = typescriptLibMemberSets()
    if (sets) {
      const typedRows = rawDb
        .prepare(
          `SELECT r.id AS id, r.target_external AS leaf, r.metadata AS metadata,
                  ss.parameters AS params, sf.relative_path AS srcPath
             FROM brain_relationship r
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
             JOIN brain_file   sf ON sf.id = ss.file_id
            WHERE r.project_id = ?
              AND lower(COALESCE(sf.language, '')) IN ('typescript','tsx','mts','cts')
              AND r.target_symbol_id IS NULL
              AND r.relationship_type IN ('calls','uses','instantiates','references')
              AND json_extract(r.metadata, '$.bindingPolicy') = 'withdrawn-unproven-receiver'`,
        )
        .all(projectId) as Array<{ id: string; leaf: string; metadata: string; params: string | null; srcPath: string }>
      const declareTyped = rawDb.prepare(
        `UPDATE brain_relationship
            SET metadata = json_set(
                  json_remove(COALESCE(metadata, '{}'), '$.reasonCode'),
                  '$.isExternalTarget', 1,
                  '$.externalReason', ?,
                  '$.externalProof', ?,
                  '$.bindingPolicy', ?,
                  '$.externalDisposition', 'typescript-external-receiver-disposition')
          WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
            AND json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = 'withdrawn-unproven-receiver'`,
      )
      for (const r of typedRows) {
        let md: Record<string, any> = {}
        try { md = JSON.parse(String(r.metadata ?? "{}")) ?? {} } catch { md = {} }
        const rawCallee = String(md.calleeExpression ?? "").trim()
        const firstLine = rawCallee.split("\n")[0]!.trim()
        // Exactly `IDENT.member` on the first line and the whole expression (a chain or a
        // bracket/literal receiver is a different shape — no receiver type is proven for it).
        if (firstLine !== rawCallee) continue
        const dot = rawCallee.indexOf(".")
        if (dot <= 0) continue
        const recv = rawCallee.slice(0, dot)
        const member = rawCallee.slice(dot + 1)
        let plain = recv.length > 0
        for (let i = 0; i < recv.length; i++) {
          const ch = recv.charCodeAt(i)
          const ok =
            (ch >= 97 && ch <= 122) || (ch >= 65 && ch <= 90) || (ch >= 48 && ch <= 57) || ch === 95 || ch === 36
          if (!ok || (i === 0 && ch >= 48 && ch <= 57)) { plain = false; break }
        }
        if (!plain) continue
        if (String(r.leaf ?? "") !== member) continue
        let params: Array<{ name?: string; type?: string }> = []
        try { params = JSON.parse(String(r.params ?? "[]")) ?? [] } catch { params = [] }
        const p = params.find((x) => x?.name === recv)
        if (!p || typeof p.type !== "string") continue
        const ty = p.type.trim()
        if (ty.length === 0) continue
        const isString = ty === "string" || ty === "String"
        const arrBracket = ty.endsWith("[]") && ty.length > 2 && !ty.slice(0, -2).includes(" ")
        const arrGeneric = ty.startsWith("Array<") || ty.startsWith("ReadonlyArray<")
        const tuple = ty.startsWith("[") && ty.endsWith("]")
        const isArray = arrBracket || arrGeneric || tuple
        if (!isString && !isArray) continue
        const declaredBy = sets.byName.get(member)
        if (!declaredBy) continue
        const intf = isString
          ? (declaredBy.has("String") ? "String" : null)
          : (declaredBy.has("Array") ? "Array" : declaredBy.has("ReadonlyArray") ? "ReadonlyArray" : null)
        if (!intf) continue
        const proof = `the call's receiver '${recv}' is a ${intf === "String" ? "string" : "array"} parameter (${JSON.stringify(ty)}); '${member}' is a ${intf} prototype method declared by the TypeScript standard library, so no project declaration can be its target`
        const res = declareTyped.run(TS_LIB_MEMBER_RECEIVER_REASON, proof, TS_EXTERNAL_RECEIVER_POLICY, String(r.id), projectId)
        if (Number((res as any)?.changes ?? 0) > 0) out.libMemberReceiver++
      }
    }
  } catch {
    // A store without the lib files or the parameters column declines cleanly.
  }

  // ── OWNER PROVENANCE FOR `withdrawn-owner-without-provable-member` (TS-R-054) ─────────────
  //
  // The owner channel withdrew a member call as "owner without provable member" when the
  // owner's NAME is not a project class-like symbol (or its member is not declared). The row
  // still carries `metadata.owner` + `ownerEvidence`, which is enough to decide some of them:
  //
  //   (a) the owner IS a TypeScript lib interface (`HTMLElement`, `Element`, `Node`, `WeakMap`,
  //       `Date`, `Event`, `KeyboardEvent`, ...) and the target leaf is a MEMBER OF IT
  //       (own or inherited through `extends`). The declaration is in the language library;
  //       no project symbol can own it. `HTMLElement.contains` is `Node.contains` via
  //       `HTMLElement extends Element extends Node`.
  //   (b) the owner NAME is imported by the row's OWN file from an external package
  //       (`Dayjs`, `TinyColor`, `ShallowRef`, ...). The owner type is external, so its
  //       member is too.
  // Both write `declared-external` + proof and clear the withdrawal policy. An owner that is
  // neither (a project type whose member lookup failed) stays withdrawn — the member-owner
  // pass's own answer.
  try {
    const ownerRows = rawDb
      .prepare(
        `SELECT r.id AS id, r.target_external AS leaf, r.metadata AS metadata, sf.relative_path AS srcPath
           FROM brain_relationship r
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_file   sf ON sf.id = ss.file_id
          WHERE r.project_id = ?
            AND lower(COALESCE(sf.language, '')) IN ('typescript','tsx','mts','cts')
            AND r.target_symbol_id IS NULL
            AND r.relationship_type IN ('calls','uses','instantiates','references')
            AND json_extract(r.metadata, '$.bindingPolicy') = 'withdrawn-owner-without-provable-member'`,
      )
      .all(projectId) as Array<{ id: string; leaf: string; metadata: string; srcPath: string }>
    const declareOwner = rawDb.prepare(
      `UPDATE brain_relationship
          SET metadata = json_set(
                json_remove(COALESCE(metadata, '{}'), '$.reasonCode'),
                '$.isExternalTarget', 1,
                '$.externalReason', ?,
                '$.externalProof', ?,
                '$.bindingPolicy', ?,
                '$.externalDisposition', 'typescript-external-receiver-disposition')
        WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
          AND json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = 'withdrawn-owner-without-provable-member'`,
    )
    for (const r of ownerRows) {
      let md: Record<string, any> = {}
      try { md = JSON.parse(String(r.metadata ?? "{}")) ?? {} } catch { md = {} }
      const owner = String(md.owner ?? "")
      const leaf = String(r.leaf ?? "")
      if (!owner || !leaf) continue
      const srcImports = importsByFile.get(String(r.srcPath)) ?? []
      const importedFrom = srcImports.find((f) => f.external && (f.local === owner || f.declared === owner))
      if (importedFrom) {
        const proof = `the member call's owner type '${owner}' is imported by this file from the external package '${importedFrom.spec}'; the member's declaration is outside the project`
        const res = declareOwner.run(TS_OWNER_EXTERNAL_IMPORT_REASON, proof, TS_EXTERNAL_RECEIVER_POLICY, String(r.id), projectId)
        if (Number((res as any)?.changes ?? 0) > 0) { out.ownerExternalImport++; out.declared++ }
        continue
      }
      // A project symbol of the same name is NOT treated as the owner here: the owner channel
      // already tried the project type and refused. Only a lib interface decides.
      const libMembers = typescriptLibInterfaceMembers(owner)
      if (libMembers && libMembers.has(leaf)) {
        const proof = `the member call's owner '${owner}' is a TypeScript standard-library interface and '${leaf}' is a member of it (own or inherited via extends); the declaration is in the language library, so no project symbol can own it`
        const res = declareOwner.run(TS_OWNER_LIB_INTERFACE_REASON, proof, TS_EXTERNAL_RECEIVER_POLICY, String(r.id), projectId)
        if (Number((res as any)?.changes ?? 0) > 0) { out.ownerLibInterface++; out.declared++ }
      }
    }
  } catch {
    // A store without the lib files or the metadata column declines cleanly.
  }

  // ── PROTOTYPE MEMBER OF A LOCALLY-ANNOTATED RECEIVER (TS-R-054) ──────────────────────────
  //
  // `const items: string[] = []` / `let excludes: HTMLElement[]` inside the enclosing symbol:
  // the receiver's type is written right there in the body's own annotation (`const IDENT: T`),
  // so a member call on it is a member of the lib type `T`. The parameter arm above handles a
  // PARAMETER annotation; this arm handles a LOCAL annotation. The rule is kept strict so a
  // shadowed or redeclared name cannot slip through:
  //   1. currently `withdrawn-unproven-receiver`, TS-family; callee exactly `IDENT.member` on
  //      one line; IDENT a plain identifier;
  //   2. the enclosing symbol's `parameters` do NOT declare IDENT (a parameter wins by lexical
  //      order and is the parameter arm's business, with its own type);
  //   3. the body has EXACTLY ONE `const|let|var IDENT: T` annotation and NO other declarator
  //      `const|let|var IDENT =` (a second, untyped redeclaration would make T stale);
  //   4. no nested parameter spelling `(IDENT:` / `, IDENT:` / `...IDENT:` elsewhere in the body;
  //   5. T is `string`/`String`, `X[]`/`Array<X>`/`ReadonlyArray<X>`/tuple, or a lib interface
  //      name (`HTMLElement`, `Date`, ...), and `member` is a method of that lib interface.
  // The file's own imports are irrelevant to the member's owner (the annotation types it).
  try {
    const sets = typescriptLibMemberSets()
    if (sets) {
      const localRows = rawDb
        .prepare(
          `SELECT r.id AS id, r.target_external AS leaf, r.metadata AS metadata,
                  ss.parameters AS params, ss.source_text AS body, sf.relative_path AS srcPath
             FROM brain_relationship r
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
             JOIN brain_file   sf ON sf.id = ss.file_id
            WHERE r.project_id = ?
              AND lower(COALESCE(sf.language, '')) IN ('typescript','tsx','mts','cts')
              AND r.target_symbol_id IS NULL
              AND r.relationship_type IN ('calls','uses','instantiates','references')
              AND json_extract(r.metadata, '$.bindingPolicy') = 'withdrawn-unproven-receiver'`,
        )
        .all(projectId) as Array<{ id: string; leaf: string; metadata: string; params: string | null; body: string | null; srcPath: string }>
      const declareLocal = rawDb.prepare(
        `UPDATE brain_relationship
            SET metadata = json_set(
                  json_remove(COALESCE(metadata, '{}'), '$.reasonCode'),
                  '$.isExternalTarget', 1,
                  '$.externalReason', ?,
                  '$.externalProof', ?,
                  '$.bindingPolicy', ?,
                  '$.externalDisposition', 'typescript-external-receiver-disposition')
          WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
            AND json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = 'withdrawn-unproven-receiver'`,
      )
      for (const r of localRows) {
        let md: Record<string, any> = {}
        try { md = JSON.parse(String(r.metadata ?? "{}")) ?? {} } catch { md = {} }
        const rawCallee = String(md.calleeExpression ?? "").trim()
        if (rawCallee !== rawCallee.split("\n")[0]!.trim()) continue
        const dot = rawCallee.indexOf(".")
        if (dot <= 0) continue
        const recv = rawCallee.slice(0, dot)
        const member = rawCallee.slice(dot + 1)
        if (String(r.leaf ?? "") !== member) continue
        let plain = recv.length > 0
        for (let i = 0; i < recv.length; i++) {
          const ch = recv.charCodeAt(i)
          const ok = (ch >= 97 && ch <= 122) || (ch >= 65 && ch <= 90) || (ch >= 48 && ch <= 57) || ch === 95 || ch === 36
          if (!ok || (i === 0 && ch >= 48 && ch <= 57)) { plain = false; break }
        }
        if (!plain) continue
        let params: Array<{ name?: string }> = []
        try { params = JSON.parse(String(r.params ?? "[]")) ?? [] } catch { params = [] }
        if (params.some((p) => p?.name === recv)) continue
        const body = String(r.body ?? "")
        if (!body) continue
        let annot: string | null = null
        let declCount = 0
        let otherDeclarator = false
        for (const kw of ["const ", "let ", "var "]) {
          let from = 0
          while (true) {
            const at = body.indexOf(kw + recv, from)
            if (at < 0) break
            const before = at === 0 ? " " : body[at - 1]!
            const after = body[at + kw.length + recv.length] ?? ""
            const boundary = before === " " || before === "\n" || before === "\t" || before === ";" || before === "{"
            if (boundary) {
              if (after === ":") {
                declCount++
                let i = at + kw.length + recv.length + 1
                while (i < body.length && (body[i] === " " || body[i] === "\t")) i++
                let ty = ""
                while (i < body.length) {
                  const c = body[i]!
                  if (c === "\n" || c === ";" || c === "=") break
                  ty += c
                  i++
                }
                if (annot === null) annot = ty.trim()
              } else {
                let k = at + kw.length + recv.length
                while (k < body.length && (body[k] === " " || body[k] === "\t")) k++
                if (body[k] === "=" || body[k] === "," || body[k] === ";") otherDeclarator = true
              }
            }
            from = at + kw.length
          }
        }
        if (declCount !== 1 || otherDeclarator || annot === null) continue
        if (body.includes(`(${recv}:`) || body.includes(`(${recv}?`) || body.includes(`, ${recv}:`) || body.includes(`, ${recv}?`) || body.includes(`...${recv}:`)) continue
        const ty = annot
        const isString = ty === "string" || ty === "String"
        const isArray = (ty.endsWith("[]") && ty.length > 2 && !ty.slice(0, -2).includes(" ")) || ty.startsWith("Array<") || ty.startsWith("ReadonlyArray<") || (ty.startsWith("[") && ty.endsWith("]"))
        const base = ty.replace(/<.*$/, "").replace(/\[\]$/, "").trim()
        const libSet = !isString && !isArray ? typescriptLibInterfaceMembers(base) : null
        const declaredBy = sets.byName.get(member)
        if (!declaredBy) continue
        const intf = isString
          ? (declaredBy.has("String") ? "String" : null)
          : isArray
            ? (declaredBy.has("Array") ? "Array" : declaredBy.has("ReadonlyArray") ? "ReadonlyArray" : null)
            : (libSet && libSet.has(member) ? base : null)
        if (!intf) continue
        const proof = `the call's receiver '${recv}' is a local annotated ${JSON.stringify(ty)} in the enclosing symbol; '${member}' is a ${intf} method declared by the TypeScript standard library, so no project declaration can be its target`
        const res = declareLocal.run(TS_LIB_MEMBER_RECEIVER_REASON, proof, TS_EXTERNAL_RECEIVER_POLICY, String(r.id), projectId)
        if (Number((res as any)?.changes ?? 0) > 0) out.libLocalReceiver++
      }
    }
  } catch {
    // A store without the lib files or the source text declines cleanly.
  }
  return out
}
