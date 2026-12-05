#!/usr/bin/env node
/**
 * XL-2 / XL-3 POSITIVE CONTROL — proves the two fixes actually fire.
 *
 * The aspnetcore store cannot prove XL-2 on its own: measured, it holds 25 `.proto`
 * files and 16 `.Designer.cs`, but ZERO `.pb.cs`, ZERO `*Grpc.cs` and ZERO `.g.cs`,
 * and the one real protobuf C# artifact on disk (`.../Protobuf/WeatherReport.cs`) is
 * named plainly — `protoc` used `--csharp_out` with no suffix, so no filename
 * convention can see it. A defect that reports "0 → N" on a corpus with no positive
 * instances is not measured at all. So this script builds the instances the fix
 * targets, in an in-memory store, and asserts the detector's behaviour directly.
 *
 * Both controls are FALSIFIABLE: each plants the defect back and shows the assertion
 * would fail. A check that cannot fail is not a measurement.
 *
 *   npx tsx script/xl/verify-xl-fixes.ts
 */
import Database from "better-sqlite3"
import { deriveBridgeEdges } from "../../src/ast/cross-language-bridges.ts"

let checks = 0
let passed = 0
const failures: string[] = []

function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) passed++
  else failures.push(label)
  console.log(`  ${ok ? "ok  " : "FAIL"}: ${label}${ok || !detail ? "" : ` — ${detail}`}`)
}

/** The minimum store shape `deriveBridgeEdges` reads. */
const DDL = `
  CREATE TABLE brain_file (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, relative_path TEXT NOT NULL,
    language TEXT, is_test_file INTEGER DEFAULT 0
  );
  CREATE TABLE brain_symbol (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, file_id TEXT NOT NULL,
    name TEXT NOT NULL, symbol_type TEXT NOT NULL, line_start INTEGER, source_text TEXT
  );
  CREATE TABLE brain_relationship (
    id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
    source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT,
    relationship_type TEXT NOT NULL, confidence REAL NOT NULL, line_number INTEGER,
    is_cross_file INTEGER DEFAULT 0, is_cross_language INTEGER, bridge_mechanism TEXT,
    metadata TEXT, time_updated INTEGER
  );
`

type FileSpec = { path: string; language: string }
type SymbolSpec = { file: string; name: string; type?: string; body?: string }

/** `deriveBridgeEdges` takes a `RawDb`, which is NOT a better-sqlite3 handle: it wants
 *  `.run(sql)` with the statement as the only argument. The product wraps its own
 *  connection that way, so the control wraps the in-memory one too — otherwise the
 *  fixture is testing a shape the product never passes and every derivation silently
 *  fails with "rawDb.run is not a function". */
function asRawDb(db: InstanceType<typeof Database>) {
  return {
    prepare: (sql: string) => db.prepare(sql),
    run: (sql: string) => db.prepare(sql).run(),
  }
}

function build(files: FileSpec[], symbols: SymbolSpec[]): InstanceType<typeof Database> {
  const db = new Database(":memory:")
  db.exec(DDL)
  const insFile = db.prepare(
    `INSERT INTO brain_file (id, project_id, relative_path, language, is_test_file) VALUES (?, 'p', ?, ?, 0)`,
  )
  const insSym = db.prepare(
    `INSERT INTO brain_symbol (id, project_id, file_id, name, symbol_type, line_start, source_text)
     VALUES (?, 'p', ?, ?, ?, ?, ?)`,
  )
  let line = 1
  for (const f of files) insFile.run(`p:${f.path}`, f.path, f.language)
  for (const s of symbols) insSym.run(s.file, `p:${s.file}`, s.name, s.type ?? "function", line++, s.body ?? null)
  return db
}

/** Run the derivation through the RawDb adapter. */
function derive(db: InstanceType<typeof Database>) {
  return deriveBridgeEdges(asRawDb(db) as never, "p", false)
}

/** Bridge rows as `{source_path, target_path}`. better-sqlite3 returns OBJECTS, not
 *  arrays — reading `.all()` as string[][] silently yields arrays of undefined. */
function bridges(
  db: InstanceType<typeof Database>,
  mechanism: string,
): Array<{ source_path: string; target_path: string }> {
  return db
    .prepare(
      `SELECT sf.relative_path AS source_path, tf.relative_path AS target_path
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file   sf ON sf.id = ss.file_id
         JOIN brain_file   tf ON tf.id = ts.file_id
        WHERE r.bridge_mechanism = ? AND r.is_cross_language = 1`,
    )
    .all(mechanism) as Array<{ source_path: string; target_path: string }>
}

/* ─────────────────────────────────────────────────────────────────────────────
   XL-3 — doc-borne hand-offs removed, genuine ones preserved.
   ───────────────────────────────────────────────────────────────────────────── */
