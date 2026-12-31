/**
 * JAVA-W5-L-001 — THE GATE'S MODEL OF THE STORE'S `applyJavaExternalDeclaration` PASS.
 *
 * `src/ast/java-external-declaration.ts` runs in the STORE after the resolution strategies: for an
 * unbound Java-source row it declares the row EXTERNAL when the row's own evidence proves the
 * target names a dependency — an import path outside the project's package/type space
 * (`java-import-path-outside-project`), or a primitive type keyword
 * (`java-primitive-type-keyword`) — and records a by-design refusal for the keyword receivers
 * (`super` / `this` / `X.super`) and anonymous-class containers.
 *
 * The gate had NO model of that pass, so the rows production holds `target_basis='external'` read
 * `unresolved` here. Measured on the wave-4 arm: 41,639 unresolved `references` (all dotted
 * `import_declaration_mention` paths) and 5,861 unresolved `imports` (dotted import paths) — the
 * single largest reported unresolved class.
 *
 * THIS MODULE MIRRORS THE STORE RULE, from the gate's OWN key space (never from the store's
 * rows): the guard is the same project package/type space the store derives from its symbols, and
 * the proof is the same "the target's own package is not one this project ships a class into".
 * It returns only the EXTERNAL verdict; the by-design refusals are not an external claim and are
 * left to their own accounting.
 */

/** JLS §3.9 reserved keywords that appear as an edge target (the store's by-design refusals). */
export const JAVA_STORE_KEYWORDS: ReadonlySet<string> = new Set(["super", "this"])

/** JLS §4.2 primitive types (the closed vocabulary the store uses). */
export const JAVA_STORE_PRIMITIVES: ReadonlySet<string> = new Set([
  "boolean", "byte", "char", "short", "int", "long", "float", "double", "void",
])

/** Symbol kinds that can be the OUTER of a nested declaration (the store's type-kind set). */
export const JAVA_STORE_TYPE_KINDS: ReadonlySet<string> = new Set([
  "class", "interface", "enum", "type", "annotation", "struct", "record", "trait",
])

/** Relationship-type spellings the store treats as IMPORT rows. */
export const JAVA_STORE_IMPORT_KINDS: ReadonlySet<string> = new Set([
  "import_declaration",
  "import_declaration_mention",
  "module_requires_mention",
  "single_type_import",
  "static_member_import",
  "type_on_demand_import",
  "module_requires",
])

/** Relationship-type spellings the store treats as TYPE-REF rows (primitive proof). */
export const JAVA_STORE_TYPE_REF_KINDS: ReadonlySet<string> = new Set([
  "cast_target", "class_literal", "instanceof_check",
])

export interface JavaStoreExternalPools {
  /** project symbols' name, qualified name and qualified leaf (the key-space guard). */
  names: Set<string>
  /** every project symbol's qualified-name package (`declaredPackages` in the store). */
  declaredPackages: Set<string>
  /** type-kind symbols' qualified names (the nested-declaration prefix test). */
  typeQualified: Set<string>
}

export function emptyJavaStoreExternalPools(): JavaStoreExternalPools {
  return { names: new Set(), declaredPackages: new Set(), typeQualified: new Set() }
}

/** Fold one symbol into the pools, mirroring the store's two SELECTs. */
export function addJavaStoreExternalSymbol(
  pools: JavaStoreExternalPools,
  symbol: { name: string; kind: string; qualifiedName: string },
): void {
  const name = String(symbol.name ?? "")
  const q = String(symbol.qualifiedName ?? "")
  if (name.length > 0) pools.names.add(name)
  if (q.length > 0) {
    pools.names.add(q)
    const dot = q.lastIndexOf(".")
    pools.names.add(dot >= 0 ? q.slice(dot + 1) : q)
    if (q.includes(".")) pools.declaredPackages.add(q.slice(0, dot))
    if (JAVA_STORE_TYPE_KINDS.has(String(symbol.kind ?? ""))) pools.typeQualified.add(q)
  }
}

const leafOf = (s: string): string => {
  const i = s.lastIndexOf(".")
  return i >= 0 ? s.slice(i + 1) : s
}

