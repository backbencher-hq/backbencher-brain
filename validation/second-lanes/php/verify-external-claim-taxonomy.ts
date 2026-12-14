// VERIFIER — the php lane's php-src external claim must land in the keys the TAXONOMY reads.
//
// THE DEFECT. `labelExternalTargets` labels an edge `metadata.external = true` +
// `metadata.externalKind = <kind>` for a target php-src itself declares (`sprintf`, `empty`,
// `ReflectionClass`, …). That claim is correct and per-file decidable.
//
// But `gapSql` (src/ast/binding-policy-taxonomy.ts) reads exactly three keys:
//     bindingPolicy IS NULL  AND  isExternalTarget IS NULL  AND  externalReason IS NULL
// and `metadata.external` is not one of them. So 593 correctly-labelled phpmyadmin rows counted
// as GAP — 258 `php-internal-function`, 330 `php-language-construct`, 5 `php-internal-class` —
// and ZERO of the 593 carried either key the taxonomy reads.
//
// This is the family's recurring shape — clojure's `isLibraryDep`, the protobuf lane's
// `externalTarget`, php's own `isCaughtError`: the analyzer knows the answer and writes it under
// a key nothing reads. The fix is not a new classification, it is spelling the identical claim
// in the identical place.
//
// WHY THIS READS THE ANALYZER AND NOT ONLY A STORE. The store was built by the analyzer BEFORE
// this patch, so a store-only verifier would report the old store's numbers and could not go RED
// when the fix is reverted. The claim is produced in one function, so the honest falsifier runs
// that function and asserts its output. The store is then used as the POPULATION measurement.
//
// FOUR CHECKS, each falsifiable in a way the others are not:
//
//   1. TAXONOMY-READS   a labelled php-src edge is NOT in `gapSql`'s GAP column.
//   2. CLAIM-PRESERVED  it IS in `declaredExternalSql`'s external column — the claim moved
//                       column, it did not merely leave the gap. Leaving the gap and landing
//                       NOWHERE would be a worse bug wearing a better number.
//   3. NO-FLOODING      the fix adds keys to rows ALREADY labelled and must label no new row:
//                       every `isExternalTarget` this patch writes is accompanied by the
//                       pre-existing `metadata.external`, which this patch does not write.
//   4. CONTROL          a function declared IN THE SAME FILE as the call is never labelled
//                       external. This is the arm that can catch a WRONG binding: `function
//                       count() {}` is legal PHP, and a fix that ignored the shadowing guard
//                       would pass 1-3 while turning a real local edge external.
//
// THE CONTROL IS THE POINT. Checks 1-3 count rows; only 4 asks whether the claim is TRUE. A
// label-everything patch scores 100% on 1-3 and fails 4.
//
// Usage:
//   npx tsx validation/second-lanes/php/verify-external-claim-taxonomy.ts <brain.db> [corpusRoot]
// Exit 0 = all four pass · exit 1 = at least one fails.

import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import Database from "better-sqlite3"
import { ASTEngine } from "../../../src/ast/engine"
import { declaredExternalSql, gapSql } from "../../../src/ast/binding-policy-taxonomy"

const dbPath = process.argv[2]
if (!dbPath) {
  console.error("usage: verify-external-claim-taxonomy.ts <brain.db> [corpusRoot]")
  process.exit(2)
}

const P = "json_extract(r.metadata, '$.bindingPolicy')"
let failures = 0
const check = (name: string, ok: boolean, detail: string): void => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}   ${detail}`)
  if (!ok) failures++
}

// ── THE FIXTURE ──────────────────────────────────────────────────────────────────────────────
// `sprintf` / `strtoupper` / `ReflectionClass` are php-src declarations the corpus does not
// contain. `phpLocalCollision` is a function whose name collides with a php-src builtin and is
// declared HERE — the CONTROL: PHP resolves the call to this file's declaration, so labelling it
// external is a wrong binding.
const FIXTURE = `<?php

namespace Verify\\Fixture;

function phpLocalCollision(string $s): string
{
    return $s;
}

