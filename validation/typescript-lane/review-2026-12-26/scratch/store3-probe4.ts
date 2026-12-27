// type-only alias through tsconfig path alias — end-to-end on a temp fixture
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
const root = mkdtempSync(join(tmpdir(), "s3-type-"))
mkdirSync(join(root, "src/lib"), { recursive: true })
writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } } }))
writeFileSync(join(root, "src/lib/f.ts"), "export interface Foo { x: number }\nexport const VAL = 1\n")
writeFileSync(join(root, "src/client.ts"), "import type { Foo as Bar } from '@/lib/f'\nexport function f(x: Bar): number { return 1 }\n")
const data = join(root, "data"); mkdirSync(data, { recursive: true })
execFileSync("npx", ["tsx", "src/cli/index.ts", "index", root, "--force"], { cwd: process.cwd(), env: { ...process.env, BB_DATA_DIR: data, BB_EMBEDDING_DISABLED: "1" }, stdio: "pipe", timeout: 120000 })
import { readdirSync } from "node:fs"
const proj = join(data, "projects", readdirSync(join(data, "projects"))[0]!)
execFileSync("sqlite3", [join(proj, "brain.db"), "SELECT relationship_type || ' ' || target_external || ' ' || COALESCE(substr(target_symbol_id, length(project_id)+2),'NULL') || ' ' || COALESCE(json_extract(metadata,'$.bindingBasis'),'-') FROM brain_relationship WHERE relationship_type IN ('references','imports');"], { stdio: "inherit" })
