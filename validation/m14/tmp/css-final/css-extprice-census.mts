/**
 * CSS LANE — THE MISPRICING OF `references`: an edge marked `isExternalTarget` whose target the
 * SAME PROJECT declares in a SIBLING file.
 *
 * ## Why this is the round's defect class and not a nit
 *
 * `pool-worker` attaches `isExternalTarget` to a dotless `var(--x)` read when THIS FILE declares
 * no `--x` (`processDeclaration`, CSS-D16). The marker's contract, stated in that code and read
 * by the arbiter's bucket 3, is "the target names nothing here and no project fact can answer
 * it" — a PRICED NON-RESOLUTION. But the analyzer only asked ONE FILE. A theme stylesheet two
 * files away declaring `:root { --sibonly: red }` is a project fact, and the marker then says
 * the opposite of what the project contains.
 *
 * So one class carries two populations whose PRICES differ:
 *
 *   PROJECT-DECLARED   a sibling file in the same repository declares the custom property.
 *                      The reference is REAL and the project ANSWERS it. Mislabeled external.
 *   NOT-DECLARED       no file in the repository declares it. Genuinely beyond the run — the
 *                      priced non-resolution the marker was built for.
 *
 * They must never share a class, and today they do.
 *
 * ## Rules honoured
 *
 * PRODUCTION `parseFile` for the published side; the population and the admission rule are the
 * arbiter's own (git ls-files, the router's three spellings, the 1 MiB cap). Zero regexes.
 *
 * USAGE: npx tsx validation/m14/tmp/css-final/css-extprice-census.mts [maxFiles]
 */
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, statSync, writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { detectLanguageFromPath } from "../../../../src/ast/language-detection"
import { parseFile } from "../../../../src/ast/pool-worker"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = ["css", "less", "sass"]
const CAP = 1024 * 1024
const LIMIT = Number(process.argv[2] ?? 0)

