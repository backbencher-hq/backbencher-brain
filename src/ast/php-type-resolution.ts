/** Char scan: drop a leading namespace separator (R1 — the family carries no regex). */
function stripLeadingBackslash(value: string): string {
  return value.charCodeAt(0) === 92 ? value.substring(1) : value
}

/**
 * The LEAF segment of a written PHP name — the part PHP treats as the declared name.
 *
 * `PhpMyAdmin\Database\Designer` -> `designer`; `App\Model\User` -> `user`;
 * `Designer` -> `designer`. A dot is accepted as a segment separator too, because a
 * stored target can be dotted as well as namespaced. Always lowercased: PHP class
 * names are case-insensitive, so `designer` and `Designer` are one declaration.
 */
function leafSegment(value: string): string {
  let leaf = value.toLowerCase()
  const bs = leaf.lastIndexOf("\\")
  if (bs >= 0) leaf = leaf.substring(bs + 1)
  const dot = leaf.lastIndexOf(".")
  if (dot >= 0) leaf = leaf.substring(dot + 1)
  return leaf.trim()
}

/** Bind written PHP class types by canonical namespace identity after name resolution. */
export interface PhpTypeResolutionResult {
  scanned: number
  changed: number
  /** `imports` rows bound by the leaf fallback (a subset of `changed`). */
  leafBound: number
  /** `imports` rows the leaf fallback declined — zero declarations, several, or a misaligned namespace. */
  leafRefused: number
  changedSourceIds: string[]
  changedTargetIds: string[]
}

