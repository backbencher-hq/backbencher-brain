// Sweep harness: drives the real CLI door (node bin/bb tool) and records raw answers.
import { execFileSync } from "node:child_process"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const DIR = "<corpus-root>/bettercap"
type Call = { id: string; args: Record<string, unknown> }
const calls: Call[] = JSON.parse(process.argv[2])
const out: any[] = []
for (const c of calls) {
  const t0 = Date.now()
  let stdout = "", status = 0, stderr = ""
  try {
    stdout = execFileSync("node", ["bin/bb", "tool", "bb_search", "--dir", DIR, "--args", JSON.stringify(c.args)], {
      cwd: ROOT, encoding: "utf8", timeout: 120000,
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ROOT + "/.bbdata-readonly" },
    })
  } catch (e: any) {
    status = e.status ?? -1; stdout = String(e.stdout ?? ""); stderr = String(e.stderr ?? "")
  }
  out.push({ id: c.id, args: c.args, exit: status, ms: Date.now() - t0, stdout, stderr: stderr.slice(0, 2000) })
}
console.log(JSON.stringify(out, null, 2))
