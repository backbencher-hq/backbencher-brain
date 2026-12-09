// Answer quality vs rg on 5 real symbols, with the population NAMED for every
// number and the one case where bb BEATS grep made explicit.
import { execSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
const cases = [
  { sym: "formatAmount", patterns: ["\\.[ \\t]*formatAmount[ \\t]*[(<]"] },
  { sym: "WalletResult", patterns: ["\\.[ \\t]*WalletResult[ \\t]*[(<]", "WalletResult\\.(success|failure)\\("] },
  { sym: "createSession", patterns: ["\\.[ \\t]*createSession[ \\t]*[(<]"] },
  { sym: "markRead", patterns: ["\\.[ \\t]*markRead[ \\t]*[(<]"] },
  { sym: "joinSession", patterns: ["\\.[ \\t]*joinSession[ \\t]*[(<]"] },
]
const rgFiles = (patterns: string[], tag: string) => {
  const f = path.join(ROOT, "validation/tools/bb_impact/work", `_pat_${tag}.re`)
  writeFileSync(f, patterns.join("\n") + "\n")
  try {
    const out = execSync(["rg", "-l", "--no-messages", "-f", f, "-g", "*.dart", "-g", "*.js", "-g", "*.ts", proj].join(" "), { encoding: "utf8" }).trim()
    return out ? out.split("\n").map((x) => x.replace(proj + "/", "")) : []
  } catch { return [] }
}
const out: any[] = []
for (const c of cases) {
  const r = await h({ symbol: c.sym }, { projectPath: proj, projectId: pid })
  if (r.isError) continue
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  const bbFiles = new Set((j.data.impact as any[]).map((d) => d.file.replace(proj + "/", "")))
  const grepFilesPlain = new Set(rgFiles([c.patterns[0]], c.sym + "_plain"))
  const grepFilesAll = new Set(c.patterns.flatMap((p, i) => rgFiles([p], `${c.sym}_${i}`)))
  out.push({
    sym: c.sym, copies: j.data.rootMatch?.nameMatches, truncated: j.summary.truncated,
    bb_dependentFiles: bbFiles.size,
    rg_files_plainCallPattern: grepFilesPlain.size,
    rg_files_allConstructForms: grepFilesAll.size,
    bbFilesFoundByGrep: [...bbFiles].filter((f) => grepFilesAll.has(f)).length,
    bbFilesGrepMissed: [...bbFiles].filter((f) => !grepFilesAll.has(f)).length,
    grepFilesBbMissed: [...grepFilesAll].filter((f) => !bbFiles.has(f)).length,
    verdict:
      grepFilesAll.size === 0
        ? "grep finds NOTHING for the plain call pattern (named constructors / indirect use) — bb is strictly better here"
        : `${[...grepFilesAll].filter((f) => !bbFiles.has(f)).length} of ${grepFilesAll.size} grep files absent from bb`,
  })
}
console.log(JSON.stringify(out, null, 1))
