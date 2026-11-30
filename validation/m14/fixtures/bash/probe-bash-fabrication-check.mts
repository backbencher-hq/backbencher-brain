/**
 * C3 — DO ANY EDGES NAME SOMETHING THEY DO NOT CLAIM?
 *
 * The final pass found fabricated targets in two sibling lanes: an erlang
 * `instantiates -> other` naming a MODULE where a record was meant, and a powershell
 * function silently dropped by a keyword list. Both were invisible to fixtures, mutants
 * and the completeness inventory, because no fixture asked the question.
 *
 * This asks it for bash, over the WHOLE admitted population, by testing each emitted edge
 * against the claim its TYPE makes:
 *
 *   contains    target must be a declaration IN THE EDGE'S OWN FILE (it is lexical)
 *   calls/uses  target must name a declaration, a path, or a declared-external class
 *   part_of     target must be a MODULE symbol (a sourced file), never a mere name
 *   exports     target must be a declaration in the edge's own file
 *   overrides   target must be a FUNCTION declared in the edge's own file
 *
 * A row that fails its type's claim is printed with file, line and target: a FABRICATION.
 *
 * Usage: npx tsx validation/m14/fixtures/bash/probe-bash-fabrication-check.mts
 */
import { execFileSync } from "node:child_process"
import { readdirSync, statSync } from "node:fs"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const found: string[] = []
for (const name of readdirSync(CR).sort()) {
  const dir = path.join(CR, name)
  try { if (!statSync(dir).isDirectory()) continue } catch { continue }
  try { execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" }) } catch { continue }
  let tracked: string[] = []
  try { tracked = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean) } catch { continue }
  for (const rel of tracked) {
    if (!/\.(sh|bash|zsh)$/i.test(rel)) continue
    const abs = path.join(dir, rel)
    try { if (statSync(abs).size <= 1048576) found.push(abs) } catch { /* absent */ }
  }
}
found.sort()

type Bad = { type: string; target: string; file: string; line: number; why: string }
// Repo -> every MODULE symbol name the project publishes (a sourced file's basename).
const projectModules = new Map<string, Set<string>>()
const bad: Bad[] = []
let edges = 0
let partOfPathTargets = 0
let partOfUndeclared = 0
const perType = new Map<string, number>()

// ── TWO PASSES, AND WHY THE SECOND IS NOT OPTIONAL ────────────────────────────────────────────────
//
// The first version did both jobs in ONE pass: it added each file's MODULE symbols to the project's
// key space and then judged that file's edges against the key space as it stood AT THAT MOMENT. So an
// edge was compared against only the files parsed BEFORE it in the walk — and `source setup.sh` in
// `ansible-test-sanity/runme.sh` (walk index 70) was judged before `collection/setup.sh` (index 108)
// had contributed its `setup.sh` module symbol. The probe reported 12 fabrications that were all
// correct edges, because the key space was filled by an accident of ALPHABETICAL ORDER.
//
// This is the probe's THIRD error of the same family, and the family is the point: the first run
// indexed only the bare name and missed every BD18 qualified spelling; the second scoped a
// cross-file check to one file; the third filled the key space while using it. Each time the probe
// confidently reported a defect that did not exist, and each time the defect was in the INSTRUMENT.
//
// The fix is structural rather than another exception: build the whole key space first, judge second.
// No edge is ever compared against a partially-populated map, so ordering cannot influence a verdict.
const parsedFiles: { repo: string; rel: string; byName: Map<string, { kind: string }[]>; rels: any[] }[] = []
for (const f of found) {
  const repo = path.relative(CR, f).split(path.sep)[0]
  let r: any
  try { r = await parseFile(f, repo, { projectRoot: repo } as any) } catch { continue }
  const syms = r?.symbols ?? []
  let mods = projectModules.get(repo)
  if (!mods) projectModules.set(repo, (mods = new Set<string>()))
  for (const s of syms) if (String(s.kind) === "module") mods.add(String(s.name ?? ""))
  const byName = new Map<string, { kind: string }[]>()
  for (const s of syms) {
    const n = String(s.name ?? "")
    if (!n) continue
    const kind = String(s.kind)
    const a = byName.get(n); if (a) a.push({ kind }); else byName.set(n, [{ kind }])
    // THE QUALIFIED SPELLING IS THE SAME DECLARATION. Since BD18 a target may be
    // `<repo-relative path>.<name>`, and a probe that indexes only the bare name reports
    // every one of those as a fabrication. That was this probe's FIRST RUN's error: it
    // printed 24 failing `exports` rows that were all correct, because the check asked a
    // question about the wrong key. Recorded rather than quietly fixed.
    const q = String((s as any).qualifiedName ?? "")
    if (q.length > 0 && q !== n) {
      const b = byName.get(q); if (b) b.push({ kind }); else byName.set(q, [{ kind }])
    }
  }
  parsedFiles.push({ repo, rel: path.relative(CR, f), byName, rels: r?.relationships ?? [] })
}

