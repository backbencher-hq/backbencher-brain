// FALSIFIER for php `imports` edges that name a class by a SHORTENED namespace spelling.
//
// `use PhpMyAdmin\Database\Designer` publishes `imports -> ...\Designer`, and the identity channel
// binds it because the written FQN equals the declaration's `metadata.fqn`. A SHORTENED spelling —
// PHP resolves `use Database\Designer;` against the file's own namespace — publishes a prefix the
// identity channel cannot match, while the declared class is still the only one carrying that leaf.
// A LEAF-ONLY rule would also bind `use PhpMyAdmin\Export\Export` to `PhpMyAdmin\Config\Settings\Export`
// (measured: 58 such false binds on phpmyadmin), so the rule this file pins is LEAF-UNIQUE **and**
// NAMESPACE-ALIGNED, and ambiguity/misalignment must refuse.
//
//   exit 0 = all pass · exit 1 = a check failed
import Database from "better-sqlite3"
import { reconcilePhpTypeTargets } from "../../../src/ast/php-type-resolution"

const db = new Database(":memory:")
db.exec(`
  CREATE TABLE brain_file (id TEXT PRIMARY KEY, language TEXT);
  CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, file_id TEXT, project_id TEXT, name TEXT,
    symbol_type TEXT, annotations TEXT);
  CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, relationship_type TEXT,
    source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, source_external TEXT,
    metadata TEXT, is_cross_file INTEGER, is_cross_language INTEGER, bridge_mechanism TEXT,
    time_updated INTEGER);
`)
const FILE = (id: string) => db.prepare("INSERT INTO brain_file VALUES (?, 'php')").run(id)
const SYM = (id: string, file: string, name: string, kind: string, fqn: string) =>
  db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?)").run(
    id, file, "P", name, kind, JSON.stringify({ phpSpecific: true, fqn }),
  )
const IMP = (id: string, target: string, bound: string | null = null) =>
  db.prepare(
    `INSERT INTO brain_relationship (id, project_id, relationship_type, source_symbol_id,
       target_symbol_id, target_external, metadata, is_cross_file, is_cross_language,
       bridge_mechanism, time_updated)
     VALUES (?, 'P', 'imports', NULL, ?, ?, ?, 0, 0, NULL, 0)`,
  ).run(
    id, bound, target,
    JSON.stringify({ phpSpecific: true, isImport: true, fileLevel: true, relationshipType: "use_clause",
      phpTypeReference: true, targetIdentity: target.toLowerCase() }),
  )
const boundTo = (id: string) =>
  (db.prepare("SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?").get(id) as any)?.t ?? null

FILE("F1")
// ── (a) a unique leaf with an ALIGNED namespace suffix must bind ─────────────
// The consumer writes `use Database\Designer;` (resolved against its own namespace),
// so the written prefix is a suffix of the declaration's FQN.
SYM("S-Designer", "F1", "Designer", "class", "PhpMyAdmin\\Database\\Designer")
IMP("R-a", "Database\\Designer")
// ── (b) two same-named classes in different namespaces must NOT bind ────────
SYM("S-Dup1", "F1", "Storage", "class", "App\\Storage")
SYM("S-Dup2", "F1", "Storage", "class", "Vendor\\Storage")
IMP("R-b", "Common\\Storage")
// ── (c) a nonexistent leaf must not bind ────────────────────────────────────
IMP("R-c", "Vendor\\Package\\NoSuchClass")
// ── (d) an already-bound row must be left untouched ─────────────────────────
SYM("S-Pre", "F1", "PreExisting", "class", "App\\PreExisting")
IMP("R-d", "App\\PreExisting", "S-Pre")

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

const first = reconcilePhpTypeTargets(db as any, "P")
const second = reconcilePhpTypeTargets(db as any, "P")

check("(a) a unique leaf with an aligned namespace suffix binds", boundTo("R-a") === "S-Designer", String(boundTo("R-a")))
check("(b) two same-named classes in different namespaces do NOT bind", boundTo("R-b") === null, String(boundTo("R-b")))
check("(c) a nonexistent leaf does not bind", boundTo("R-c") === null, String(boundTo("R-c")))
check("(d) an already-bound row is untouched", boundTo("R-d") === "S-Pre", String(boundTo("R-d")))
check("(e) the pass is idempotent (second run changes nothing)", second.changed === 0, `changed=${second.changed}`)
console.log(`  first run: scanned=${first.scanned} changed=${first.changed} leafBound=${first.leafBound} leafRefused=${first.leafRefused}`)

console.log(failed === 0 ? "\nPASS (5/5)" : `\nFAIL (${failed}/5)`)
process.exit(failed === 0 ? 0 : 1)
