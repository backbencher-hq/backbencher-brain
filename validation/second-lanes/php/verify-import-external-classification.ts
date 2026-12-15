// FALSIFIER for php `brain_import.is_external`.
//
// THE FACT: every php `brain_import` row carried `is_external = 1` — 13,030 of 13,030 on the live
// store, zero carrying 0. The r1 reachability gate builds `importsByFile` from
// `brain_import WHERE is_external = 0` and SKIPS `is_external = 1`, so with php's filter total the
// gate saw an EMPTY import list for every php file, never found reachability, and withdrew every
// row it scanned (php's criterion-4 oracle: 7,089 wrong of 9,204 decided, all
// withdrawn-by-this-gate).
//
// THE CAUSE, pinned here in SOURCE PRE-IMAGE form so a revert makes the check fail rather than
// silently pass: `real-php-analyzer.ts`'s `emitUseClause` published NO `isExternal` on its
// `ImportInfo`, so the worker projection fell through to its js/ts shape rule
// (`!module.startsWith(".") && !module.startsWith("/")`) — and a PHP namespace path never starts
// with `.` or `/`.
//
// THREE NON-VACUOUS CHECKS, against a STORE COPY built by the real pipeline
// (`indexProjectParallel`, worker pool included) on a fixture project — never the live store:
//
//   A  IN-CORPUS   `use Project\Support\Str;` where the project declares it (composer PSR-4 root)
//                  is stored `is_external = 0`. Below N rows the check is VACUOUS and fails.
//   B  CONTROL     a genuine vendor import (`PHPUnit\...`, `Psr\...`) REMAINS `is_external = 1`.
//                  This is the check that makes a blanket flip of the column fail.
//   C  NO CRASH    a php file with NO namespace indexes without error and its imports still land.
//
//   bun validation/second-lanes/php/verify-import-external-classification.ts
//
// exit 0 = all pass · exit 1 = a check failed
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(here, "../../..")

/** Rows check A must see before it is allowed to be evidence. Set well above 1: a single
 *  accidental row is not the classification working. */
const MIN_IN_CORPUS_ROWS = 3

let failed = 0
const check = (name: string, ok: boolean, detail = ""): void => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

// ── the fixture project: composer PSR-4 root + a `src/` tree that PSR-4 maps onto ────────────────
const COMPOSER = {
  name: "fixture/php-ext",
  autoload: { "psr-4": { "Project\\": "src/" } },
}

const SRC_SUPPORT_STR = `<?php

namespace Project\\Support;

class Str
{
    public static function upper(string $s): string
    {
        return strtoupper($s);
    }
}
`

const SRC_MODELS_CONTENT = `<?php

namespace Project\\Models;

use Project\\Support\\Str;
use Project\\Support\\Arr;
use PHPUnit\\Framework\\TestCase;
use Psr\\Log\\LoggerInterface;

class Content
{
    public function title(string $raw): string
    {
        return Str::upper($raw);
    }
}
`

const SRC_SUPPORT_ARR = `<?php

namespace Project\\Support;

class Arr
{
    public static function first(array $a): mixed
    {
        return $a[0] ?? null;
    }
}
`

// CHECK C's file: NO namespace declaration at all, and a use clause in it.
const NO_NAMESPACE = `<?php

use Project\\Models\\Content;
use Project\\Support\\Str;
use Psr\\Log\\LoggerInterface;

function shout(string $s): string
{
    return Str::upper($s);
}
`