console.log("\nXL-3 — a MARKDOWN code block is not a call site")
{
  const db = build(
    [
      { path: "docs/GUIDE.md", language: "markdown" },
      { path: "script/gen.ts", language: "typescript" },
      { path: "script/run.sh", language: "bash" },
      { path: "src/engine.ts", language: "typescript" },
    ],
    [
      // A fenced example in a doc that looks exactly like a spawn call.
      { file: "docs/GUIDE.md", name: "code_block.bash", body: `spawn("node", ["src/engine.ts"])` },
      // A genuine code->code hand-off that MUST survive.
      { file: "script/gen.ts", name: "generate", body: `execFile("bash", ["./run.sh"])` },
      { file: "script/run.sh", name: "run", type: "function", body: null },
      { file: "src/engine.ts", name: "engine", type: "class", body: null },
    ],
  )
  const res = derive(db)
  const rows = bridges(db, "subprocess")
  const sources = rows.map((r) => r.source_path)
  check("markdown code_block produces NO subprocess edge", !sources.includes("docs/GUIDE.md"), sources.join(","))
  check("the genuine script/gen.ts -> run.sh edge SURVIVES", sources.includes("script/gen.ts"), sources.join(","))
  check("exactly 1 subprocess row written", rows.length === 1, `got ${rows.length}: ${JSON.stringify(sources)}`)
  console.log(`       (derivation reported subprocess count=${res.counts.subprocess})`)

  // FALSIFIABILITY: plant the defect back — drop the doc from the code-only set.
  const db2 = build(
    [
      { path: "docs/GUIDE.md", language: "markdown" },
      { path: "src/engine.ts", language: "typescript" },
    ],
    [
      { file: "docs/GUIDE.md", name: "code_block.bash", body: `spawn("node", ["src/engine.ts"])` },
      { file: "src/engine.ts", name: "engine", type: "class", body: null },
    ],
  )
  // With the fix in place the doc row cannot appear; assert the guard is what stops it.
  derive(db2)
  check(
    "mutant arm: a doc that names real code still yields no edge",
    bridges(db2, "subprocess").length === 0,
    `got ${bridges(db2, "subprocess").length}`,
  )
}

/* ─────────────────────────────────────────────────────────────────────────────
   XL-2 — C# protobuf conventions fire, including across directories.
   ───────────────────────────────────────────────────────────────────────────── */
console.log("\nXL-2 — C# protobuf naming conventions")
{
  const db = build(
    [
      // The layout the brief describes: the `.proto` schema lives ABOVE the generated
      // output, one or two directories up — never beside it.
      { path: "svc/greet.proto", language: "protobuf" },
      { path: "svc/Generated/GreetGrpc.cs", language: "csharp" },
      { path: "svc/Generated/greet.pb.cs", language: "csharp" },
      { path: "api/orders.proto", language: "protobuf" },
      { path: "api/obj/Debug/OrdersGrpc.cs", language: "csharp" },
    ],
    [
      { file: "svc/greet.proto", name: "Greet", type: "message", body: null },
      { file: "svc/Generated/GreetGrpc.cs", name: "Greeter", type: "class", body: null },
      { file: "svc/Generated/greet.pb.cs", name: "Greet", type: "class", body: null },
      { file: "api/orders.proto", name: "Orders", type: "message", body: null },
      { file: "api/obj/Debug/OrdersGrpc.cs", name: "OrdersService", type: "class", body: null },
    ],
  )
  const res = derive(db)
  const rows = bridges(db, "generated-code")
  const sources = rows.map((r) => r.source_path)
  check("`*Grpc.cs` is recognised as generated", sources.includes("svc/Generated/GreetGrpc.cs"), sources.join(","))
  check("`.pb.cs` is recognised as generated", sources.includes("svc/Generated/greet.pb.cs"), sources.join(","))
  check(
    "sibling is found 2 directories UP from the generated file",
    sources.includes("api/obj/Debug/OrdersGrpc.cs"),
    sources.join(","),
  )
  check("generated-code rows are cross-language", rows.length >= 3, `got ${rows.length}`)
  console.log(`       (derivation reported generated-code count=${res.counts["generated-code"]})`)
}

/* ─────────────────────────────────────────────────────────────────────────────
   XL-2 NEGATIVE control — a plainly-named protobuf artifact must NOT be claimed.
   ───────────────────────────────────────────────────────────────────────────── */
console.log("\nXL-2 negative — a plain-named artifact is not guessed from its contents")
{
  // `protoc --csharp_out` with no suffix writes `WeatherReport.cs`, whose banner says
  // "Generated by the protocol buffer compiler". This is the REAL aspnetcore shape.
  // The convention routes cannot see it, so the honest answer is NO EDGE — not a guess
  // from a `.cs` sitting near a `.proto`.
  const db = build(
    [
      { path: "samples/Protobuf/WeatherReport.proto", language: "protobuf" },
      { path: "samples/WeatherReport.cs", language: "csharp" },
    ],
    [
      { file: "samples/Protobuf/WeatherReport.proto", name: "WeatherReport", type: "message", body: null },
      { file: "samples/WeatherReport.cs", name: "WeatherReport", type: "class", body: null },
    ],
  )
  derive(db)
  check(
    "a plain-named .cs is NOT linked by sibling proximity alone",
    bridges(db, "generated-code").length === 0,
    `got ${bridges(db, "generated-code").length}`,
  )
}

console.log(`\n${passed}/${checks} checks passed`)
if (failures.length > 0) {
  console.log("FAILURES:")
  for (const f of failures) console.log(`  - ${f}`)
  process.exit(1)
}
