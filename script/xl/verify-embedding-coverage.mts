// verify-embedding-coverage.mts — NO SYMBOL MAY BE LEFT WITHOUT A VECTOR.
//
// The embedding-cost campaign reduces TOKENS per symbol (identity-shaped text, in-run dedupe).
// The one thing it must never reduce is COVERAGE. Every earlier embedding defect in this
// campaign was a coverage loss wearing a different name:
//   AB-1  bodyless symbols silently got no vector, and a re-run could not repair it
//         (2,030/3,576 = 57% while the pass reported "in-sync")
//   the queue cap dropped work past 25,000 items
//   the local fallback answered "semantic" from a 50-dim space covering 0.17% of symbols
//
// So this gate asserts the property directly, on a freshly indexed fixture, for EVERY symbol
// regardless of kind or language — including the ones the cost policy deliberately gives a
// SHORT text (a JSON key gets its name only, a data member gets name+docstring). Short text is
// allowed. NO VECTOR IS NOT.
//
// It also pins the two failure modes a "clever" optimisation would introduce:
//   · a deduped symbol storing a DIFFERENT vector than the symbol it shares text with
//   · a symbol claiming a binding it does not have (empty / zero-length / all-zero vector)
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ok: ${label}`) }
  else { failures.push(detail ? `${label} — ${detail}` : label); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

const ROOT = resolve(import.meta.dirname, "..", "..")
const dataDir = isolateDataDir("embedcov")
const work = join(ROOT, ".xf-embedcov")
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

// A fixture that exercises every branch of the identity-text policy at once:
//   · a documented class and function (long text)
//   · an undocumented private member (short text, the policy gives it less)
//   · a property (data member: name + docstring only)
//   · a JSON key (structural language: name only — the SHORTEST text the policy produces)
//   · two symbols with IDENTICAL text (the dedupe case)
writeFileSync(
  join(work, "service.ts"),
  `/** Handles user sessions. */
export class SessionService {
  /** Validates a token against the store. */
  validateToken(token: string): boolean { return token.length > 0 && token !== "" }

  private seq = 0

  get nextSeq(): number { return ++this.seq }
}

export function validateToken(token: string): boolean {
  return token.length > 0
}

export const MAX_RETRIES = 3
`,
)
writeFileSync(
  join(work, "settings.json"),
  `{ "retries": 3, "timeout": 5000, "nested": { "depth": 2, "depthCopy": 2 } }\n`,
)
// two files with the SAME function text, to prove dedupe copies rather than drops
writeFileSync(join(work, "a.ts"), `export function twin(): number { return 42 }\n`)
writeFileSync(join(work, "b.ts"), `export function twin(): number { return 42 }\n`)

// HERMETIC PROVIDER. The lifecycle harness scrubs BB_EMBEDDING_* so an ambient developer key
// can never make a test reach the network. That is correct for the suite, and it means this gate
// must supply its OWN provider — otherwise it would assert coverage on an index that never had a
// provider configured and would be green for the wrong reason (0 embedded, 0 symbols claimed).
// A loopback stub keeps the gate offline and deterministic while still exercising the real
// request -> parse -> store path.
import http from "node:http"
const DIM = 32
function stubVec(text: string): number[] {
  const v = new Array(DIM).fill(0)
  for (let i = 0; i < text.length; i++) v[(text.charCodeAt(i) * 31 + i) % DIM] += 1
  const n = Math.sqrt(v.reduce((a, b) => a + b * b, 0)) || 1
  return v.map((x) => x / n)
}
const server = http.createServer((req, res) => {
  let body = ""
  req.on("data", (c) => (body += c))
  req.on("end", () => {
    const j = JSON.parse(body || "{}")
    const inputs: any[] = Array.isArray(j.input) ? j.input : [j.input]
    const data = inputs.map((t, i) => ({ object: "embedding", index: i, embedding: stubVec(String(t?.text ?? t ?? "")) }))
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(JSON.stringify({ object: "list", data, model: STUB_MODEL, usage: { total_tokens: 1 } }))
  })
})
const STUB_MODEL = "stub-embed-cov"
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
const port = (server.address() as any).port

const projectId = await projectIdFor(work)
// Set the provider AFTER isolateDataDir has scrubbed it (it deletes these to stay hermetic).
process.env.BB_EMBEDDING_BASE_URL = `http://127.0.0.1:${port}/v1`
process.env.BB_EMBEDDING_API_KEY = "stub-key-not-a-secret"
process.env.BB_EMBEDDING_MODEL = STUB_MODEL
process.env.BB_EMBEDDING_DIMENSION = String(DIM)