async function main(): Promise<void> {
  const dataDir = mkdtempSync(path.join(tmpdir(), "php-isext-data-"))
  // NEVER the live store: the pipeline writes where BB_DATA_DIR says, and this is a fresh copy.
  process.env.BB_DATA_DIR = dataDir
  const project = mkdtempSync(path.join(tmpdir(), "php-isext-proj-"))
  mkdirSync(path.join(project, "src", "Support"), { recursive: true })
  mkdirSync(path.join(project, "src", "Models"), { recursive: true })
  writeFileSync(path.join(project, "composer.json"), JSON.stringify(COMPOSER, null, 2))
  writeFileSync(path.join(project, "src", "Support", "Str.php"), SRC_SUPPORT_STR)
  writeFileSync(path.join(project, "src", "Support", "Arr.php"), SRC_SUPPORT_ARR)
  writeFileSync(path.join(project, "src", "Models", "Content.php"), SRC_MODELS_CONTENT)
  writeFileSync(path.join(project, "src", "helpers.php"), NO_NAMESPACE)

  console.log("php brain_import.is_external (production path, store COPY)")
  console.log(`  data:    ${dataDir}`)
  console.log(`  project: ${project}`)

  const projectId = "php-isext-fixture"
  const { indexProjectParallel } = (await import(path.join(ROOT, "src/ast/parallel-indexer.ts"))) as any
  const { BrainDatabase } = (await import(path.join(ROOT, "src/brain/database.ts"))) as any
  await indexProjectParallel(projectId, project, {})
  const db = await BrainDatabase.getRawInstance(projectId)

  const rows = db
    .prepare(
      `SELECT i.import_path AS p, i.is_external AS e, i.imported_name AS n, f.relative_path AS f
         FROM brain_import i JOIN brain_file f ON f.id = i.file_id
        WHERE f.language = 'php'`,
    )
    .all() as Array<{ p: string; e: number; n: string; f: string }>
  db.close?.()

  console.log(`  php import rows stored: ${rows.length}`)
  for (const r of rows) console.log(`    ${r.f}  ${r.p}  is_external=${r.e}`)

  // ── A. IN-CORPUS ────────────────────────────────────────────────────────────────────────────
  const inCorpus = rows.filter((r) => r.p.startsWith("Project\\"))
  const inCorpusZero = inCorpus.filter((r) => Number(r.e) === 0)
  check(
    `A0 non-vacuity — at least ${MIN_IN_CORPUS_ROWS} in-corpus \`use\` rows are stored at all`,
    inCorpus.length >= MIN_IN_CORPUS_ROWS,
    `${inCorpus.length} rows: ${inCorpus.map((r) => r.p).join(", ") || "(none)"}`,
  )
  check(
    `A1 in-corpus \`use\` rows classify as INTERNAL (is_external = 0), at least ${MIN_IN_CORPUS_ROWS}`,
    inCorpusZero.length >= MIN_IN_CORPUS_ROWS,
    `${inCorpusZero.length}/${inCorpus.length} internal`,
  )
  const supportInternal = inCorpusZero.some((r) => r.p === "Project\\Support\\Str")
  check("A2 the exact in-corpus target `Project\\Support\\Str` is is_external = 0", supportInternal,
    inCorpusZero.map((r) => r.p).join(", ") || "(none)")

  // ── B. THE CONTROL — a vendor import must REMAIN external ────────────────────────────────────
  const vendor = rows.filter((r) => r.p.startsWith("PHPUnit\\") || r.p.startsWith("Psr\\"))
  const vendorExternal = vendor.filter((r) => Number(r.e) === 1)
  check(
    "B0 non-vacuity — the vendor imports are present in the store",
    vendor.length >= 2,
    `${vendor.length} rows: ${vendor.map((r) => `${r.p}=${r.e}`).join(", ") || "(none)"}`,
  )
  check(
    "B1 CONTROL — every vendor import (PHPUnit\\…, Psr\\…) REMAINS is_external = 1",
    vendor.length > 0 && vendorExternal.length === vendor.length,
    `${vendorExternal.length}/${vendor.length} still external`,
  )

  // ── C. NO CRASH on a file with no namespace ──────────────────────────────────────────────────
  const noNsRows = rows.filter((r) => r.f.endsWith("helpers.php"))
  check(
    "C1 a php file with NO namespace indexes without error and its imports land",
    noNsRows.length >= 1,
    `${noNsRows.length} rows from helpers.php`,
  )
  check(
    "C2 the no-namespace file's in-corpus use is still classified (is_external = 0)",
    noNsRows.some((r) => r.p === "Project\\Support\\Str" && Number(r.e) === 0),
    noNsRows.map((r) => `${r.p}=${r.e}`).join(", ") || "(none)",
  )

  console.log(failed === 0 ? "\nPASS" : `\nFAIL (${failed} failing)`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => {
  console.log(`  FAIL  harness crashed: ${e?.stack ?? e}`)
  process.exit(1)
})
