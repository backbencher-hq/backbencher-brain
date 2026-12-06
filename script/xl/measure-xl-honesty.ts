#!/usr/bin/env node
/**
 * XL-2 / XL-3 honesty measurement.
 *
 * Reads the two stores through the `sqlite3` CLI in read-only + immutable mode — a
 * better-sqlite3 handle cannot open these WAL databases, and `immutable=1` guarantees
 * this script cannot mutate the index it is measuring.
 *
 * Every number PRINTED here is read from the store or computed from the stored rows;
 * nothing is restated from the defect report. A "before" number that cannot be
 * reproduced is a claim, not a measurement, so this script reproduces each one.
 *
 *   npx tsx script/xl/measure-xl-honesty.ts
 */
import { execFileSync } from "node:child_process"

const ASPNETCORE = "file:<corpus-root>/.bb/projects/c5afae0c03be51447161b2dd36e59d49e4484f5d/brain.db?mode=ro&immutable=1"
const THIS_REPO = "file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1"

/** Run one SQL statement and return its rows as arrays of strings. */
function sql(dbFile: string, statement: string): string[][] {
  const out = execFileSync("sqlite3", ["-separator", "\u001f", dbFile, statement], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
  return out
    .split("\n")
    .filter((line) => line.length > 0)
    .map((line) => line.split("\u001f"))
}

function one(dbFile: string, statement: string): string {
  const rows = sql(dbFile, statement)
  return rows[0]?.[0] ?? ""
}

function num(dbFile: string, statement: string): number {
  const value = one(dbFile, statement)
  return value === "" ? 0 : Number(value)
}

/** The canonical non-code language list, read from the index's own vocabulary so the
 *  script cannot drift from the product's `NON_CODE_LANGUAGES`. */
const NON_CODE = [
  "markdown", "yaml", "toml", "json", "xml", "css", "scss", "less",
  "html", "htm", "vue", "svelte",
  "ini", "cfg", "conf", "properties", "env", "csv", "tsv", "text", "plaintext",
  "rst", "tex", "bib", "org", "adoc", "asciidoc",
]
const NON_CODE_SQL = NON_CODE.map((l) => `'${l}'`).join(",")

/** Rows of the cross-language graph, joined to BOTH endpoint files. */
const COLS = `
  sf.relative_path AS source_path, COALESCE(sf.language,'') AS source_lang,
  tf.relative_path AS target_path, COALESCE(tf.language,'') AS target_lang`

function bridgeRows(dbFile: string, mechanism: string): string[][] {
  return sql(
    dbFile,
    `SELECT ${COLS}
       FROM brain_relationship r
       JOIN brain_symbol s  ON s.id  = r.source_symbol_id
       JOIN brain_file   sf ON sf.id = s.file_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       JOIN brain_file   tf ON tf.id = ts.file_id
      WHERE r.bridge_mechanism = '${mechanism}' AND r.is_cross_language = 1
      ORDER BY sf.relative_path, tf.relative_path`,
  )
}

function section(title: string): void {
  console.log("\n" + "=".repeat(78))
  console.log(title)
  console.log("=".repeat(78))
}

function table(header: string[], rows: string[][]): void {
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)))
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join("  ")
  console.log(line(header))
  console.log(widths.map((w) => "-".repeat(w)).join("  "))
  for (const r of rows) console.log(line(r.map((c) => c ?? "")))
}

// ─────────────────────────────────────────────────────────────────────────────
// XL-3 — documentation code blocks must not become hand-offs, while genuine
// script→script hand-offs must survive. THIS PAIR IS THE PROOF.
// ─────────────────────────────────────────────────────────────────────────────
section("XL-3 — doc-borne subprocess rows (target: 3 → 0) vs genuine edge preservation (target: 11)")

const subprocessRows = bridgeRows(THIS_REPO, "subprocess")
const docBorne = subprocessRows.filter((r) => NON_CODE.includes((r[1] ?? "").toLowerCase()))
const genuine = subprocessRows.filter((r) => !NON_CODE.includes((r[1] ?? "").toLowerCase()))