const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")
try {
  await indexProjectParallel(projectId, work, {})
} finally {
  // nothing: the server is closed after the assertions so the queue can drain
}
const db = await rawDb(projectId)
const q = (sql: string, ...args: any[]) => db.prepare(sql).get(...args) as any

console.log("embedding coverage — every symbol keeps a vector")

const symbols = Number(q("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?", projectId)?.c ?? 0)
const embedded = Number(
  q(`SELECT COUNT(DISTINCT e.entity_id) AS c
       FROM brain_semantic_embedding e
       JOIN brain_symbol s ON s.id = e.entity_id
      WHERE s.project_id = ?`, projectId)?.c ?? 0,
)
check("the fixture indexed symbols at all", symbols > 0, `${symbols} symbol(s)`)

// THE HEADLINE PROPERTY.
if (symbols > 0 && embedded !== symbols) {
  const miss = db
    .prepare(
      `SELECT s.name, s.symbol_type, f.language
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
         LEFT JOIN brain_semantic_embedding e ON e.entity_id = s.id
        WHERE s.project_id = ? AND e.entity_id IS NULL`,
    )
    .all(projectId) as Array<{ name: string; symbol_type: string; language: string }>
  console.log(`    uncovered: ${miss.map((m) => `${m.name}(${m.symbol_type}/${m.language})`).join(", ")}`)
}
check(
  "EVERY symbol has an embedding row (no symbol is left behind)",
  symbols > 0 && embedded === symbols,
  `${embedded}/${symbols} covered`,
)

// A symbol must never be "covered" by an empty or degenerate vector.
const degenerate = Number(
  q(`SELECT COUNT(*) AS c FROM brain_semantic_embedding e
      JOIN brain_symbol s ON s.id = e.entity_id
     WHERE s.project_id = ?
       AND COALESCE(e.embedding_blob IS NOT NULL AND length(e.embedding_blob) > 0, 0) = 0
       AND COALESCE(trim(e.embedding_vector), '') = ''`, projectId)?.c ?? 0,
)
check("no covered symbol holds an empty or zero-length vector", degenerate === 0, `${degenerate} degenerate row(s)`)

// content_hash must be present so a deduped row is auditable.
const noHash = Number(q(`SELECT COUNT(*) AS c FROM brain_semantic_embedding WHERE project_id = ? AND (content_hash IS NULL OR content_hash = '')`, projectId)?.c ?? 0)
check("every embedding row records its content_hash", noHash === 0, `${noHash} row(s) without a hash`)

// THE TWO SYMBOLS WITH IDENTICAL TEXT MUST SHARE A VECTOR EXACTLY (copy, not re-compute),
// and both must still have their OWN row — sharing a vector must never collapse two symbols.
const twins = db
  .prepare(
    `SELECT s.name, s.file_id, e.embedding_blob
       FROM brain_symbol s
       JOIN brain_semantic_embedding e ON e.entity_id = s.id
      WHERE s.project_id = ? AND s.name = 'twin'`,
  )
  .all(projectId) as Array<{ name: string; file_id: string; embedding_blob: any }>
check("the two same-text symbols both hold their own embedding row", twins.length === 2, `${twins.length} row(s)`)
if (twins.length === 2) {
  const [a, b] = twins.map((t) => (t.embedding_blob == null ? null : Buffer.from(t.embedding_blob as any)))
  check("both same-text symbols are in DIFFERENT files (the fixture is meaningful)", twins[0].file_id !== twins[1].file_id)
  check(
    "same-text symbols share a byte-identical vector (dedupe COPIES, it does not re-compute)",
    a !== null && b !== null && a.equals(b),
    a && b ? `${a.length} vs ${b.length} bytes` : "missing blob",
  )
}