export function reconcilePhpTypeTargets(rawDb: any, projectId: string): PhpTypeResolutionResult {
  const types = new Map<string, Array<{ id: string; file: string; kind: string }>>()
  for (const row of rawDb.prepare(`
    SELECT s.id, s.file_id, s.symbol_type, s.annotations
    FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
    WHERE s.project_id = ? AND f.language = 'php' AND s.symbol_type IN ('class','interface','trait','enum')
  `).all(projectId)) {
    let name: unknown
    try { name = JSON.parse(row.annotations ?? "{}").fqn } catch { continue }
    if (typeof name !== "string" || !name) continue
    const key = stripLeadingBackslash(name).toLowerCase()
    const list = types.get(key) ?? []
    list.push({ id: row.id, file: row.file_id, kind: row.symbol_type })
    types.set(key, list)
  }
  // ── THE LEAF INDEX, for `imports` ────────────────────────────────────────────
  //
  // A php `use` clause publishes the module as WRITTEN, and a class symbol is
  // spelled by its LEAF with the namespace in `metadata.fqn`. The identity
  // lookup above binds the rows whose written spelling equals a declared FQN
  // (measured: 7,596 of 13,025 phpmyadmin imports). What it cannot bind is a
  // SHORTENED spelling — `use Database\Designer;` inside namespace
  // `PhpMyAdmin\Controllers` resolves to `PhpMyAdmin\Database\Designer`, and the
  // written prefix is a SUFFIX of the declaration's FQN, not the whole of it.
  //
  // So declarations are also indexed by leaf, and an import binds on the leaf
  // only when BOTH hold:
  //   (1) exactly ONE declaration in the corpus carries that leaf, and
  //   (2) the written name is namespace-ALIGNED with it — equal to the declared
  //       FQN or ending at a segment boundary of it.
  //
  // (2) is not decoration. Leaf-uniqueness ALONE false-binds 58 phpmyadmin
  // imports: `use PhpMyAdmin\Export\Export` would bind to the only declared
  // `Export`, which is `PhpMyAdmin\Config\Settings\Export` — a different class.
  // A leaf that names several declarations, or one whose namespace the written
  // name does not align with, is REFUSED rather than guessed.
  //
  // SCOPED TO `imports` deliberately: a leaf fallback over every type reference
  // would re-open the ambiguity `cross-file-contains-refusal` closed, and a bare
  // name is already `resolveTargetStmt`'s job.
  const byLeaf = new Map<string, Array<{ id: string; file: string; kind: string; fqn: string }>>()
  for (const [identity, declarations] of types) {
    const leaf = leafSegment(identity)
    if (!leaf) continue
    const list = byLeaf.get(leaf) ?? []
    for (const d of declarations) list.push({ ...d, fqn: identity })
    byLeaf.set(leaf, list)
  }
  const sources = new Set<string>()
  const targets = new Set<string>()
  const stats: PhpTypeResolutionResult = { scanned: 0, changed: 0, leafBound: 0, leafRefused: 0, changedSourceIds: [], changedTargetIds: [] }
  const rows = rawDb.prepare(`
    SELECT r.id, r.metadata, r.relationship_type, r.target_symbol_id, r.is_cross_file,
      r.is_cross_language, r.bridge_mechanism, r.target_external,
      r.source_symbol_id, source.symbol_type AS source_kind, sf.id AS source_file
    FROM brain_relationship r LEFT JOIN brain_symbol source ON source.id = r.source_symbol_id
    LEFT JOIN brain_file sf ON sf.id = COALESCE(source.file_id, ? || ':' || r.source_external)
    WHERE r.project_id = ? AND r.metadata IS NOT NULL
      AND r.relationship_type IN ('extends','implements','mixes_in','instantiates','references','imports')
      AND (r.metadata LIKE '%"phpTypeReference":true%' OR r.relationship_type = 'imports')
  `).all(projectId, projectId)
  const update = rawDb.prepare(`
    UPDATE brain_relationship SET target_symbol_id = ?, is_cross_file = ?, is_cross_language = 0,
      bridge_mechanism = NULL, time_updated = strftime('%s','now') * 1000 WHERE id = ?
  `)
  rawDb.transaction(() => {
    for (const row of rows) {
      let metadata: Record<string, unknown>
      try { metadata = JSON.parse(row.metadata) } catch { continue }
      if (!metadata || metadata.phpSpecific !== true) continue
      const isImport = row.relationship_type === 'imports' && metadata.isImport === true
      if (metadata.phpTypeReference !== true && !isImport) continue
      stats.scanned++
      // A BOUND IMPORT IS NEVER RE-EVALUATED. This is what makes the pass
      // idempotent and what keeps a stronger strategy's answer from being
      // displaced by this weaker fallback.
      if (isImport && typeof row.target_symbol_id === "string" && row.target_symbol_id.length > 0) continue
      const identity = typeof metadata.targetIdentity === "string" ? metadata.targetIdentity : ""
      const declarations = types.get(identity)
      let candidate = metadata.lateStaticBinding !== true && declarations?.length === 1 ? declarations[0] : undefined
      if (isImport && !candidate) {
        const written = stripLeadingBackslash(identity || String(row.target_external ?? "")).toLowerCase()
        const matches = written ? byLeaf.get(leafSegment(written)) : undefined
        // The written spelling is a SUFFIX of the declared FQN, so alignment is tested
        // in that direction: `database\\designer` aligns with `phpmyadmin\\database\\designer`.
        const aligned = matches?.filter(c => written === c.fqn || c.fqn.endsWith("\\" + written)) ?? []
        if (aligned.length === 1) candidate = aligned[0]
        // Zero declarations, several declarations, or one that the written name's
        // namespace does not align with: leave the row unresolved and COUNT it, so
        // the refusal is visible rather than silent.
        else stats.leafRefused++
      }
      const validKind = candidate && !isImport && (
        row.relationship_type === 'instantiates' ? candidate.kind === 'class'
          : row.relationship_type === 'implements' ? candidate.kind === 'interface'
          : row.relationship_type === 'mixes_in' ? candidate.kind === 'trait'
          : row.relationship_type === 'extends' ? candidate.kind === row.source_kind
          : true
      )
      // An import binds ANY class-like declaration a PHP `use` can name — a class, an
      // interface, a trait or an enum. This first shipped as `candidate.kind === 'class'`
      // beside a comment that said "class-like declaration only", and the divergence was
      // not cosmetic: PHP `use RightSide\Contract;` / `use RightSide\Mix;` are ordinary
      // imports of an interface/trait, and the class-only test LEFT THEM UNBOUND
      // (measured on verify-php-type-identities: the `RightSide\Interface` and
      // `RightSide\Mix` import targets were NULL where the identity channel had bound
      // them before this leaf fallback existed). The kinds are the same set the symbol
      // scan above admits (`class,interface,trait,enum`), so an import can never bind to
      // a symbol kind the pass did not index.
      const importOk = candidate && isImport && (candidate.kind === 'class' || candidate.kind === 'interface' || candidate.kind === 'trait' || candidate.kind === 'enum')
      const selfHeritage = (row.relationship_type === 'extends' || row.relationship_type === 'implements') && candidate?.id === row.source_symbol_id
      const target = (isImport ? importOk : validKind) && !selfHeritage ? candidate : undefined
      const targetId = target?.id ?? null
      const crossFile = target && row.source_file && target.file !== row.source_file ? 1 : 0
      if (row.target_symbol_id === targetId && row.is_cross_file === crossFile && row.is_cross_language === 0 && row.bridge_mechanism === null) continue
      update.run(targetId, crossFile, row.id)
      if (targetId && isImport) stats.leafBound++
      if (row.source_symbol_id) sources.add(row.source_symbol_id)
      if (row.target_symbol_id) targets.add(row.target_symbol_id)
      if (targetId) targets.add(targetId)
      stats.changed++
    }
  })()
  stats.changedSourceIds = [...sources]
  stats.changedTargetIds = [...targets]
  return stats
}
