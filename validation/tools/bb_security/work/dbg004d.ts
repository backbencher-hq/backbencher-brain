import { resolveModuleLevelExpression } from "../../../../src/intelligence/security/rebuild/flow"
import { readFileSync } from "node:fs"
const f = "validation/tools/bb_security/work/fixture-real/_dev/m95_3004_postgres_proof.js"
const text = readFileSync(f, "utf8")
for (const n of ["MIGRATION_3004", "REPO_ROOT", "VERIFY_SQL", "SCHEMA_SQL"]) {
  console.log(`${n.padEnd(16)} -> ${JSON.stringify(resolveModuleLevelExpression(text, n))}`)
}
process.exit(0)