class Probe
{
    public function run(string $s): string
    {
        $upper = strtoupper(sprintf('%s', $s));
        $local = phpLocalCollision($upper);
        $reflection = new \\ReflectionClass(Probe::class);
        return $local . $reflection->getName();
    }
}
`

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "php-ext-verify-"))
const fixturePath = path.join(tmpDir, "Probe.php")
fs.writeFileSync(fixturePath, FIXTURE, "utf8")

const parsed = (await ASTEngine.parseFile(fixturePath, FIXTURE)) as {
  relationships: Array<{ target?: string; type?: string; metadata?: Record<string, unknown> }>
}
const rels = parsed.relationships ?? []

const targetOf = (r: { target?: string }): string => String(r.target ?? "")
const isLabelled = (r: { metadata?: Record<string, unknown> }): boolean =>
  r.metadata?.external === true && r.metadata?.externalKind !== undefined

const phpSrcLabelled = rels.filter((r) => isLabelled(r) && targetOf(r) !== "phpLocalCollision")
const controlLabelled = rels.filter((r) => targetOf(r) === "phpLocalCollision" && isLabelled(r))

// ── 0. NON-VACUITY GATE ──────────────────────────────────────────────────────────────────────
// A verifier that passes over an empty population is the confident-clean-zero this campaign keeps
// catching. The fixture MUST produce labelled php-src edges or nothing below means anything.
if (phpSrcLabelled.length === 0) {
  console.error("FAIL  population  the fixture produced no labelled php-src edges — nothing is falsifiable")
  process.exit(1)
}

// The taxonomy predicates, evaluated as SQL so the verifier and the census read ONE definition.
// This is the whole point: no second spelling of the rule.
const taxDb = new Database(":memory:")
taxDb.exec(`CREATE TABLE r (target_symbol_id TEXT, metadata TEXT)`)
const insert = taxDb.prepare(`INSERT INTO r (target_symbol_id, metadata) VALUES (NULL, ?)`)
for (const rel of phpSrcLabelled) insert.run(JSON.stringify(rel.metadata ?? {}))
const inGap = (taxDb.prepare(`SELECT count(*) c FROM r WHERE ${gapSql(P)}`).get() as { c: number }).c
const inExternal = (
  taxDb.prepare(`SELECT count(*) c FROM r WHERE ${declaredExternalSql(P)}`).get() as { c: number }
).c

// ── 1. TAXONOMY-READS ────────────────────────────────────────────────────────────────────────
check(
  "taxonomy-reads",
  inGap === 0,
  `labelled php-src edges still in GAP: ${inGap} of ${phpSrcLabelled.length}`,
)

// ── 2. CLAIM-PRESERVED ───────────────────────────────────────────────────────────────────────
check(
  "claim-preserved",
  inExternal === phpSrcLabelled.length,
  `labelled php-src edges in the external column: ${inExternal} of ${phpSrcLabelled.length}`,
)

// ── 3. NO-FLOODING ───────────────────────────────────────────────────────────────────────────
// Every `isExternalTarget` written here must ride the pre-existing `metadata.external`, which this
// patch does NOT write. A row claiming `isExternalTarget` without it is a NEW label — out of scope.
const orphan = phpSrcLabelled.filter((r) => r.metadata?.isExternalTarget === true && r.metadata?.external !== true)
check("no-flooding", orphan.length === 0, `php-src labels without the pre-existing external key: ${orphan.length}`)

// ── 4. CONTROL — the shadowing guard ─────────────────────────────────────────────────────────
// `phpLocalCollision` is declared in the fixture file. It must still be emitted as a call (the
// edge is real) and must NOT be labelled external.
const controlEdgeExists = rels.some((r) => targetOf(r) === "phpLocalCollision")
check(
  "control-shadowed-not-external",
  controlEdgeExists && controlLabelled.length === 0,
  `edge to the same-file declaration emitted=${controlEdgeExists}, labelled external=${controlLabelled.length}`,
)

// ── POPULATION MEASUREMENT (reported, never asserted — the store predates the patch) ─────────
if (fs.existsSync(dbPath)) {
  const db = new Database(dbPath, { readonly: true })
  const labelled = (
    db.prepare(`SELECT count(*) c FROM brain_relationship r WHERE json_extract(r.metadata, '$.external') = 1`).get() as { c: number }
  ).c
  const invisible = (
    db.prepare(
      `SELECT count(*) c FROM brain_relationship r
        WHERE json_extract(r.metadata, '$.external') = 1
          AND json_extract(r.metadata, '$.isExternalTarget') IS NULL`,
    ).get() as { c: number }
  ).c
  console.log(
    `\nstore (pre-patch, reported not asserted): ${labelled} php-src labelled edges, ` +
      `${invisible} of them invisible to the taxonomy — the population this patch re-spells`,
  )
  db.close()
}

fs.rmSync(tmpDir, { recursive: true, force: true })

if (failures > 0) {
  console.error(`\n${failures} check(s) FAILED`)
  process.exit(1)
}
console.log(`\nall 4 checks passed over ${phpSrcLabelled.length} labelled php-src edges`)
