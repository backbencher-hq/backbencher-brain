/*
 * instantiates-mechanical-check.ts — every `instantiates` row, checked against its own source line,
 * over the whole population.
 *
 * The shared differential declares `instantiates` to have NO truth, so no gate can convict it, and this
 * lane's own oracle (`fixtures/c/probe-c-instantiates.ts`) is a FIXTURE battery (19/19). That left the
 * one label with a measured rate on 5,002 real files unexamined. This is the cheapest honest check that
 * can be made at that scale: an `instantiates <function> -> <Type>` row is published for a declaration
 * whose initializer ALLOCATES that type, so the source line at the row's `line_number` must contain
 * BOTH the type (as a cast or in the declaration) and the allocator call.
 *
 * WHAT THIS PROVES AND WHAT IT DOES NOT. It proves the payload is consistent with the line it names —
 * no row points at a place that does not mention its own type or its own allocator. It does NOT prove
 * the type is the allocation's subject (that is `probe-c-instantiates.ts`'s question, on fixtures), and
 * it deliberately accepts a cast form (`hist_node = (hist_tree_t*)calloc(1, …)`) as well as a declared
 * form (`struct S *p = malloc(…)`), because both are the construct the label exists for.
 *
 * Measured at the closing commit, whole population: 5,002 files · 182 rows · **182 confirmed (100.00%)**
 * · 0 with a missing allocator · 0 with a missing type. The first draft of this check compared the
 * FUNCTION name against the line and reported `confirmed=0` — 182 "failures" that were the check's own
 * error, which is why the endpoints are documented above rather than assumed.
 *
 * Run: BB_CORPUS_ROOT=~/bb_tests/repositories bun run script/m14/tmp/c-audit/instantiates-mechanical-check.ts
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CORPUS_ROOT = process.env.BB_CORPUS_ROOT ?? path.join(process.env.HOME ?? "", "bb_tests/repositories")
const SIZE_CAP = 1024 * 1024

const repos = readdirSync(CORPUS_ROOT, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith("."))
  .map((e) => path.join(CORPUS_ROOT, e.name))

let files = 0
let rows = 0
let confirmed = 0
let allocatorMissing = 0
let typeMissing = 0
const bad: string[] = []

for (const repoDir of repos) {
  const all: string[] = []
  const walk = (p: string): void => {
    for (const entry of readdirSync(p, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue
      const q = path.join(p, entry.name)
      if (entry.isDirectory()) walk(q)
      else if (q.endsWith(".c")) all.push(q)
    }
  }
  walk(repoDir)
  all.sort()
  for (const file of all) {
    if (statSync(file).size > SIZE_CAP) continue
    files++
    const src = readFileSync(file, "utf8")
    const lines = src.split("\n")
    const result: any = await parseFile(file, src)
    for (const rel of result.relationships ?? []) {
      if (String(rel.type) !== "instantiates") continue
      rows++
      const ln = Number(rel.line_number)
      // A wrapped initializer puts the allocator on the next line; a cast form puts the type there too,
      // so the window is the row's line plus the following one.
      const window = `${lines[ln - 1] ?? ""} ${lines[ln] ?? ""}`
      // THE SHAPE IS `instantiates <enclosing function> -> <Type>` with `metadata.allocator` naming the
      // call that allocated it, so the two facts to check on the line are the TYPE (the row's target)
      // and the ALLOCATOR (its own metadata). Checking the SOURCE (the function name) would be wrong
      // and would report every cast-form row as a failure — measured, and the reason this line reads
      // the metadata rather than guessing from the two endpoints.
      const allocator = String(rel.metadata?.allocator ?? "")
      const hasAllocator = allocator.length > 0 && window.includes(allocator)
      const hasType = window.includes(String(rel.target))
      if (hasAllocator && hasType) confirmed++
      else {
        if (!hasAllocator) allocatorMissing++
        if (!hasType) typeMissing++
        if (bad.length < 8) bad.push(`${path.basename(file)}@${ln} ${rel.source} <- ${rel.target} | ${(lines[ln - 1] ?? "").trim().slice(0, 90)}`)
      }
    }
  }
}

console.log(
  `whole population: files=${files} instantiates rows=${rows} mechanically confirmed=${confirmed} (${
    ((100 * confirmed) / Math.max(1, rows)).toFixed(2)
  }%) · allocator missing ${allocatorMissing} · type missing ${typeMissing}`,
)
for (const b of bad) console.log(`  ${b}`)
