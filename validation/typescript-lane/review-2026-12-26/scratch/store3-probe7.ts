// Exercise tsx/mts/cts family handling across features
import { mkdtempSync, writeFileSync, mkdirSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
const root = mkdtempSync(join(tmpdir(), "s3-fam-"))
for (const [rel, body] of Object.entries({
  "src/a.mts": "export function helper(){}\nexport function call(){ return helper() }\n",
  "src/b.cts": "export function helper2(){}\n",
  "src/c.tsx": "import { helper } from './a.mts'\nexport function C(){ return helper() }\n",
  "app/api/items/route.tsx": "export async function GET(){ return new Response('ok') }\n",
  "client.py": "import requests\ndef f():\n  return requests.get('/api/items')\n",
})) {
  const abs = join(root, rel); mkdirSync(join(abs, ".."), { recursive: true }); writeFileSync(abs, body)
}
const data = join(root, "data"); mkdirSync(data, { recursive: true })
execFileSync("npx", ["tsx", "src/cli/index.ts", "index", root, "--force"], { cwd: process.cwd(), env: { ...process.env, BB_DATA_DIR: data, BB_EMBEDDING_DISABLED: "1" }, stdio: "pipe", timeout: 120000 })
const db = join(data, "projects", readdirSync(join(data, "projects"))[0]!, "brain.db")
console.log("LANGS:", execFileSync("sqlite3", [db, "SELECT language, count(*) FROM brain_file GROUP BY 1;"], { encoding: "utf8" }).trim())
console.log("CALLS:", execFileSync("sqlite3", [db, "SELECT relationship_type || ' ' || target_external || ' ' || COALESCE(substr(target_symbol_id,length(project_id)+2),'NULL') || ' ' || COALESCE(json_extract(metadata,'$.bindingBasis'),'-') FROM brain_relationship WHERE relationship_type IN ('calls','imports');"], { encoding: "utf8" }).trim())
console.log("BRIDGES:", execFileSync("sqlite3", [db, "SELECT COALESCE(bridge_mechanism,'-'), count(*) FROM brain_relationship GROUP BY 1;"], { encoding: "utf8" }).trim())