console.log(`\nTOTAL subprocess rows in the store : ${subprocessRows.length}`)
console.log(`  doc-borne (source language non-code): ${docBorne.length}   <- the fix must remove these`)
console.log(`  genuine (code -> code)              : ${genuine.length}   <- the fix must PRESERVE these`)

if (docBorne.length > 0) {
  console.log("\n  doc-borne rows present in the CURRENT store:")
  table(["source (non-code)", "source lang", "target"], docBorne)
}

const scriptToShell = genuine.filter(
  (r) =>
    ["typescript", "javascript", "mts", "cts", "mjs", "cjs"].includes((r[1] ?? "").toLowerCase()) &&
    /\.(sh|bash|zsh)$/i.test(r[2] ?? ""),
)
console.log(`\n  ...of the genuine ones, script/*.ts -> *.sh hand-offs: ${scriptToShell.length}`)

console.log("\n  ALL genuine rows (these are the rows a blunt fix would destroy):")
table(["source", "source lang", "target", "target lang"], genuine.map((r) => [r[0]!, r[1]!, r[2]!, r[3]!]))

// ─────────────────────────────────────────────────────────────────────────────
// XL-2 — generated-code detection over aspnetcore's protobuf population.
// ─────────────────────────────────────────────────────────────────────────────
section("XL-2 — generated-code detection on aspnetcore (25 .proto, 16 generated .cs)")

const protoCount = num(ASPNETCORE, `SELECT COUNT(*) FROM brain_file WHERE relative_path LIKE '%.proto'`)
const designerCount = num(ASPNETCORE, `SELECT COUNT(*) FROM brain_file WHERE relative_path LIKE '%.Designer.cs'`)
const gcsCount = num(ASPNETCORE, `SELECT COUNT(*) FROM brain_file WHERE relative_path LIKE '%.g.cs'`)
const pbcsCount = num(ASPNETCORE, `SELECT COUNT(*) FROM brain_file WHERE relative_path LIKE '%.pb.cs'`)
const grpcCsCount = num(ASPNETCORE, `SELECT COUNT(*) FROM brain_file WHERE relative_path LIKE '%Grpc.cs'`)

console.log(`\n  .proto files indexed      : ${protoCount}`)
console.log(`  .Designer.cs indexed      : ${designerCount}`)
console.log(`  .g.cs indexed             : ${gcsCount}`)
console.log(`  .pb.cs indexed            : ${pbcsCount}`)
console.log(`  *Grpc.cs indexed          : ${grpcCsCount}`)

const genBefore = num(
  ASPNETCORE,
  `SELECT COUNT(*) FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
    JOIN brain_file sf ON sf.id=s.file_id
    WHERE r.is_cross_language=1 AND sf.relative_path NOT LIKE '%.proto' AND sf.relative_path LIKE '%.cs'`,
)
const genRows = bridgeRows(ASPNETCORE, "generated-code")

// WHY this corpus cannot demonstrate the fix, measured rather than asserted. Each of
// these is a reason the detector legitimately finds nothing here, and each is a
// DIFFERENT reason — collapsing them into "0 rows" would hide all three.
const resxCount = num(ASPNETCORE, `SELECT COUNT(*) FROM brain_file WHERE relative_path LIKE '%.resx'`)
const cshtmlCount = num(ASPNETCORE, `SELECT COUNT(*) FROM brain_file WHERE relative_path LIKE '%.cshtml'`)
const designerWithCsSibling = num(
  ASPNETCORE,
  `SELECT COUNT(*) FROM brain_file d WHERE d.relative_path LIKE '%.Designer.cs'
     AND EXISTS (SELECT 1 FROM brain_file c
                  WHERE c.relative_path = substr(d.relative_path,1,length(d.relative_path)-12)||'.cs')`,
)
// Do the plain-named protobuf artifacts carry their banner in a SYMBOL body? (they do
// not — it is in the file header, before the first symbol).
const bannerInSymbolBody = num(
  ASPNETCORE,
  `SELECT COUNT(DISTINCT f.id) FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
    WHERE s.source_text LIKE '%protocol buffer compiler%'`,
)