// THE SYMBOL'S OWN NAME MUST BE IN ITS OWN VECTOR.
//
// A retrieval property, not a bookkeeping one. The OLD builder failed it for 34,944 of 420,675
// symbols (8.3%) on the reference store: the text was
// `source_text || [name, qualified_name, docstring].join(" ")`, so `source_text` WON OUTRIGHT.
// A JSON key whose source_text is the whole enclosing object, or a Markdown cell whose
// source_text is the whole table row, produced a vector that never mentioned the symbol. The row
// was "covered" and useless — the worst combination, because the coverage total looked fine.
//
// The text is not persisted (only the vector is), so this asserts the BUILDER directly, plus
// totality: buildEmbeddingText must never return an empty string for any input shape.
const { buildEmbeddingText } = await import("../../src/ast/parallel-indexer")
const cases: Array<[string, Parameters<typeof buildEmbeddingText>[0]]> = [
  ["documented class", { name: "SessionService", symbol_type: "class", docstring: "Handles user sessions.", source_text: "/** Handles user sessions. */ export class SessionService {", language: "typescript" }],
  ["json key (STRUCTURAL, name only)", { name: "retries", symbol_type: "property", docstring: null, source_text: '{"timeout":5000,"retries":3}', language: "json" }],
  ["markdown cell (STRUCTURAL)", { name: "L5 — SCOPED-VERIFIED", symbol_type: "type", docstring: null, source_text: "| a | b |\n|---|---|\n| x | y |", language: "markdown" }],
  ["data member (name+doc)", { name: "seq", symbol_type: "property", docstring: "monotonic counter", source_text: "private seq = 0", language: "typescript" }],
  ["code function", { name: "validateToken", symbol_type: "function", docstring: "Validates a token.", source_text: "export function validateToken(t: string) { return t.length > 0 }", language: "typescript" }],
  ["docstring only, no source", { name: "lonely", symbol_type: "function", docstring: "does a thing", source_text: null, language: "typescript" }],
  ["name only, nothing else", { name: "bare", symbol_type: "variable", docstring: null, source_text: null, language: "typescript" }],
]
for (const [label, row] of cases) {
  const text = buildEmbeddingText(row)
  const nm = String(row.name ?? "")
  check(`own name retained: ${label}`, text.length > 0 && text.includes(nm.split(/\s+/)[0]), text.slice(0, 60) || "<empty>")
}
check(
  "buildEmbeddingText is TOTAL (never empty, even for a nameless row)",
  buildEmbeddingText({}).length > 0,
  buildEmbeddingText({}),
)

// Structural-key languages get the SHORT text but must still be covered: this is the exact
// population a "skip JSON" optimisation would quietly delete.
const jsonCov = q(
  `SELECT COUNT(*) AS total,
          SUM(CASE WHEN e.entity_id IS NULL THEN 0 ELSE 1 END) AS covered
     FROM brain_symbol s
     JOIN brain_file f ON f.id = s.file_id
     LEFT JOIN brain_semantic_embedding e ON e.entity_id = s.id
    WHERE s.project_id = ? AND f.language = 'json'`,
    projectId,
)
check(
  "json symbols are covered too (short text, never skipped)",
  Number(jsonCov?.total ?? 0) > 0 && Number(jsonCov?.covered ?? 0) === Number(jsonCov?.total ?? -1),
  `${jsonCov?.covered}/${jsonCov?.total}`,
)

console.log(
  failures.length === 0
    ? `\nembedding-coverage: ${passed} check(s) passed — ALL PASS`
    : `\nembedding-coverage: ${passed} passed, ${failures.length} FAILED\n  - ${failures.join("\n  - ")}`,
)
rmSync(work, { recursive: true, force: true })
await new Promise<void>((resolve) => server.close(() => resolve()))
process.exit(failures.length === 0 ? 0 : 1)
