// Author: Muhammad Ishaq Khan
// GRPH-004 prover: does `Class.method` resolve? The graph's root resolver has
// three steps (exact-structural, exact-any-kind, containment) and NO qualified
// step, while bb_cross_language has a five-step ladder. This measures the gap.
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { getProjectId } from "../../../../src/cli/index"
import { indexProjectParallel } from "../../../../src/ast/parallel-indexer"
import { resolveGraphRootDetailed } from "../../../../src/intelligence/graph/graph-engine"

const SRC =
  "export class Widget {\n" +
  "  render(): number { return 1 }\n" +
  "  paint(): number { return 2 }\n" +
  "}\n" +
  "export class Panel {\n" +
  "  render(): number { return 3 }\n" +
  "}\n" +
  "export function standaloneRender(): number { return Widget.prototype.render() }\n"

async function main(): Promise<number> {
  const dir = mkdtempSync(path.join(tmpdir(), "grph004-"))
  mkdirSync(path.join(dir, "src"), { recursive: true })
  writeFileSync(path.join(dir, "src", "widget.ts"), SRC)
  const projectId = getProjectId(dir)
  await indexProjectParallel(projectId, dir, {})

  const probe = async (asked: string) => {
    const r: any = await resolveGraphRootDetailed(projectId, asked)
    return r.root
      ? { asked, root: r.root.name, type: r.root.symbolType, via: r.match, candidates: r.candidates }
      : { asked, root: null, via: null }
  }
  for (const asked of ["render", "Widget.render", "Panel.render", "Widget#render", "widget.Widget.render", "RENDER"]) {
    console.log(JSON.stringify(await probe(asked)))
  }
  return 0
}
main().then((c) => process.exit(c)).catch((e) => { console.error(e); process.exit(1) })
