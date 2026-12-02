/**
 * CSS LANE — THE ANIMATION-NAME DROP, MEASURED OVER THE WHOLE ADMITTED POPULATION.
 *
 * ## The defect class, in this lane's own shape
 *
 * `animation: spin` is a REFERENCE to a declaration named `spin` — a `@keyframes` block. The
 * analyzer emits the `uses` edge only when `ctx.keyframeNames[text]` is set, and
 * `collectKeyframeNames` walks ONE FILE. So the question "is this a reference" is answered by a
 * SPELLING MATCH AGAINST THIS FILE, not by what the PROJECT declares. A keyframes block in a
 * sibling stylesheet, or in no stylesheet at all, produces NO ROW — the edge does not exist, so
 * no gate column can count it and nothing can price it.
 *
 * ## Why the two populations must not share a class
 *
 *   SIBLING-DECLARED  another file in the SAME repository declares `@keyframes <name>`.
 *                     The reference is real AND answerable. Its absence is a FABRICATION.
 *   NOT-DECLARED      no file in the repository declares it. The reference is still real CSS
 *                     (a missing keyframes is a no-op, not a parse error) but nothing in the run
 *                     can answer it — the priced non-resolution, the same shape as `var(--x)`.
 *
 * Collapsing them would put a droppable defect and a declared limit in one bucket, which is the
 * error the brief names.
 *
 * ## Method
 *
 * The grammar finds the declarations (so the denominator is the LANGUAGE's, not the analyzer's),
 * the analyzer says which rows it emitted, and the keyframes index comes from published symbols.
 * A name is only a candidate when it is NOT one of CSS Animations L1's keyword tokens.
 *
 * USAGE: npx tsx validation/m14/tmp/css-final/css-anim-census2.mts [maxFiles]
 *        npx tsx validation/m14/tmp/css-final/css-anim-census2.mts --selftest   (control only)
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const EXTS = ["css", "less", "sass"]
const CAP = 1024 * 1024
const ARGS = process.argv.slice(2)
const SELFTEST = ARGS.includes("--selftest")
const LIMIT = Number(ARGS.find((a) => !a.startsWith("--")) ?? 0)

/** CSS Animations L1 §2: tokens that are never a keyframes name. Enumerated so it is checkable. */
const ANIM_KEYWORDS = new Set([
  "ease", "ease-in", "ease-out", "ease-in-out", "linear", "step-start", "step-end",
  "infinite", "normal", "reverse", "alternate", "alternate-reverse",
  "none", "forwards", "backwards", "both", "running", "paused",
  "initial", "inherit", "unset", "revert", "revert-layer", "auto", "linear()",
])

