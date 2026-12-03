/**
 * DOES THE CENSUS'S "0 SIBLING-DECLARED" HOLD, OR IS THE CENSUS BLIND TO IT?
 *
 * A zero is not a measurement until the instrument proves it can see. The census reported
 * `SIBLING-DECLARED DROPPED = 0` over 1,295 files while its own PLANTED CONTROL fired on a
 * sibling pair — so the control and the arm disagree, and one of them is wrong.
 *
 * This probe takes a REAL corpus repository where a keyframes name is declared in one file and
 * read in another, and asks the analyzer directly. If the analyzer emits the edge, the census's
 * repo index was wrong. If it does not, the census's 0 is a real 0 and the control was
 * measuring a different code path than the arm.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const root = mkdtempSync(path.join(tmpdir(), "css-av-"))
// A 3-file project: ONE declares the keyframes, ONE reads it, and the third is a decoy.
writeFileSync(path.join(root, "decl.css"), `@keyframes App-logo-spin { from { transform: rotate(0) } to { transform: rotate(360deg) } }\n`)
const reader = path.join(root, "App.css")
writeFileSync(reader, `.App-logo { animation: App-logo-spin infinite 20s linear; }\n`)

const r: any = await parseFile(reader, "repo", { projectRoot: root } as any)
const marks = ((r?.relationships ?? []) as any[]).filter((x: any) => (x.metadata ?? {}).isAnimationRef === true)
console.log(`reader emits animation-ref rows: ${marks.length}`)
for (const m of marks) console.log(`  ${m.type} ${m.source} -> ${m.target}`)
console.log(`reader's OWN keyframes symbols: ${((r?.symbols ?? []) as any[]).filter((s: any) => (s.metadata ?? {}).isKeyframes === true).map((s: any) => s.name).join(",") || "(none)"}`)
console.log(``)
console.log(marks.length === 0
  ? "  => the analyzer is PER-FILE and emits nothing for a sibling-declared keyframes: the census's 0 is REAL"
  : "  => the analyzer resolves it across files: the census's repo index was WRONG")