/**
 * THE PRECISE PROJECT TEST (mirrors `isJavaProjectDeclared` in the store): a target is PROJECT
 * code only if the project can actually DECLARE it — its OWN package is one the project ships a
 * class into, or a prefix of it is a project TYPE (a nested class). A namespace suffix
 * (`com.google.common.truth` under `com.google.common`) is a separate artifact, not ownership.
 */
export function javaStoreIsProjectDeclared(target: string, pools: JavaStoreExternalPools): boolean {
  const segs = target.split(".")
  if (segs.length < 2) return false
  if (pools.declaredPackages.has(segs.slice(0, -1).join("."))) return true
  for (let i = 2; i < segs.length; i++) {
    if (pools.typeQualified.has(segs.slice(0, i).join("."))) return true
  }
  return false
}

const isBareIdentifier = (s: string): boolean =>
  s.length > 0 && !s.includes(".") && !s.includes("/") && !s.includes(":") && !s.includes("@")

export interface JavaStoreExternalEdge {
  /** the gate's ontology label (`imports`, `references`, …) */
  label: string
  /** the analyzer's own `metadata.relationshipType`, when present (the store's `mrt`) */
  mrt: string | null
  /** the edge target as the gate read it */
  target: string
}

/**
 * The store's external verdict for ONE edge, or `null` when the store would NOT declare it
 * external. The key-space guard runs BEFORE any proof (a target or leaf the project declares is
 * never claimed), exactly as the store orders it; the by-design refusals are excluded so a
 * keyword receiver is not mis-reported as an external dependency.
 */
export function javaStoreExternalVerdict(
  edge: JavaStoreExternalEdge,
  pools: JavaStoreExternalPools | undefined,
): { outcome: "externalVerified" } | null {
  if (!pools) return null
  const target = String(edge.target ?? "").trim()
  if (target.length === 0) return null
  // GUARD 1 — the project key space, before any proof.
  if (pools.names.has(target) || pools.names.has(leafOf(target))) return null
  // BY-DESIGN 1 — an anonymous-class container is a refusal, not an external claim.
  if (edge.label === "contains" && target.startsWith("anonymous_")) return null
  // BY-DESIGN 2 — a reserved-keyword receiver is a refusal, not an external claim.
  if (JAVA_STORE_KEYWORDS.has(target) || (target.endsWith(".super") && !target.includes("/"))) return null
  const kind = edge.mrt != null && edge.mrt.length > 0 ? edge.mrt : edge.label
  // EXTERNAL 1 — a primitive type the grammar reserves, on a type-reference row.
  if (JAVA_STORE_PRIMITIVES.has(target) && JAVA_STORE_TYPE_REF_KINDS.has(kind)) {
    return { outcome: "externalVerified" }
  }
  // EXTERNAL 2 — an import path outside the project's own package/type space.
  if (JAVA_STORE_IMPORT_KINDS.has(kind) && !isBareIdentifier(target)) {
    if (javaStoreIsProjectDeclared(target, pools)) return null
    if (target.includes(".") || target.includes("/")) return { outcome: "externalVerified" }
  }
  return null
}


/**
 * IS THIS ROW A BY-DESIGN REFUSAL IN THE STORE? `applyJavaExternalDeclaration` writes a
 * `refused-` policy (not an external claim) for the reserved-keyword receivers (`super` / `this` /
 * `X.super`) and anonymous-class containers. The store's generated `target_basis` column reads
 * `unresolved` for them (it is computed from `isExternalTarget` alone), so the gate's `unresolved`
 * bucket is CONSISTENT with `target_basis` — a disclosure, not a bucket move.
 */
export function javaStoreByDesignRefusal(edge: JavaStoreExternalEdge): string | null {
  const target = String(edge.target ?? "").trim()
  if (target.length === 0) return null
  if (edge.label === "contains" && target.startsWith("anonymous_")) return "java-anonymous-class-container"
  if (JAVA_STORE_KEYWORDS.has(target) || (target.endsWith(".super") && !target.includes("/"))) return "java-reserved-keyword-receiver"
  return null
}