type F = { repo: string; abs: string; rel: string }
const files: F[] = []
const unreadableRepos: string[] = []
for (const repo of readdirSync(CR).sort()) {
  const rd = path.join(CR, repo)
  let rs: any
  try { rs = statSync(rd) } catch { continue }
  if (!rs.isDirectory()) continue
  let tracked: string[]
  try {
    tracked = execFileSync("git", ["-C", rd, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
  } catch { unreadableRepos.push(repo); continue }
  for (const rel of tracked) {
    const low = rel.toLowerCase()
    if (!EXTS.some((e) => low.endsWith(`.${e}`))) continue
    const abs = path.join(rd, rel)
    if (!existsSync(abs)) continue
    try { if (statSync(abs).size > CAP) continue } catch { continue }
    if (detectLanguageFromPath(rel) !== "css" && !low.endsWith(".sass") && !low.endsWith(".less")) continue
    files.push({ repo, abs, rel })
  }
}
files.sort((a, b) => (a.repo < b.repo ? -1 : a.repo > b.repo ? 1 : a.rel < b.rel ? -1 : 1))
const stride = LIMIT === 0 ? 1 : Math.max(1, Math.floor(files.length / LIMIT))
const picked: F[] = []
for (let i = 0; i < files.length && (LIMIT === 0 || picked.length < LIMIT); i += stride) picked.push(files[i])

/** The custom properties a file DECLARES, read from the analyzer's own published symbols.
 *  THE KEY IS `metadata.isCustomPropertyScope` + a `variable` kind, because `r.declarations`
 *  DOES NOT EXIST on a ParseResult (measured: keys are success, language, framework, fileHash,
 *  sizeBytes, lastModified, symbols, imports, relationships, exports, errors, metadata). The first
 *  version of this probe read `r.declarations` and got 0 over 1,295 files — an empty population
 *  that would have reported "0 mispriced" as a clean result. */
const projectProps = new Map<string, Map<string, Set<string>>>()  // repo -> prop -> files
const isDeclaredProp = (s: any): boolean =>
  s?.kind === "variable" && String(s.name ?? "").startsWith("--") && !String(s.name).includes(".")
let parsed = 0, failed = 0, degraded = 0
const relsByFile = new Map<string, any[]>()

for (const f of picked) {
  let r: any
  try { r = await parseFile(f.abs, f.repo, { projectRoot: path.join(CR, f.repo) } as any) } catch { failed++; continue }
  if (!r) { failed++; continue }
  parsed++
  if (r.fallback === true || r.metadata?.analysisVersion === "2.0-basic-fallback") degraded++
  let pm = projectProps.get(f.repo)
  if (!pm) projectProps.set(f.repo, (pm = new Map()))
  for (const s of (r.symbols ?? []) as any[]) {
    if (!isDeclaredProp(s)) continue
    const name = String(s.name ?? "")
    let set = pm.get(name)
    if (!set) pm.set(name, (set = new Set()))
    set.add(f.rel)
  }
  let list = relsByFile.get(f.abs)
  if (!list) relsByFile.set(f.abs, (list = []))
  for (const x of (r.relationships ?? []) as any[]) list.push(x)
}

let externalMarked = 0, projectDeclared = 0, notDeclared = 0, selfFileOnly = 0
const byName = new Map<string, number>()
const exFiles = new Set<string>()
const examples: string[] = []

for (const f of picked) {
  const rels = relsByFile.get(f.abs)
  if (!rels) continue
  for (const x of rels) {
    const md = (x.metadata ?? {}) as any
    if (md.isExternalTarget !== true) continue
    if (String(x.type) !== "references") continue
    const target = String(x.target ?? "")
    if (!target.startsWith("--") || target.includes(".")) continue
    externalMarked++
    const declared = projectProps.get(f.repo)?.get(target)
    if (declared && declared.size > 0) {
      if (declared.size === 1 && declared.has(f.rel)) { selfFileOnly++; continue }
      projectDeclared++
      byName.set(target, (byName.get(target) ?? 0) + 1)
      exFiles.add(f.abs)
      if (examples.length < 8) examples.push(`${f.repo}/${f.rel}  ${x.source} -> ${target}  declared in: ${[...declared].join(", ")}`)
    } else notDeclared++
  }
}

const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n)
// ── THE CONTROL, PLANTED AND REQUIRED TO FIRE ────────────────────────────────────────────────
// A census that reports 0 has to prove it could have reported otherwise. The fixture declares
// `--ctl` in one file and reads it in another, exactly the SIBLING-DECLARED shape, and the
// classifier below must bucket it there. If it does not, the instrument is broken and the
// numbers above are not evidence.
{
  const ctlRoot = mkdtempSync(path.join(tmpdir(), "css-ctl-"))
  const decl = path.join(ctlRoot, "decl.css")
  const use = path.join(ctlRoot, "use.css")
  writeFileSync(decl, `:root { --ctl: 1px; }\n`)
  writeFileSync(use, `.z { width: var(--ctl); }\n`)
  const dr: any = await parseFile(decl, "ctlrepo", { projectRoot: ctlRoot } as any)
  const ur: any = await parseFile(use, "ctlrepo", { projectRoot: ctlRoot } as any)
  const declaredThere = new Set<string>()
  for (const s of (dr?.symbols ?? []) as any[]) if (isDeclaredProp(s)) declaredThere.add(String(s.name))
  const marks = ((ur?.relationships ?? []) as any[]).filter((x: any) => (x.metadata ?? {}).isExternalTarget === true)
  const ctlName = marks.map((x: any) => String(x.target))[0]
  const fired = ctlName === "--ctl" && declaredThere.has("--ctl")
  console.log(`PLANTED CONTROL: a sibling-declared \`--ctl\` read must be seen as SIBLING-DECLARED — ${fired ? "PASS (control fired)" : "FAIL (instrument cannot see the class it reports on)"}`)
  console.log(`  declared there: ${[...declaredThere].join(",") || "(none)"} · marked external at the read: ${ctlName ?? "(none)"}`)
  console.log(``)
  if (!fired) process.exit(3)
}

console.log(`css references external-marker PRICING census`)
console.log(`population: parsed=${parsed} failed=${failed} degraded=${degraded} of ${picked.length} sampled (corpus has ${files.length})  maxFiles=${LIMIT}`)
if (unreadableRepos.length) console.log(`UNREADABLE repos (excluded, and SAID): ${unreadableRepos.join(", ")}`)
console.log(``)
console.log(`references rows carrying isExternalTarget on a dotless --x   ${externalMarked}`)
console.log(`  PROJECT-DECLARED  (sibling file declares it) WORTH FIXING ${projectDeclared}  across ${exFiles.size} files`)
console.log(`  NOT-DECLARED      (no file declares it) priced correctly ${notDeclared}`)
console.log(`  SELF-FILE-ONLY    (anomaly: marker set where own file sets it) ${selfFileOnly}`)
console.log(``)
console.log(`top mispriced names: ${top(byName, 10).map(([k, v]) => `${k}=${v}`).join(" · ") || "(none)"}`)
console.log(``)
for (const e of examples) console.log(`  ${e}`)
console.log(``)
// INSTRUMENT CONTROL: the NOT-DECLARED class must be non-empty, or the census cannot see the
// population it claims to separate. A zero on both sides is the empty-population shape.
const controlOK = notDeclared > 0 && projectDeclared > 0
console.log(`INSTRUMENT CONTROL (both sides non-empty, so the split is not empty-over-empty): ${controlOK ? "PASS" : "FAIL"}`)
process.exit(controlOK ? 0 : 3)
