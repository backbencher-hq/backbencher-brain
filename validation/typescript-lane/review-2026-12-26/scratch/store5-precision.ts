// Precision audit of the rows the round-5 arms resolved/declared: sample each new class and
// verify the target is the right symbol (file/name) or the proof is sound.
import Database from "better-sqlite3"

const db = new Database(process.argv[2]!, { readonly: true })
const pid = (db.prepare("SELECT project_id FROM brain_file LIMIT 1").get() as any).project_id

function sample(label: string, sql: string, args: any[] = []) {
  const rows = db.prepare(sql).all(pid, ...args) as any[]
  console.log(`\n== ${label} (${rows.length})`)
  for (const r of rows) console.log("  ", JSON.stringify(r))
}

// 1. workspace bindings (build-utils etc.) — target file should be the member's source
sample("workspace bound (build-utils)", `
  SELECT r.target_external leaf, json_extract(r.metadata,'$.importedBinding.specifier') spec,
         substr(r.target_symbol_id, length(r.project_id)+2) sym
    FROM brain_relationship r WHERE r.project_id=? AND r.target_symbol_id IS NOT NULL
     AND json_extract(r.metadata,'$.importedBinding.specifier') LIKE '@element-plus/build-%'
   LIMIT 10`)

// 2. lib-member typed receivers
sample("lib-member typed receiver", `
  SELECT r.target_external leaf, json_extract(r.metadata,'$.calleeExpression') ce,
         json_extract(r.metadata,'$.bindingPolicy') bp, substr(json_extract(r.metadata,'$.externalProof'),1,90) proof
    FROM brain_relationship r WHERE r.project_id=? AND json_extract(r.metadata,'$.externalReason')='lib-member-of-typed-receiver'
   LIMIT 12`)

// 3. owner lib-interface / external-import
sample("owner lib-interface", `
  SELECT r.target_external leaf, json_extract(r.metadata,'$.owner') ow, json_extract(r.metadata,'$.bindingPolicy') bp
    FROM brain_relationship r WHERE r.project_id=? AND json_extract(r.metadata,'$.externalReason')='owner-is-lib-interface'
   LIMIT 10`)
sample("owner external-import", `
  SELECT r.target_external leaf, json_extract(r.metadata,'$.owner') ow, json_extract(r.metadata,'$.bindingPolicy') bp
    FROM brain_relationship r WHERE r.project_id=? AND json_extract(r.metadata,'$.externalReason')='owner-imported-from-external'
   LIMIT 6`)

// 4. any declared-external row that still has a policy conflict (bound + policy)
sample("policy-on-bound contradictions", `
  SELECT count(*) c FROM brain_relationship r WHERE r.project_id=? AND r.target_symbol_id IS NOT NULL
    AND json_extract(r.metadata,'$.bindingPolicy') IS NOT NULL`)

db.close()
