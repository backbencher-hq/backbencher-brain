// Author: Muhammad Ishaq Khan
// WHAT THIS FILE IS — the PER-LANGUAGE TRUSTWORTHINESS prover. The question it
//   answers is the one that decides whether a `bb_graph` answer can be trusted on
//   a given language:
//
//       for a REAL hub symbol, does `totalCallers` agree with what `rg` finds?
//
//   The graph counts STORED RESOLVED edges; `rg` counts TEXTUAL call sites. They
//   measure different things and are allowed to differ — but a graph that reports
//   a small fraction of grep's sites is UNDER-REPORTING a caller census, and a
//   reader who does not know the rate will believe the number.
//
//   The comparison is deliberately conservative in the GRAPH's favour: grep counts
//   every textual occurrence (including the declaration, comments and unrelated
//   same-named methods in other classes), so the expected direction of the gap is
//   grep > graph. What matters is the SIZE of the gap per language.
//
// WHICH TOOL IT SERVES — bb_graph (read). Produces the per-language table the
//   tool's own documentation must caveat itself with.
// Run: BB_DATA_DIR=<ws>/validation/tools/_grph3-ml npx tsx <this> <projectDir> <fileExt> [maxSymbols]
//   Exit 0 always (this MEASURES; it does not assert a threshold).
import { execFileSync } from "node:child_process"
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"

const DIR = process.argv[2]
const EXT = process.argv[3]
const MAX = Number(process.argv[4] ?? 8)

function rgCount(pattern: string, glob: string): number {
  try {
    // `--count-matches` counts occurrences, not matching lines: one line can hold
    // two calls and a line count would under-count grep's own evidence.
    const out = execFileSync("rg", ["--count-matches", "--no-messages", "-g", glob, pattern, DIR], {
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    })
    // Output is one `path:count` line per file.
    return out.trim().split("\n").filter(Boolean).reduce((n, line) => n + Number(line.split(":").pop() ?? 0), 0)
  } catch (e: any) {
    if (e.status === 1) return 0 // ripgrep: 1 = no matches, not an error
    return -1
  }
}

async function main(): Promise<number> {
  const projectId = getProjectId(DIR)
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  // The hub symbols: the ones real answers are worth most for.
  const hubs = raw.prepare(`
    SELECT b.name AS name, b.symbol_type AS kind, COUNT(*) AS n
      FROM brain_relationship r
      JOIN brain_symbol b ON b.id = r.target_symbol_id AND b.project_id = r.project_id
     WHERE r.project_id = ? AND r.relationship_type = 'calls'
     GROUP BY b.name, b.symbol_type
     ORDER BY n DESC
     LIMIT ?
  `).all(projectId, MAX) as any[]

  const glob = `*.${EXT}`
  const rows: Array<Record<string, any>> = []
  for (const hub of hubs) {
    // A bare-name call-site pattern. Word-bounded so `New` does not match `Newest`,
    // and allowing a receiver (`x.New(` / `pkg.New(`) which is how a method is
    // called in every language here.
    const pattern = `\\b${hub.name.replace(/[$]/g, "\\$")}\\s*\\(`
    const grep = rgCount(pattern, glob)
    // TWO different populations, and conflating them is the measurement error the
    // first run of this prover made:
    //   pickedCallers        the ONE copy the resolver picked
    //   callersAcrossCopies  every same-named copy, counted (never unioned)
    // `rg` counts the WHOLE project's textual sites, so the honest comparison is
    // against `callersAcrossCopies` — otherwise a name with 15 copies looks like a
    // 2-of-195 failure when the payload already declared the 161.
    let picked = 0
    let across = 0
    let nameMatches = 0
    try {
      const r: any = await graphTraversal(projectId, hub.name, { direction: "callers", maxDepth: 1, relationshipTypes: ["calls"] })
      picked = r.callers.length
      nameMatches = r.summary?.crossCopy?.nameMatches ?? 1
      across = r.summary?.crossCopy?.callersAcrossCopies ?? picked
    } catch {
      picked = -1
    }
    rows.push({
      symbol: hub.name, kind: hub.kind, stored: hub.n, copies: nameMatches,
      rgSites: grep, picked, across,
      ratio: grep > 0 && across > 0 ? Number((across / grep).toFixed(2)) : null,
    })
  }

  console.log(`\nPROJECT: ${DIR}\nLANGUAGE GLOB: ${glob}\n`)
  console.log("symbol              kind      copies  rgSites  picked  across  ratio")
  for (const r of rows) {
    console.log(
      `${String(r.symbol).padEnd(19)} ${String(r.kind).padEnd(9)} ${String(r.copies).padStart(6)}  ${String(r.rgSites).padStart(7)}  ${String(r.picked).padStart(6)}  ${String(r.across).padStart(6)}  ${String(r.ratio ?? "-").padStart(5)}`,
    )
  }
  const comparable = rows.filter((r) => r.ratio !== null)
  const totalRg = comparable.reduce((n, r) => n + r.rgSites, 0)
  const totalGraph = comparable.reduce((n, r) => n + r.across, 0)
  console.log(`\nAGGREGATE over ${comparable.length} comparable hubs: graph(across copies) ${totalGraph} / rg ${totalRg} = ${totalRg > 0 ? (totalGraph / totalRg).toFixed(3) : "n/a"}`)
  console.log("(grep counts textual sites incl. declarations/comments/other classes; the graph counts")
  console.log(" stored resolved edges — a ratio well under 1 means the caller census UNDER-reports.)")
  return 0
}
main().then((c) => process.exit(c)).catch((e) => { console.error(e); process.exit(1) })
