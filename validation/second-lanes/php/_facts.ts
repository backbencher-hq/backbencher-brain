// Read-only checks of php store facts that docs/analyzers/php.md asserts.
// Used by the criterion-7 audit; safe (readonly), no writes.
import Database from "better-sqlite3"

const db = new Database(process.argv[2]!, { readonly: true })
const n = (sql: string): number =>
  Number((db.prepare(sql).get() as { n: number } | undefined)?.n ?? 0)

console.log("php store facts (for the php.md criterion-7 check):")
console.log("  php-* external claims      :", n("SELECT COUNT(*) n FROM brain_relationship WHERE json_extract(metadata,'$.externalReason') LIKE 'php-%'"))
// `brain_import` has NO metadata column (verified: id, project_id, file_id, imported_name, imported_as,
// import_path, import_type, is_external, package_name, line_number, resolved_symbol_id, time_created,
// time_updated), so `phpUseExternality` — which the analyzer publishes on the ImportInfo — is NOT persisted.
// What survives is the COLUMN it became: `is_external`. That is the fact the page must describe.
console.log("  is_external=0 php imports  :", n("SELECT COUNT(*) n FROM brain_import i JOIN brain_file f ON f.id=i.file_id WHERE f.language='php' AND i.is_external=0"))
console.log("  refused-r1-bare-leaf rows  :", n("SELECT COUNT(*) n FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy')='refused-r1-bare-leaf-unscoped'"))

db.close()
