/**
 * MEMBER-CALL NAME-ONLY REFUSAL — a call through a receiver whose type nothing established must
 * NOT be presented as a resolved edge.
 *
 * ## The defect
 *
 * Java's `list.add(x)`, `collection.get(i)`, `o.getName()` and Python's `dict.get()`, `x.items()`
 * are members of a RECEIVER, and Java/Python resolve them against the receiver's RUNTIME/static
 * type, which neither analyzer computes for an arbitrary parameter or local. The name-resolution
 * arms then bind the leaf to whichever project declaration carries that name —
 * `r2-bare-name-same-file` (same-file preference) or `r2-bare-name` / `i13-ranked` /
 * `r1-qualified-name` across the project. On a project that declares `get`, `add` or `getName`,
 * the store then asserts an edge from `list.add(x)` to an unrelated class's `add` — the exact
 * "name-only binding reported as resolved" class the owner showed in review.
 *
 * ## The rule
 *
 * For a Python or Java `calls` row whose callee carries a receiver chain (Java
 * `metadata.javaCallExpression` has a dot; Python `metadata.qualified` has a dot) and whose
 * binding came from a NAME arm (never from an import, an owner, or a structural proof), and whose
 * receiver is NOT a proven type (no `owner`/`ownerEvidence`, no `receiverType`, no
 * `bindingBasis` in the import/static/owner families):
 *
 *   DOWNGRADE the binding to a candidate (do NOT delete it):
 *     metadata.bindingBasis = 'name-only'
 *     metadata.bindingPolicy = 'name-only-member-call'
 *     metadata.reasonCode = 'the-receiver-type-is-unknown-so-the-callee-cannot-be-resolved-by-its-bare-name'
 *     confidence = MIN(confidence, 0.5)
 *     metadata.evidenceClass = 'inferred'
 *     metadata.nameOnlyCandidate = true
 *   target_symbol_id is KEPT so the candidate is still visible and re-resolvable, but every read
 *   surface renders it `inferred` through `classifyTier` and `bb_graph` publishes the basis/claim.
 *
 * The row is NOT unbound: `bb_impact` and `bb_graph` can then show both the candidate and the
 * unresolved fact (see the impact unresolved-incoming declaration), and a later pass with real
 * receiver evidence can upgrade it.
 *
 * The languages are declared on the input because the evidence keys differ:
 *   java   `metadata.javaCallExpression` (e.g. `list.add`, `a.copy.add`)
 *   python `metadata.qualified`        (e.g. `x.get`, `self.items`)
 */
export const MEMBER_NAME_ONLY_POLICY = "name-only-member-call"
export const MEMBER_NAME_ONLY_REASON =
  "the-receiver-type-is-unknown-so-the-callee-cannot-be-resolved-by-its-bare-name"
export const MEMBER_NAME_ONLY_BASIS = "name-only"

/** Name arms whose whole evidence is "a declaration carries this leaf name". */
const NAME_ARMS = new Set([
  "r2-bare-name-same-file",
  "r2-bare-name",
  "i13-ranked",
  "r1-qualified-name",
  "r2-bare-name-project",
  "r3-suffix-global",
  "r3-suffix-own",
  "declaring-type-unique-ancestor",
])

/** Basis values that DO prove a receiver or an owner — never downgraded here. */
const PROVEN_BASIS = [
  "owner-member",
  "import-namespace",
  "import-default-member",
  "import-require-member",
  "import-alias",
  "import-binding",
  "static-receiver-type",
  "java-static-receiver",
  "receiver-type",
  "structural-declared-both-ends",
  "contains-structural",
  "contains-eager",
]

export interface MemberNameOnlyRefusalResult {
  scanned: number
  downgraded: number
  byLanguage: Record<string, number>
  skippedProven: number
  skippedNoReceiver: number
}

/**
 * Downgrade name-bound member calls whose receiver type is unknown to `name-only` candidates.
 * Idempotent: a row already carrying the policy or basis `name-only` is not counted again.
 */
