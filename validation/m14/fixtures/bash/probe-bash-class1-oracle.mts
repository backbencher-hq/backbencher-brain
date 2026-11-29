/**
 * CLASS 1, PRICED BY AN ORACLE THAT IS NOT THE ARBITER.
 *
 * WHY. `classifyEdge` cannot refute a bash external claim (see `probe-bash-claim-refutability.mts`:
 * a false claim on a declared name reads `ambDeclOnly`), so the arbiter cannot say whether the
 * 27,254 class-1 edges are genuinely external. This asks a DIFFERENT authority — the shell itself —
 * using `bash -c 'type -t NAME'`, which answers `file` (a PATH program), `builtin`/`keyword` (the
 * interpreter), or nothing. That is the instrument the lane's own residue split used, and it is
 * independent of the key space, so agreement between the two is evidence and disagreement is a
 * finding.
 *
 * It is per DISTINCT NAME, not per edge, because `type -t` is a property of the name.
 *
 * Usage: npx tsx validation/m14/fixtures/bash/probe-bash-class1-oracle.mts <dump-file>
 */
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

const DUMP = process.argv[2]
if (!DUMP) { console.error("usage: probe-bash-class1-oracle.mts <dump-file>"); process.exit(2) }

const rows: { tgt: string }[] = []
for (const l of readFileSync(DUMP, "utf8").split("\n")) {
  if (!l.startsWith("DUMP\t")) continue
  const c = l.split("\t")
  if (c[1] === "BOUND" || c[1] !== "calls") continue
  rows.push({ tgt: c[3] ?? "" })
}
const isPath = (t: string): boolean => t.includes("/") || t.includes("\\")
const isDynamic = (t: string): boolean => t.includes("$") || /[\s{}`<>"']/.test(t)
const bare = rows.filter((r) => r.tgt.length > 0 && !isPath(r.tgt) && !isDynamic(r.tgt))
const counts = new Map<string, number>()
for (const r of bare) counts.set(r.tgt, (counts.get(r.tgt) ?? 0) + 1)

const verdict = (name: string): string => {
  try {
    const out = execFileSync("bash", ["-c", `type -t ${JSON.stringify(name)}`], { encoding: "utf8" }).trim()
    return out === "" ? "nothing" : out
  } catch {
    return "nothing"
  }
}
const byKind = new Map<string, { names: number; edges: number }>()
for (const [name, n] of counts) {
  const k = verdict(name)
  const e = byKind.get(k) ?? { names: 0, edges: 0 }
  e.names++; e.edges += n
  byKind.set(k, e)
}
console.log(`class-1 candidate population: ${bare.length} \`calls\` edges over ${counts.size} distinct bare names`)
console.log("")
console.log(`${"type -t".padEnd(10)} ${"names".padStart(6)} ${"edges".padStart(7)}  what it is`)
const what: Record<string, string> = {
  file: "a program on PATH — genuinely external to any project",
  builtin: "provided by the interpreter",
  keyword: "a shell keyword, not a call at all",
  alias: "an interactive alias (not a script's construct)",
  function: "a function DEFINED IN THIS MACHINE'S ENVIRONMENT — the oracle is contaminated here",
  nothing: "not resolvable on this host: a program this machine lacks, or a computed name",
}
for (const [k, v] of [...byKind.entries()].sort((a, b) => b[1].edges - a[1].edges)) {
  console.log(`${k.padEnd(10)} ${String(v.names).padStart(6)} ${String(v.edges).padStart(7)}  ${what[k] ?? ""}`)
}