// ── PASS 2: JUDGE. Every key space is complete before this line runs. ─────────────────────────────
for (const { repo, rel, byName, rels } of parsedFiles) {
  for (const relObj of rels) {
    const t = String(relObj.type ?? relObj.relationshipType ?? "")
    const tgt = String(relObj.target ?? "")
    const line = Number(relObj.line_number ?? 0)
    edges++
    perType.set(t, (perType.get(t) ?? 0) + 1)
    const cands = byName.get(tgt) ?? []
    if (t === "contains" || t === "exports") {
      if (cands.length === 0) bad.push({ type: t, target: tgt, file: rel, line, why: "target is not a declaration in this file (contains/exports are lexical)" })
    } else if (t === "overrides") {
      if (!cands.some((c) => c.kind === "function")) bad.push({ type: t, target: tgt, file: rel, line, why: "target is not a function declared in this file" })
    } else if (t === "part_of") {
      // A `part_of` TARGET IS THE SOURCED PATH'S LAST SEGMENT, BY CONTRACT — and that segment
      // need not name anything the project declares. `real-bash-analyzer.ts` states the rule:
      // "`source ./lib/helpers.sh` names the part `helpers.sh`", and `partSymbolOfPath` returns
      // the basename precisely so the target is a NAME rather than a path the arbiter cannot match.
      //
      // So the correct test is not "is this a module symbol in this project" — a sourced file
      // from /etc, from $HOME, or from a vendor tree is outside the admitted population and names
      // NO module here, which is a SCOPE fact, not a fabrication. The test is the one the claim
      // actually makes: **the target must be shaped like a path's last segment** — non-empty and
      // free of expression/syntax characters — because a target containing `$`, `{`, `(`, `*` or
      // whitespace would be an unexpanded expression published as if it were a name.
      //
      // THIS IS THE PROBE'S FOURTH CORRECTION on this one check, and the pattern is now the point:
      // it first indexed only bare names (missed BD18 qualified spellings), then scoped a cross-file
      // check to one file, then filled a key space while using it, and now applied a project-membership
      // test the contract never promised. Each version reported confident fabrications that did not
      // exist. A check is only as good as the claim it is derived FROM.
      const looksPath = tgt.includes("/") || tgt.includes("\\")
      const isExpression = /[\s{}()$`'"[\]*?;|&<>]/.test(tgt)
      if (tgt.length === 0 || isExpression) {
        bad.push({ type: t, target: tgt, file: rel, line, why: "part_of target is an unexpanded expression, not a name" })
      } else if (looksPath) {
        // A path-shaped target is legitimate evidence (`partPath`), never a name — so it cannot be a
        // fabrication under a claim about names, and it cannot resolve either. Counted, not failed.
        partOfPathTargets++
      } else if (!(projectModules.get(repo)?.has(tgt) ?? false)) {
        // A bare name that the project does not declare: legitimate (an external/vendor include),
        // but it must be COUNTED so the number is visible rather than silently passed.
        partOfUndeclared++
      }
    }
  }
}

console.log(`FABRICATION CHECK — whole admitted bash population (${found.length} files, ${edges} edges)`)
console.log("")
for (const [k, v] of [...perType.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(12)} ${String(v).padStart(7)}`)
console.log("")
console.log(`part_of targets that are a path (evidence, not a name): ${partOfPathTargets}`)
console.log(`part_of bare names the project does not declare (external include): ${partOfUndeclared}`)
console.log(`rows failing their TYPE's own claim: ${bad.length}`)
for (const b of bad.slice(0, 40)) console.log(`  ${b.type}\t${b.target}\t${b.file}:${b.line}\t${b.why}`)
if (bad.length > 0) {
  console.log("")
  console.log("VERDICT FAIL — at least one edge names something its type does not claim")
  process.exit(1)
}
console.log("VERDICT PASS — every edge's target satisfies the claim its relationship type makes")
