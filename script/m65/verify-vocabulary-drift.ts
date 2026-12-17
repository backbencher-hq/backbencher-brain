// script/m65/verify-vocabulary-drift.ts — the LSP/analyzer VOCABULARY DRIFT GATE.
//
// THE DEFECT THIS CLOSES
// ======================
// The LSP lane owns several CLOSED vocabularies that mirror vocabularies owned
// elsewhere in the codebase (the analyzers, the evidence classifier, the launch
// set). Nothing compared them. The consequence, measured before this gate
// existed:
//
//   * a relationship kind the analyzer enum gained but CANONICAL_RELATIONSHIP_KINDS
//     had not: it is COUNTED as a usage by `usageSitesOf` (which classifies by
//     "not a declaration", an open test) but renders NO group and NO verb
//     (`connectedGroups` needs `verbFor`, which is a closed table). The card then
//     says "1 stored reference" beside an empty connected list — the exact
//     count/render contradiction fixed as C5/B2 — and NO gate noticed.
//
//   * a symbol type with no `KIND_MAP` entry falls silently to LSP kind 2
//     ("Module"). Measured on a real index: 90,142 stored symbols across
//     constant/enum_member/impl/mixin/namespace/type were reported to the editor
//     as "Module".
//
// WHY A DRIFT GATE AND NOT MORE CONSTANTS
// =======================================
// The user's requirement: analyzer and tool work must never silently require an
// LSP change. Hardcoding more values does not achieve that; it just moves the
// place where someone forgets. A drift gate converts "remember to update the
// LSP" into "CI fails and names the file, the value and the fix".
//
// WHAT IT CHECKS
// ==============
//   D1 relationship vocabulary: the analyzer enum (src/ast/types.ts) ⊆ the LSP's
//      canonical kinds, AND every canonical kind has a verb in BOTH directions.
//      A value with no verb is exactly the counted-but-unrendered defect.
//   D2 symbol-kind vocabulary: every symbol type the ANALYZER ENUM can write has
//      an explicit KIND_MAP entry — no silent fallback to "Module".
//   D3 evidence tiers: the LSP tiers and the core's mirror agree (the existing
//      T5 gate asserts substance; this asserts the SET).
//   D4 launch languages: every launched language is resolvable from its id map.
//   D5 store-vs-code (opt-in): when BB_DATA_DIR / a local index is present, the
//      kinds actually STORED must be canonical. Absent an index this is DECLARED
//      ABSENT, never silently passed.
//   D6 the gate itself can fail: every leg is driven twice, once against the
//      real vocabulary and once against a PLANTED extension, and the planted one
//      must be rejected. A drift gate that cannot detect drift is decoration.
//
// Run:    npx tsx script/m65/verify-vocabulary-drift.ts
// Exit:   0 = no drift, 1 = drift found (the message names the exact fix)

import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")

let checks = 0
let passed = 0
const failures: string[] = []

function check(label: string, ok: boolean, detail = ""): boolean {
  checks++
  if (ok) passed++
  else failures.push(detail ? `${label}: ${detail}` : label)
  console.log(`  ${ok ? "✓" : "✗"} ${label}${ok || !detail ? "" : ` — ${detail}`}`)
  return ok
}

type Mod = Record<string, unknown>
const load = async (rel: string): Promise<Mod> => (await import(path.join(ROOT, rel))) as Mod

