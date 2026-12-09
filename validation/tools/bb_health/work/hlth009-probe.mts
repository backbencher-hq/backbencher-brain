// HLTH-009: does the CLI exit code follow the health answer it printed?
// Driven through the real `bb health` binary, not the provider, because the
// defect lived in cmdHealth's decision — the layer above the report.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"

const wsRoot = process.cwd()
const root = mkdtempSync(path.join(tmpdir(), "bb-hlth009-"))
mkdirSync(path.join(root, "src"), { recursive: true })
for (let i = 0; i < 6; i++) writeFileSync(path.join(root, "src", `f${i}.ts`), `export function fn${i}(): number {\n  return ${i}\n}\n`)

const env = { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: path.join(root, ".bbdata") }
const run = (args: string[]) => {
  try {
    const out = execFileSync("npx", ["tsx", "src/cli/index.ts", ...args], { cwd: wsRoot, env, encoding: "utf8", stdio: "pipe" })
    return { exit: 0, out }
  } catch (e: any) {
    return { exit: e.status ?? -1, out: String(e.stdout ?? "") + String(e.stderr ?? "") }
  }
}

// index it first
run(["index", root])
const cases: Array<[string, string[]]> = [
  ["default (undetermined)", ["health", root]],
  ["--integrity", ["health", root, "--integrity"]],
]
for (const [label, args] of cases) {
  const r = run(args)
  const head = (r.out.split("\n").find((l) => l.startsWith("health:")) ?? "no health line").slice(0, 90)
  console.log(JSON.stringify({ label, exit: r.exit, head }))
}
rmSync(root, { recursive: true, force: true })
process.exit(0)