const wts: any = await import("web-tree-sitter")
const WSP = wts.Parser ?? wts.default
const WSL = wts.Language ?? wts.default?.Language
await WSP.init({ locateFile: () => path.join(process.cwd(), "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
const parser = new WSP()
parser.setLanguage(await WSL.load(readFileSync(path.join(process.cwd(), "wasm", "tree-sitter-css.wasm"))))

/** Every `animation` / `animation-name` declaration's VALUE TEXT, from the grammar. */
function animValues(src: string): string[] {
  const out: string[] = []
  const tree = parser.parse(src)
  const walk = (n: any): void => {
    if (n.type === "declaration") {
      let prop = ""
      let val = ""
      for (let i = 0; i < n.childCount; i++) {
        const c = n.child(i)
        if (!c) continue
        if (c.type === "property_name") prop = c.text.trim().toLowerCase()
        else if (c.type === "plain_value" || c.type === "value") val = val === "" ? c.text : val + " " + c.text
      }
      if (prop === "animation" || prop === "animation-name") {
        // The value is everything after the property name and the colon, read off the NODE text.
        const idx = n.text.indexOf(":")
        if (idx >= 0) out.push(n.text.slice(idx + 1).trim())
        else if (val !== "") out.push(val)
      }
    }
    for (let i = 0; i < n.childCount; i++) {
      const c = n.child(i)
      if (c) walk(c)
    }
  }
  walk(tree.rootNode)
  return out
}

/** Tokens of an animation value, split on the characters that separate animation terms. */
function animTokens(value: string): string[] {
  const toks: string[] = []
  let cur = ""
  let depth = 0
  let quote = ""
  for (const ch of value) {
    if (quote !== "") { if (ch === quote) quote = ""; cur += ch; continue }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue }
    if (ch === "(") depth++
    else if (ch === ")") depth--
    if ((ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === ",") && depth === 0) {
      if (cur.length > 0) { toks.push(cur); cur = "" }
      continue
    }
    cur += ch
  }
  if (cur.length > 0) toks.push(cur)
  return toks
}

/** The leading identifier of a token, lowercased; "" when it does not start with one. */
function ident(s: string): string {
  let out = ""
  for (const ch of s) {
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9") || ch === "-" || ch === "_") out += ch
    else break
  }
  return out.toLowerCase()
}

type F = { repo: string; abs: string; rel: string }
function discover(): F[] {
  const files: F[] = []
  for (const repo of readdirSync(CR).sort()) {
    const rd = path.join(CR, repo)
    let rs: any
    try { rs = statSync(rd) } catch { continue }
    if (!rs.isDirectory()) continue
    let tracked: string[]
    try {
      tracked = execFileSync("git", ["-C", rd, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 }).split("\0").filter(Boolean)
    } catch { continue }
    for (const rel of tracked) {
      const low = rel.toLowerCase()
      if (!EXTS.some((e) => low.endsWith(`.${e}`))) continue
      const abs = path.join(rd, rel)
      if (!existsSync(abs)) continue
      try { if (statSync(abs).size > CAP) continue } catch { continue }
      files.push({ repo, abs, rel })
    }
  }
  files.sort((a, b) => (a.repo < b.repo ? -1 : a.repo > b.repo ? 1 : a.rel < b.rel ? -1 : 1))
  return files
}

const isKeyframesSym = (s: any): boolean => (s?.metadata ?? {}).isKeyframes === true

// ── THE CONTROL, BEFORE THE MEASUREMENT ──────────────────────────────────────────────────────
// A census that reports a drop has to prove it can see the class it reports on. The fixture puts
// a keyframes in one file and the animation in ANOTHER, plus a name declared nowhere, plus a
// same-file pair that MUST emit. Every one of those three must be classified correctly or the
// instrument is broken and nothing below counts.
{
  const root = mkdtempSync(path.join(tmpdir(), "css-animctl-"))
  writeFileSync(path.join(root, "sib.css"), `@keyframes siblingkf { from { opacity: 0 } to { opacity: 1 } }\n`)
  writeFileSync(path.join(root, "own.css"), `@keyframes ownkf { from { opacity: 0 } to { opacity: 1 } }\n.own { animation: ownkf 1s; }\n`)
  const use = path.join(root, "use.css")
  writeFileSync(use, `.s { animation: siblingkf 1s; }\n.n { animation: declarednowhere 1s; }\n`)

  const ownRes: any = await parseFile(path.join(root, "own.css"), "ctlrepo", { projectRoot: root } as any)
  const ownEmitted = ((ownRes?.relationships ?? []) as any[]).some((x: any) => (x.metadata ?? {}).isAnimationRef === true)
  const useRes: any = await parseFile(use, "ctlrepo", { projectRoot: root } as any)
  const useEmitted = ((useRes?.relationships ?? []) as any[]).filter((x: any) => (x.metadata ?? {}).isAnimationRef === true).length

  const kf = new Set<string>()
  for (const n of ["own.css", "sib.css"]) {
    const r: any = await parseFile(path.join(root, n), "ctlrepo", { projectRoot: root } as any)
    for (const s of (r?.symbols ?? []) as any[]) if (isKeyframesSym(s)) kf.add(String(s.name))
  }
  const ownDeclares = new Set<string>()
  for (const s of (ownRes?.symbols ?? []) as any[]) if (isKeyframesSym(s)) ownDeclares.add(String(s.name))

  // The classifier's three verdicts, on the control's own three cases.
  const verdictOf = (name: string, inFile: Set<string>, inRepo: Set<string>): string =>
    inFile.has(name) ? "EMITTED-EXPECTED" : inRepo.has(name) ? "SIBLING-DECLARED" : "NOT-DECLARED"
  const vOwn = verdictOf("ownkf", ownDeclares, kf)
  const vSib = verdictOf("siblingkf", new Set<string>(), kf)
  const vNo = verdictOf("declarednowhere", new Set<string>(), kf)

  const ok =
    ownEmitted === true &&
    useEmitted === 0 &&
    vOwn === "EMITTED-EXPECTED" &&
    vSib === "SIBLING-DECLARED" &&
    vNo === "NOT-DECLARED"
  console.log(`PLANTED CONTROL (three cases, all must classify correctly) — ${ok ? "PASS (control fired)" : "FAIL"}`)
  console.log(`  own-file pair      emitted=${ownEmitted}  verdict=${vOwn}`)
  console.log(`  sibling-declared   emitted-in-use-file=${useEmitted}  verdict=${vSib}`)
  console.log(`  declared-nowhere   verdict=${vNo}`)
  console.log(``)
  if (!ok) { console.log("INSTRUMENT BROKEN — the numbers below would not be evidence. Refusing to report them."); process.exit(3) }
  if (SELFTEST) { console.log("--selftest: control only, no arm."); process.exit(0) }
}

// ── THE ARM ──────────────────────────────────────────────────────────────────────────────────
const all = discover()
const stride = LIMIT === 0 ? 1 : Math.max(1, Math.floor(all.length / LIMIT))
const picked: F[] = []
for (let i = 0; i < all.length && (LIMIT === 0 || picked.length < LIMIT); i += stride) picked.push(all[i])

// pass 1 — the keyframes each REPOSITORY declares, per FILE and per REPO
const repoKf = new Map<string, Set<string>>()
const fileKf = new Map<string, Set<string>>()
let parsed = 0, failed = 0, degraded = 0
for (const f of picked) {
  let r: any
  try { r = await parseFile(f.abs, f.repo, { projectRoot: path.join(CR, f.repo) } as any) } catch { failed++; continue }
  if (!r) { failed++; continue }
  parsed++
  if (r.fallback === true || r.metadata?.analysisVersion === "2.0-basic-fallback") degraded++
  let repo = repoKf.get(f.repo); if (!repo) repoKf.set(f.repo, (repo = new Set()))
  let file = new Set<string>()
  for (const s of (r.symbols ?? []) as any[]) if (isKeyframesSym(s)) { repo.add(String(s.name)); file.add(String(s.name)) }
  fileKf.set(f.abs, file)
}

// pass 2 — every animation declaration, and what the analyzer emitted for it
let animDecls = 0, emittedRows = 0, keywordTokens = 0, sameFile = 0
let siblingDropped = 0, nowhereDropped = 0
const siblingNames = new Map<string, number>()
const nowhereNames = new Map<string, number>()
const siblingFiles = new Set<string>()
const examples: string[] = []
let controlEmitted = 0

for (const f of picked) {
  let src = ""
  try { src = readFileSync(f.abs, "utf8") } catch { continue }
  const values = animValues(src)
  if (values.length === 0) continue
  let r: any
  try { r = await parseFile(f.abs, f.repo, { projectRoot: path.join(CR, f.repo) } as any) } catch { continue }
  if (!r) continue
  const emitted = ((r.relationships ?? []) as any[]).filter((x: any) => (x.metadata ?? {}).isAnimationRef === true)
  emittedRows += emitted.length
  const emittedTargets = new Set(emitted.map((x: any) => String(x.target).split("::").pop() ?? ""))
  const inFile = fileKf.get(f.abs) ?? new Set<string>()
  const inRepo = repoKf.get(f.repo) ?? new Set<string>()

  for (const v of values) {
    animDecls++
    for (const t of animTokens(v)) {
      const id = ident(t)
      if (id.length === 0) continue
      if (ANIM_KEYWORDS.has(id)) { keywordTokens++; continue }
      // A number/percentage token is a duration, delay or iteration count, not a name.
      if (id[0]! >= "0" && id[0]! <= "9") { keywordTokens++; continue }
      if (inFile.has(id)) { sameFile++; if (emittedTargets.has(id)) controlEmitted++; continue }
      if (inRepo.has(id)) {
        siblingDropped++
        siblingNames.set(id, (siblingNames.get(id) ?? 0) + 1)
        siblingFiles.add(f.abs)
        if (examples.length < 8) examples.push(`SIBLING  ${f.repo}/${f.rel}  animation:${id}  emitted=${emittedTargets.has(id)}`)
      } else {
        nowhereDropped++
        nowhereNames.set(id, (nowhereNames.get(id) ?? 0) + 1)
      }
    }
  }
}

const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k}=${v}`).join(" · ")
console.log(`css animation → @keyframes reference census`)
console.log(`population: parsed=${parsed} failed=${failed} degraded=${degraded} of ${picked.length} sampled (corpus has ${all.length})  maxFiles=${LIMIT}`)
console.log(``)
console.log(`animation declarations                ${animDecls}`)
console.log(`\`uses\` rows the analyzer emitted       ${emittedRows}`)
console.log(`non-name tokens (keywords, times)     ${keywordTokens}`)
console.log(`SAME-FILE name  (edge emitted)        ${sameFile}   edges confirmed=${controlEmitted}`)
console.log(`SIBLING-DECLARED  DROPPED             ${siblingDropped}   across ${siblingFiles.size} files`)
console.log(`NOT-DECLARED      priced non-resol.   ${nowhereDropped}`)
console.log(``)
console.log(`SIBLING top: ${top(siblingNames, 10) || "(none)"}`)
console.log(`NOWHERE top: ${top(nowhereNames, 10) || "(none)"}`)
console.log(``)
for (const e of examples) console.log(`  ${e}`)
console.log(``)
const split = siblingDropped > 0 && nowhereDropped > 0
console.log(`SPLIT IS NOT EMPTY-OVER-EMPTY (both sides measured): ${split ? "PASS" : "FAIL — one side is zero, so the split is not a split"}`)
process.exit(split ? 0 : 4)
