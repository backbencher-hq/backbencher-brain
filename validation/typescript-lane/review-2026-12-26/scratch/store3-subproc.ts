import { mkdtempSync, writeFileSync, mkdirSync, readdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
function run(name: string, files: Record<string,string>) {
  const root = mkdtempSync(join(tmpdir(), "s3-ps-"))
  for (const [rel, body] of Object.entries(files)) { const abs = join(root, rel); mkdirSync(join(abs, ".."), { recursive: true }); writeFileSync(abs, body) }
  const data = join(root, "data"); mkdirSync(data, { recursive: true })
  execFileSync("npx", ["tsx", "src/cli/index.ts", "index", root, "--force"], { cwd: process.cwd(), env: { ...process.env, BB_DATA_DIR: data, BB_EMBEDDING_DISABLED: "1" }, stdio: "pipe", timeout: 120000 })
  const db = join(data, "projects", readdirSync(join(data, "projects"))[0]!, "brain.db")
  console.log("==", name, "->", execFileSync("sqlite3", [db, "SELECT COALESCE(json_extract(metadata,'$.bridgeEvidence.invokedLiteral'),'-') FROM brain_relationship WHERE bridge_mechanism='subprocess';"], { encoding: "utf8" }).trim() || "(none)")
}
run("spawnSync array", { "scripts/t.py": "def m(): pass\n", "src/run.ts": "import {spawnSync} from 'node:child_process'\nexport function main(){ return spawnSync('python3', ['scripts/t.py']) }\n" })
run("exec single string", { "scripts/t.py": "def m(): pass\n", "src/run.ts": "import {exec} from 'node:child_process'\nexport function main(){ return exec('python3 scripts/t.py') }\n" })
run("execFile array", { "scripts/t.py": "def m(): pass\n", "src/run.ts": "import {execFile} from 'node:child_process'\nexport function main(){ return execFile('python3', ['scripts/t.py']) }\n" })