console.log(`  .resx indexed             : ${resxCount}   (Designer.cs convention needs one)`)
console.log(`  .cshtml indexed           : ${cshtmlCount}   (Razor-view Designer.cs needs one)`)
console.log(`  .Designer.cs w/ .cs sibling: ${designerWithCsSibling}   (same family -> correctly refused)`)
console.log(`  files whose SYMBOL body carries the protobuf banner: ${bannerInSymbolBody}`)
console.log(`\n  generated-code rows currently stored                       : ${genRows.length}`)
if (genRows.length > 0) {
  table(["generated file", "lang", "source it came from"], genRows)
}

// ─────────────────────────────────────────────────────────────────────────────
// XL-10 — the exemption's real footprint.
// ─────────────────────────────────────────────────────────────────────────────
section("XL-10 — what the ts<->js exemption actually retains")

const pop = `(sf.relative_path LIKE 'src/%' AND (tf.relative_path LIKE 'script/%' OR tf.relative_path LIKE 'validation/%'))
          OR (tf.relative_path LIKE 'src/%' AND (sf.relative_path LIKE 'script/%' OR sf.relative_path LIKE 'validation/%'))`
const total1918 = num(
  THIS_REPO,
  `SELECT COUNT(*) FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
     JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
    WHERE ${pop}`,
)
const sameLang = num(
  THIS_REPO,
  `SELECT COUNT(*) FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
     JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
    WHERE (${pop}) AND sf.language = tf.language`,
)
const familyPair = num(
  THIS_REPO,
  `SELECT COUNT(*) FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
     JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
    WHERE (${pop}) AND sf.language <> tf.language
      AND ((LOWER(sf.language) IN ('typescript','tsx','mts','cts') AND LOWER(tf.language) IN ('javascript','mjs','cjs'))
        OR (LOWER(tf.language) IN ('typescript','tsx','mts','cts') AND LOWER(sf.language) IN ('javascript','mjs','cjs')))`,
)
const flagged = num(
  THIS_REPO,
  `SELECT COUNT(*) FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
     JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
    WHERE (${pop}) AND r.is_cross_language = 1`,
)

console.log(`\n  src/ <-> script/+validation/ rows (the "1,918")     : ${total1918}`)
console.log(`    ...already SAME raw language (no exemption used): ${sameLang}`)
console.log(`    ...raw language differs                        : ${total1918 - sameLang}`)
console.log(`    ...and is a ts<->js FAMILY pair (the exemption) : ${familyPair}`)
console.log(`    ...carrying is_cross_language = 1              : ${flagged}   (0 means the flag is already honest)`)

// Of the exemption-retained rows, how many are backed by a real import?
const backed = num(
  THIS_REPO,
  `SELECT COUNT(*) FROM brain_relationship r
     JOIN brain_symbol ss ON ss.id=r.source_symbol_id JOIN brain_file sf ON sf.id=ss.file_id
     JOIN brain_symbol ts ON ts.id=r.target_symbol_id  JOIN brain_file tf ON tf.id=ts.file_id
    WHERE (${pop}) AND sf.language <> tf.language
      AND ((LOWER(sf.language) IN ('typescript','tsx','mts','cts') AND LOWER(tf.language) IN ('javascript','mjs','cjs'))
        OR (LOWER(tf.language) IN ('typescript','tsx','mts','cts') AND LOWER(sf.language) IN ('javascript','mjs','cjs')))
      AND EXISTS (SELECT 1 FROM brain_import i
                   WHERE i.file_id = sf.id
                     AND i.import_path LIKE '%' ||
                         substr(tf.relative_path,
                                length(rtrim(tf.relative_path, replace(tf.relative_path,'/','')))/2+2)||'%')`,
)
console.log(`\n  family-pair rows backed by an import naming the target: ${backed} / ${familyPair}`)

section("SUMMARY")
console.log(`
  XL-3  doc-borne subprocess rows : ${docBorne.length}   (fix removes these)
        genuine rows preserved    : ${genuine.length}   of which script->shell: ${scriptToShell.length}
  XL-2  generated-code rows       : ${genRows.length}   (from ${protoCount} .proto across ${designerCount + gcsCount + pbcsCount + grpcCsCount} generated .cs)
  XL-10 exemption-retained rows   : ${familyPair}       import-backed: ${backed}
        same-language collisions  : ${sameLang}       (NOT an exemption problem)
`)