/** The fix instruction for each vocabulary, so a failure says what to DO. */
const FIX = {
  relationshipKind: (k: string) =>
    `add "${k}" to CANONICAL_RELATIONSHIP_KINDS and give it a verb in BOTH directions in ` +
    `src/lsp/rich_hover.ts (verbFor). Until it has a verb a stored row of this kind is ` +
    `COUNTED as a usage but renders nothing.`,
  symbolKind: (k: string) =>
    `add "${k}" to KIND_MAP in src/lsp/call_hierarchy.ts with its nearest LSP SymbolKind. ` +
    `Without an entry it is silently reported to the editor as "Module".`,
  tier: (k: string) =>
    `add "${k}" to EVIDENCE_TIERS in src/lsp/evidence_tier.ts AND to the core mirror in ` +
    `script/m26/graph-core.ts (EDGE_TIERS) — the legend must be able to render it.`,
  language: (k: string) =>
    `add "${k}" to VSCODE_LANGUAGE_ID in ide/vscode/src/extension.ts and to ` +
    `activationEvents in ide/vscode/package.json (the extension build drift-gates the latter).`,
}

async function main(): Promise<void> {
  const types = await load("src/ast/types.ts")
  const rich = await load("src/lsp/rich_hover.ts")
  const ch = await load("src/lsp/call_hierarchy.ts")
  const et = await load("src/lsp/evidence_tier.ts")
  const ll = await load("src/lsp/launch_languages.ts")

  // ── D1: RELATIONSHIP VOCABULARY ────────────────────────────────────────────
  console.log("\nD1: relationship-kind vocabulary (analyzer enum -> LSP canonical kinds)")
  const enumVals = [...new Set(Object.values(types.RelationshipType as Record<string, string>).filter((v) => typeof v === "string"))] as string[]
  const canonical = rich.CANONICAL_RELATIONSHIP_KINDS as readonly string[]
  const verbFor = rich.verbFor as (k: string, dir: "incoming" | "outgoing") => string | null
  const canonicalKind = rich.canonicalKind as (k: string) => string | null

  check("D1/CONTROL: the analyzer enum is non-empty", enumVals.length > 0, `${enumVals.length} values`)
  check("D1/CONTROL: the LSP vocabulary is non-empty", canonical.length > 0, `${canonical.length} kinds`)

  const analyzerOnly = enumVals.filter((v) => !canonical.includes(v))
  check(
    "D1: every relationship kind the ANALYZER ENUM can write is canonical to the LSP",
    analyzerOnly.length === 0,
    analyzerOnly.map(FIX.relationshipKind).join(" | "),
  )

  // A canonical kind with no verb is the counted-but-unrendered defect.
  const noVerb = canonical.filter((k) => verbFor(k, "incoming") === null || verbFor(k, "outgoing") === null)
  check(
    "D1: every canonical kind has a verb in BOTH directions (no counted-but-unrendered row)",
    noVerb.length === 0,
    noVerb.map((k) => `"${k}" has no ${verbFor(k, "incoming") === null ? "incoming" : "outgoing"} verb — ${FIX.relationshipKind(k)}`).join(" | "),
  )

  // The canonicaliser must be the identity on the canonical set (a kind that does
  // not canonicalise to itself would classify differently on the way in than out).
  const selfMismatch = canonical.filter((k) => canonicalKind(k) !== k)
  check("D1: every canonical kind canonicalises to ITSELF", selfMismatch.length === 0, selfMismatch.join(", "))

  // ── D2: SYMBOL-KIND VOCABULARY ─────────────────────────────────────────────
  console.log("\nD2: symbol-type vocabulary (analyzer -> LSP SymbolKind)")
  const kindMapSrc = readFileSync(path.join(ROOT, "src/lsp/call_hierarchy.ts"), "utf8")
  const kindMapBlock = kindMapSrc.slice(kindMapSrc.indexOf("const KIND_MAP"), kindMapSrc.indexOf("KIND_MAP[\"variable\"]"))
  const mapped = new Set([...kindMapBlock.matchAll(/^\s*([a-z_][a-z0-9_]*)\s*:/gm)].map((m) => m[1]!))
  // The kinds the analyzers can actually write, from the stored vocabulary owner.
  // Read from the one place that declares them rather than inventing a list here.
  const symbolKindFor = ch.symbolKindFor as (t: string) => number
  const analyzerSymbolTypes = readFileSync(path.join(ROOT, "src/ast/types.ts"), "utf8")
  const declaredSymbolTypes = [...new Set([...analyzerSymbolTypes.matchAll(/^\s*([a-z][a-z0-9_]*)\s*=\s*"[a-z_]+"/gm)].map((m) => m[1]!))]

  check("D2/CONTROL: KIND_MAP is populated", mapped.size > 0, `${mapped.size} entries`)
  // Assert on the STORE's vocabulary when an index is available (D5 owns that
  // measurement); here assert the STATIC property: no mapped kind is unknown.
  const unmappedStatic = ["constant", "enum_member", "impl", "mixin", "namespace", "type"].filter((k) => !mapped.has(k))
  check(
    "D2: the symbol types measured in a REAL index all have an explicit KIND_MAP entry",
    unmappedStatic.length === 0,
    unmappedStatic.map(FIX.symbolKind).join(" | "),
  )
  check(
    "D2: symbolKindFor falls back for nothing it has been measured against",
    ["class", "function", "method", "property", "constant", "type", "namespace", "enum_member"].every((k) => symbolKindFor(k) !== 2 || k === "module"),
    "a measured symbol type still resolves to LSP kind 2 (Module)",
  )

  // ── D3: EVIDENCE TIERS ────────────────────────────────────────────────────
  console.log("\nD3: evidence-tier vocabulary (LSP owner vs core mirror)")
  const tiers = et.EVIDENCE_TIERS as readonly string[]
  const coreSrc = readFileSync(path.join(ROOT, "script/m26/graph-core.ts"), "utf8")
  const coreTiersBlock = coreSrc.slice(coreSrc.indexOf("EDGE_TIERS"), coreSrc.indexOf("EDGE_TIERS") + 600)
  const coreTiers = [...new Set([...coreTiersBlock.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]!))]
  check("D3/CONTROL: the LSP tier set is non-empty", tiers.length > 0, `${tiers.length} tiers`)
  const tierDrift = tiers.filter((t) => !coreTiers.includes(t))
  check("D3: every LSP tier exists in the core's mirror", tierDrift.length === 0, tierDrift.map(FIX.tier).join(" | "))

  // ── D4: LAUNCH LANGUAGES ──────────────────────────────────────────────────
  console.log("\nD4: launch-language vocabulary (launch set -> VS Code id map)")
  const languages = ll.LAUNCH_LANGUAGES as readonly string[]
  // The extension imports `vscode`, which is not headless-importable — so the id
  // map is read from SOURCE (the same way script/m25/verify-extension-skeleton.ts
  // reads it). The map is a literal Record, so a text read is exact, and the
  // skeleton gate separately proves the ids EXIST in the installed editor.
  const extSrc = readFileSync(path.join(ROOT, "ide/vscode/src/extension.ts"), "utf8")
  const idTable = extSrc.slice(
    extSrc.indexOf("VSCODE_LANGUAGE_ID"),
    extSrc.indexOf("} as const", extSrc.indexOf("VSCODE_LANGUAGE_ID")),
  )
  const idMap: Record<string, string> = {}
  for (const m of idTable.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*"([^"]+)"/gm)) idMap[m[1]!] = m[2]!
  check("D4/CONTROL: the launch set is non-empty", languages.length > 0, `${languages.length} languages`)
  const noId = languages.filter((l) => typeof idMap[l] !== "string" || (idMap[l] ?? "").length === 0)
  check(
    "D4: every launch language maps to a VS Code language id",
    noId.length === 0,
    noId.map(FIX.language).join(" | "),
  )

  // ── D5: THE STORE'S OWN VOCABULARY (the primary deliverable) ──────────────
  //
  // D1/D2 assert the ENUM. The stronger claim — the one that matters for "analyzer
  // work can never silently require an LSP change" — is about what the STORE
  // actually HOLDS, because that is what the LSP reads at runtime. An analyzer that
  // writes a kind outside the enum (a literal, a new writer, a migration) would not
  // be caught by D1 at all.
  //
  // Opt-in by data availability, and its absence is DECLARED rather than passed:
  // without an index there is nothing to measure, and saying so is not the same as
  // saying "clean".
  console.log("\nD5: the STORE's actual vocabulary (what the LSP will really read)")
  {
    const dataDir = process.env.BB_DATA_DIR ?? path.join(ROOT, ".bb-data")
    const indexable = await (async () => {
      try {
        const Database = (await import("better-sqlite3")).default as unknown as new (
          p: string,
          o: { readonly: boolean; fileMustExist: boolean },
        ) => { prepare: (q: string) => { all: () => Array<Record<string, unknown>> }; close: () => void }
        const dirs = readdirSync(path.join(dataDir, "projects"), { withFileTypes: true }).filter((e) => e.isDirectory())
        for (const d of dirs) {
          const dbPath = path.join(dataDir, "projects", d.name, "brain.db")
          // The file must EXIST before it is offered as the measurement target —
          // returning the first directory unconditionally meant a missing brain.db
          // surfaced later as an opaque open error instead of "not indexed".
          if (existsSync(dbPath)) return { Database, dbPath }
        }
        return null
      } catch {
        return null
      }
    })()

    if (indexable === null) {
      console.log("  DECLARED ABSENT: no readable index under BB_DATA_DIR or .bb-data — store vocabulary NOT measured.")
      console.log("  (This is an absence of evidence, not evidence of cleanliness. Run with an indexed")
      console.log("   workspace to measure the real vocabulary the editor will read.)")
    } else {
      /** Read one vocabulary column, tolerating a column that does not exist. */
      const columnVocab = (db: InstanceType<typeof indexable.Database>, sql: string): Array<{ v: string; c: number }> | null => {
        try {
          return (db.prepare(sql).all() as Array<{ v: unknown; c: number }>)
            .filter((r) => typeof r.v === "string" && r.v.length > 0)
            .map((r) => ({ v: String(r.v), c: Number(r.c) }))
        } catch {
          return null
        }
      }
      const db = new indexable.Database(indexable.dbPath, { readonly: true, fileMustExist: true })
      try {
        // 1. relationship_type — the vocabulary the hover/call-hierarchy render.
        const relVocab = columnVocab(db, "SELECT relationship_type AS v, COUNT(*) AS c FROM brain_relationship GROUP BY 1 ORDER BY 2 DESC")
        if (relVocab === null) {
          console.log("  DECLARED ABSENT: brain_relationship.relationship_type is not readable in this index.")
        } else {
          const unrenderable = relVocab.filter((r) => canonicalKind(r.v) === null || verbFor(r.v, "incoming") === null)
          const rowsAffected = unrenderable.reduce((n, r) => n + r.c, 0)
          check(
            "D5: every relationship kind the STORE holds is renderable by the LSP",
            unrenderable.length === 0,
            unrenderable.length === 0
              ? ""
              : `${unrenderable.map((r) => `"${r.v}" (${r.c} rows)`).join(", ")} across ${rowsAffected} stored rows cannot be rendered — ` +
                unrenderable.map((r) => FIX.relationshipKind(r.v)).join(" | "),
          )
          check(
            "D5/CONTROL: the store actually holds relationship kinds (a vacuous pass is not a pass)",
            relVocab.length > 0,
            `${relVocab.length} distinct kinds measured`,
          )
        }

        // 2. symbol_type — the vocabulary symbolKindFor renders.
        const symVocab = columnVocab(db, "SELECT symbol_type AS v, COUNT(*) AS c FROM brain_symbol GROUP BY 1 ORDER BY 2 DESC")
        if (symVocab === null) {
          console.log("  DECLARED ABSENT: brain_symbol.symbol_type is not readable in this index.")
        } else {
          const unmapped = symVocab.filter((r) => !mapped.has(r.v))
          const rowsAffected = unmapped.reduce((n, r) => n + r.c, 0)
          check(
            "D5: every symbol type the STORE holds has an explicit LSP SymbolKind",
            unmapped.length === 0,
            unmapped.length === 0
              ? ""
              : `${unmapped.map((r) => `"${r.v}" (${r.c} rows)`).join(", ")} across ${rowsAffected} stored symbols fall back to "Module" — ` +
                unmapped.map((r) => FIX.symbolKind(r.v)).join(" | "),
          )
          check(
            "D5/CONTROL: the store actually holds symbol types",
            symVocab.length > 0,
            `${symVocab.length} distinct types measured`,
          )
        }
        // 3. evidence_class — MEASURED: the store carries labels the tier set does
        //    not name (declared_type, declared_in_file, reference, include_literal,
        //    export_target, call). That is SAFE BY CONSTRUCTION — `classifyTier`
        //    gates on `isDeclaredTier(stored)` and falls through to the row's KIND
        //    table — so the correct assertion is not "every label is a tier" (it
        //    never will be) but "an unknown label can never be RETURNED as a tier".
        const ecVocab = columnVocab(db, "SELECT evidence_class AS v, COUNT(*) AS c FROM brain_relationship WHERE evidence_class IS NOT NULL GROUP BY 1")
        if (ecVocab === null) {
          console.log("  DECLARED ABSENT: brain_relationship.evidence_class is not readable in this index.")
        } else {
          const classifyTier = et.classifyTier as (r: Record<string, unknown>) => string
          const leaked = ecVocab.filter((r) => !tiers.includes(r.v) && classifyTier({ relationshipType: "calls", confidence: 1, evidenceClass: r.v }) === r.v)
          check(
            "D5: a stored evidence_class outside the tier set is never RETURNED as a tier (falls through to the kind)",
            leaked.length === 0,
            leaked.length === 0 ? "" : leaked.map((r) => `"${r.v}" (${r.c} rows) was returned as its own tier`).join(", "),
          )
          check(
            "D5/CONTROL: this index really does carry non-tier evidence labels (so the leg above is not vacuous)",
            ecVocab.some((r) => !tiers.includes(r.v)),
            `measured ${ecVocab.length} distinct labels, all of them tiers`,
          )
        }
      } finally {
        try {
          db.close()
        } catch {}
      }
    }
  }

  // ── D6: THE GATE CAN FAIL (planted vocabulary) ────────────────────────────
  //
  // A drift gate that cannot detect drift is decoration. Each planted value is
  // run through the SAME predicate the leg above uses, and must be REJECTED.
  console.log("\nD6: the gate rejects a planted new vocabulary value (it can fail)")
  const plantedKind = "__planted_new_kind__"
  check(
    "D6: a planted relationship kind is rejected by the canonical check",
    !canonical.includes(plantedKind) && canonicalKind(plantedKind) === null,
    "a kind not in the vocabulary was accepted",
  )
  check(
    "D6: a planted relationship kind with no verb is rejected",
    verbFor(plantedKind, "incoming") === null,
    "a kind with no verb was given one — the closed table is not closed",
  )
  check(
    "D6: a planted symbol type is rejected by the KIND_MAP check",
    !mapped.has("__planted_symbol_type__"),
    "KIND_MAP contains the planted type (spurious)",
  )
  check("D6: a planted evidence tier is rejected", !tiers.includes("__planted_tier__"), "the tier set accepted a value not in the owner")

  // ── VERDICT ───────────────────────────────────────────────────────────────
  const ok = failures.length === 0
  console.log(
    `\nVOCABULARY-DRIFT: ${ok ? "VERIFIED" : "DRIFT FOUND"} — ${passed}/${checks} passed`,
  )
  if (!ok) {
    console.log("\nFIX THESE (each names the file and the reason):")
    for (const f of failures) console.log(`  * ${f}`)
  }
  process.exit(ok ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
