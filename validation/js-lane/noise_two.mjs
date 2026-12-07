// The two rows Fix 2 could have deleted (a bare read named `type`/`text`, in pool-worker's
// NOISE_TARGET_FAMILIES): do they still reach the pipeline? Fix 1 turns both into binding claims,
// and a binding-key target is exempt from the noise guard (pool-worker.ts:1422 `bindingKeyTarget`).
import * as path from "node:path"
const ROOT = "<corpus-root>/mcp/backbencher-brain"
const { parseFile } = await import(path.join(ROOT, "src/ast/pool-worker.ts"))
for (const [rel, line, want] of [["validation/tools/bb_patterns/external-repo/probes/probe-r1-reverify.mjs", 141, "type"],
                                 ["validation/tools/bb_patterns/external-repo/probes/probe-r5-source-oracle.mjs", 94, "text"]]) {
  const abs = path.join(ROOT, rel)
  const r = await parseFile(abs, path.dirname(abs), { projectRoot: path.dirname(abs), admittedExtensions: ["mjs"] })
  const hit = (r?.relationships ?? []).filter((x) => (x.line_number ?? 0) === line && String(x.target ?? "").split("\u0000").pop() === want)
  console.log(rel, "line", line, "->", JSON.stringify(hit.map((x) => ({ t: x.target, uses: x.type }))))
}
