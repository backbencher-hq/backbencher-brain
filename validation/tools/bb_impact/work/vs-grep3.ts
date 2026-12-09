// HONEST recall vs rg. COUNT THE RIGHT POPULATION — the trap the graph lane proved:
// grep counts call SITES, the graph counts caller SYMBOLS, and a bare-name match
// counts DECLARATIONS too. Measured: a naive `\bmarkRead\b` gave 76 "sites" for
// markRead, most of them the 39 declarations and their overrides, NOT callers.
// So this matches a receiver-qualified CALL SITE only (`.name(` / `.name<`),
// and every uncovered site is then inspected against the source line before
// being called a miss.
import { execSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
const syms = process.argv.slice(2).length ? process.argv.slice(2) : ["WalletResult", "formatAmount", "markRead"]
for (const sym of syms) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  if (r.isError) { console.log(`${sym}: REFUSED`); continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const bbFiles = new Set((j.data.impact as any[]).map((d) => d.file.replace(proj + "/", "")))
  // Pattern FILE: no shell quoting can corrupt the regex.
  const patFile = path.join(ROOT, "validation/tools/bb_impact/work", `_pat_${sym}.re`)
  writeFileSync(patFile, `\\.[ \\t]*${sym}[ \\t]*[(<]`)
  let raw = ""
  try {
    raw = execSync(["rg", "-n", "--no-messages", "-f", patFile, "-g", "*.dart", "-g", "*.js", "-g", "*.ts", proj].join(" "), { encoding: "utf8" }).trim()
  } catch { raw = "" }
  const sites = raw ? raw.split("\n").map((l) => { const i = l.indexOf(":"); const f = l.slice(0, i); const ln = l.slice(i + 1).split(":")[0]; return { file: f.replace(proj + "/", ""), line: Number(ln) } }) : []
  const covered = sites.filter((s) => bbFiles.has(s.file))
  const uncovered = sites.filter((s) => !bbFiles.has(s.file))
  console.log(JSON.stringify({
    sym, copies: j.data.rootMatch?.nameMatches, truncated: j.summary.truncated,
    bbDependentFiles: bbFiles.size, rgCallSites: sites.length,
    rgCallSitesInBbFiles: covered.length,
    rgCallSitesNotInBbFiles: uncovered.length,
    examples: uncovered.slice(0, 5).map((s) => `${s.file}:${s.line}`),
  }))
}