export function applyMemberCallNameOnlyRefusal(
  rawDb: any,
  projectId: string,
  languages: readonly string[] = ["java", "python", "rust"],
): MemberNameOnlyRefusalResult {
  const out: MemberNameOnlyRefusalResult = {
    scanned: 0,
    downgraded: 0,
    byLanguage: {},
    skippedProven: 0,
    skippedNoReceiver: 0,
  }
  const langSet = new Set(languages.map((l) => l.toLowerCase()))
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.confidence AS confidence, r.metadata AS md,
              sf.language AS lang,
              ts.file_id AS tfile, ts.name AS tname
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NOT NULL
          AND lower(COALESCE(sf.language, '')) IN (${languages.map(() => "?").join(",")})`,
    )
    .all(projectId, ...languages) as Array<{
    id: string
    confidence: number | null
    md: string | null
    lang: string
    tfile: string
    tname: string
  }>

  // A BOUND ROW MUST NOT CARRY A DISPOSITION POLICY (`bindingPolicy` is the refusal channel).
  // The name-only state is the DECLARED `name-only` binding-basis channel the read side already
  // knows (`evidence_tier.ts` floors it to `inferred`), plus the explicit `nameOnlyCandidate`
  // flag and the arm it came from. Writing `bindingPolicy` here would trip `clearPolicyOnBoundRows`
  // and lose the marker; `bindingBasis` survives.
  const update = rawDb.prepare(
    `UPDATE brain_relationship
        SET confidence = CASE WHEN confidence IS NULL OR confidence > 0.5 THEN 0.5 ELSE confidence END,
            metadata = json_set(
              COALESCE(metadata, '{}'),
              '$.bindingBasis', '${MEMBER_NAME_ONLY_BASIS}',
              '$.nameOnlyCandidate', 1,
              '$.nameOnlyArm', COALESCE(json_extract(COALESCE(metadata, '{}'), '$.bindingBasis'), ''),
              '$.nameOnlyReason', '${MEMBER_NAME_ONLY_REASON}',
              '$.evidenceClass', 'inferred')
      WHERE id = ? AND project_id = ?`,
  )

  for (const r of rows) {
    out.scanned++
    let md: Record<string, any>
    try {
      md = r.md ? (JSON.parse(r.md) as Record<string, any>) : {}
    } catch {
      continue
    }
    if (!langSet.has(String(r.lang).toLowerCase())) continue
    if (md.nameOnlyCandidate === true || md.bindingBasis === MEMBER_NAME_ONLY_BASIS) continue
    const basis = typeof md.bindingBasis === "string" ? md.bindingBasis : ""
    // Proven bindings are never downgraded.
    if (PROVEN_BASIS.includes(basis) || basis.startsWith("import-") || basis.startsWith("structural-")) {
      out.skippedProven++
      continue
    }
    if (!NAME_ARMS.has(basis)) {
      // Not a name arm at all (null, unknown): a receiver whose type is unknown and no arm is
      // recorded is still a name-only claim if it has a receiver; treat as name arm only when
      // the row has a receiver chain.
    }
    // Receiver chain: Java records it in `javaCallExpression`; Python in `qualified`.
    const callee = String(md.javaCallExpression ?? md.qualified ?? "")
    const dot = callee.lastIndexOf(".")
    if (dot <= 0) {
      out.skippedNoReceiver++
      continue
    }
    // A receiver whose type IS proven is left alone.
    if (
      typeof md.owner === "string" && md.owner.length > 0 ||
      typeof md.receiverType === "string" && md.receiverType.length > 0 ||
      typeof md.ownerIdentity === "string" && md.ownerIdentity.length > 0
    ) {
      out.skippedProven++
      continue
    }
    const info = update.run(r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) {
      out.downgraded++
      const k = String(r.lang).toLowerCase()
      out.byLanguage[k] = (out.byLanguage[k] ?? 0) + 1
    }
  }
  return out
}
