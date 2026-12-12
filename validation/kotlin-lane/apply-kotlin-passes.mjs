// Apply the two Kotlin passes to the lane store WITHOUT a full re-index.
//
// The passes are post-processing arms: they read the store and write metadata only, so running them
// directly reproduces the result the pipeline produces at its own call sites without paying ~200 s
// per re-index attempt. The pipeline call sites are what SHIPS; this script is how the numbers in
// KOTLIN-GAP-CLASSIFICATION.md are reproduced on a store that is already built.
//
// Usage: npx tsx validation/kotlin-lane/apply-kotlin-passes.mjs
import { createRequire } from "node:module"
const require = createRequire(import.meta.url)
const Database = require("better-sqlite3")
const { applyKotlinAnonymousContainerRefusal } = await import("../../src/ast/kotlin-anonymous-container-refusal.ts")
const { applyKotlinExternalDeclaration } = await import("../../src/ast/kotlin-external-declaration.ts")

const DB =
  process.env.KT_DB ??
  ".tmp-un3/kotlin/projects/a2e32d4ed2e5c742f38952967c3feb7ca4803a3b/brain.db"
const PROJ = "a2e32d4ed2e5c742f38952967c3feb7ca4803a3b"

const db = new Database(DB)
db.pragma("journal_mode = WAL")
// ORDER IS THE PIPELINE'S ORDER: the anonymous-container refusal first, so the external arm never
// sees a `contains` row whose target is an unpublished object literal.
const a = applyKotlinAnonymousContainerRefusal(db, PROJ)
console.log("anonymous-container:", JSON.stringify(a))
const b = applyKotlinExternalDeclaration(db, PROJ)
console.log("external-declaration:", JSON.stringify(b))
db.close()
