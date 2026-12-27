import { mkdtempSync, writeFileSync, mkdirSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
function test(name: string, files: Record<string,string>) {
  const root = mkdtempSync(join(tmpdir(), "s3-da-"))
  for (const [rel, body] of Object.entries(files)) { const abs = join(root, rel); mkdirSync(join(abs, ".."), { recursive: true }); writeFileSync(abs, body) }
  const data = join(root, "data"); mkdirSync(data, { recursive: true })
  execFileSync("npx", ["tsx", "src/cli/index.ts", "index", root, "--force"], { cwd: process.cwd(), env: { ...process.env, BB_DATA_DIR: data, BB_EMBEDDING_DISABLED: "1" }, stdio: "pipe", timeout: 120000 })
  const proj = join(data, "projects", readdirSync(join(data, "projects"))[0]!)
  const out = execFileSync("sqlite3", [join(proj, "brain.db"), "SELECT relationship_type || ' ' || target_external || ' ' || COALESCE(substr(target_symbol_id, length(project_id)+2),'NULL') || ' ' || COALESCE(json_extract(metadata,'$.bindingBasis'),'-') FROM brain_relationship WHERE relationship_type IN ('references','imports','calls');"], { encoding: "utf8" }).trim()
  console.log("==", name); console.log(out || "(none)")
}
test("default-as alias @/", {
  "tsconfig.json": JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } } }),
  "src/lib/f.ts": "export default function helper(){}\n",
  "src/c.ts": "import { default as X } from '@/lib/f'\nX()\n",
})
test("ambiguity: two exports same name in module", {
  "tsconfig.json": JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } } }),
  "src/lib/f.ts": "export function helper(){}\nexport namespace N { export function helper(){} }\n",
  "src/c.ts": "import { helper } from '@/lib/f'\nhelper()\n",
})
