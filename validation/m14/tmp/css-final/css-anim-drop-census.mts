/**
 * CSS LANE — the `animation:` → `@keyframes` reference drop, MEASURED over the whole admitted
 * population rather than argued from one probe.
 *
 * ## The question
 *
 * `processDeclaration` emits a `uses` edge for `animation: <name>` ONLY when
 * `ctx.keyframeNames[text]` is set — and `collectKeyframeNames` walks ONE file. So a name
 * whose `@keyframes` block lives in a SIBLING file, or in no file at all, produces NO ROW.
 * That is the fleet's defect class in its first shape: an edge that ought to exist is
 * simply absent, so no gate column can count it.
 *
 * ## Two classes, and they must never share one, because their PRICES differ
 *
 *   SIBLING-DECLARED   some OTHER file in the SAME repository declares `@keyframes <name>`.
 *                      A real reference this analyzer drops. This is the fabrication.
 *   NOT-DECLARED       NO file in the repository declares it. The reference is real in CSS
 *                      (a missing keyframes is a no-op animation, not a parse error) but
 *                      nothing in the run can answer it — the `var(--x)` residual class.
 *
 * A token is only counted as a NAME when it is NOT one of the animation keyword tokens the
 * language defines (`ease`, `infinite`, `alternate`, …). That vocabulary is CSS's, not this
 * probe's guess, and it is enumerated in ANIM_KEYWORDS below so the count is checkable.
 *
 * ## Rules honoured
 *
 * PRODUCTION `parseFile` for the published side. Zero regular expressions.
 *
 * USAGE: npx tsx validation/m14/tmp/css-final/css-anim-drop-census.mts [maxFiles]
 */
import { readFileSync, readdirSync, statSync } from "node:fs"
import * as path from "node:path"
import { detectLanguageFromPath } from "../../../../src/ast/language-detection"
import { parseFile } from "../../../../src/ast/pool-worker"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const WASM = path.join(process.cwd(), "node_modules", "tree-sitter-css", "tree-sitter-css.wasm")
const SIZE_CAP = 1024 * 1024
const LIMIT = Number(process.argv[2] ?? 0)

/**
 * CSS Animations L1 §2 `<single-animation>` — the tokens that are a TIMING FUNCTION, an
 * ITERATION COUNT, a DIRECTION, a FILL MODE or a PLAY STATE, never a keyframes name. This is
 * the language's own vocabulary; a token absent from it is treated as a name candidate.
 */
const ANIM_KEYWORDS = new Set<string>([
  "ease", "ease-in", "ease-out", "ease-in-out", "linear", "step-start", "step-end",
  "infinite", "normal", "reverse", "alternate", "alternate-reverse",
  "none", "forwards", "backwards", "both", "running", "paused",
  "initial", "inherit", "unset", "revert", "revert-layer", "auto",
])

type F = { repo: string; abs: string; rel: string }
const files: F[] = []
for (const repo of readdirSync(CR).sort()) {
  const rd = path.join(CR, repo)
  let rs: any
  try { rs = statSync(rd) } catch { continue }
  if (!rs.isDirectory()) continue
  const stack: string[] = [rd]
  while (stack.length > 0) {
    const dir = stack.pop() as string
    let ents: any[]
    try { ents = readdirSync(dir, { withFileTypes: true }) as any } catch { continue }
    for (const e of ents) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === ".git") continue
        stack.push(p)
      } else if (e.isFile()) {
        let st: any
        try { st = statSync(p) } catch { continue }
        if (st.size > SIZE_CAP) continue
        const rel = path.relative(rd, p)
        if (detectLanguageFromPath(rel) === "css") files.push({ repo, abs: p, rel })
      }
    }
  }
}
files.sort((a, b) => (a.repo < b.repo ? -1 : a.repo > b.repo ? 1 : a.rel < b.rel ? -1 : 1))
const stride = LIMIT === 0 ? 1 : Math.max(1, Math.floor(files.length / LIMIT))
const picked: F[] = []
for (let i = 0; i < files.length && (LIMIT === 0 || picked.length < LIMIT); i += stride) picked.push(files[i])

/** Pure character walk: the leading identifier of a value token, lowercased. */
function ident(s: string): string {
  let out = ""
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "-") out += c
    else break
  }
  return out.toLowerCase()
}

const relsOf = (r: any): any[] => (r?.relationships ?? []) as any[]

async function main(): Promise<void> {
  // ── pass 1: every `@keyframes` name each REPOSITORY declares ──────────────────
  const repoKf = new Map<string, Set<string>>()
  for (const f of picked) {
    let r: any
    try { r = await parseFile(f.abs, f.repo, { projectRoot: path.join(CR, f.repo) } as any) } catch { continue }
    if (!r) continue
    let set = repoKf.get(f.repo)
    if (!set) repoKf.set(f.repo, (set = new Set()))
    for (const s of (r.symbols ?? []) as any[]) {
      if ((s.metadata ?? {}).isKeyframes === true) set.add(String(s.name))
    }
  }

  // ── pass 2: every `animation` declaration, and what the analyzer did with it ──
  let animDecls = 0, emitted = 0, sibling = 0, nowhere = 0, keywordish = 0
  const siblingNames = new Map<string, number>()
  const nowhereNames = new Map<string, number>()
  const siblingFiles = new Set<string>()
  let parsed = 0, failed = 0, degraded = 0
  const examples: string[] = []

  for (const f of picked) {
    let r: any
    try { r = await parseFile(f.abs, f.repo, { projectRoot: path.join(CR, f.repo) } as any) } catch { failed++; continue }
    if (!r) { failed++; continue }
    parsed++
    if (r.fallback === true || r.metadata?.analysisVersion === "2.0-basic-fallback") degraded++
    const rels = relsOf(r)
    const emittedAnim = rels.filter((x) => (x.metadata ?? {}).isAnimationRef === true)
    emitted += emittedAnim.length
    const inFile = new Set<string>()
    for (const s of (r.symbols ?? []) as any[]) if ((s.metadata ?? {}).isKeyframes === true) inFile.add(String(s.name))
    const publishedEdges = new Set<string>()
    for (const x of emittedAnim) publishedEdges.add(String(x.target))
    // Every name the file publishes ANY symbol under — the target must not be one of these.
    const publishedNames = new Set<string>()
    for (const s of (r.symbols ?? []) as any[]) publishedNames.add(String(s.name))

    for (const decl of (r.declarations ?? []) as any[]) {
      const prop = String(decl.property ?? "").trim().toLowerCase()
      if (prop !== "animation" && prop !== "animation-name") continue
      animDecls++
      const val = String(decl.value ?? "")
      // Split the value on the characters that SEPARATE animation tokens.
      let tok = ""
      const toks: string[] = []
      for (let i = 0; i <= val.length; i++) {
        const c = i < val.length ? val[i]! : " "
        if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === ",") { if (tok.length > 0) { toks.push(tok); tok = "" } }
        else tok += c
      }
      for (const t of toks) {
        const id = ident(t)
        if (id.length === 0) continue
        if (ANIM_KEYWORDS.has(id)) { keywordish++; continue }
        if (inFile.has(id)) continue
        const projectDeclares = repoKf.get(f.repo)?.has(id) === true
        if (projectDeclares) {
          sibling++
          siblingNames.set(id, (siblingNames.get(id) ?? 0) + 1)
          siblingFiles.add(f.abs)
          if (examples.length < 6) examples.push(`SIBLING  ${f.repo}/${f.rel}  animation:${id}  (edge emitted: ${publishedEdges.has(id)})`)
        } else {
          nowhere++
          nowhereNames.set(id, (nowhereNames.get(id) ?? 0) + 1)
        }
      }
    }
  }

  const top = (m: Map<string, number>, n: number) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n)
  const ctrl = examples.some((e) => e.includes("edge emitted: true"))
  console.log(`css animation→@keyframes drop census`)
  console.log(`population: parsed=${parsed} failed=${failed} degraded=${degraded} of ${picked.length} sampled (corpus has ${files.length})  maxFiles=${LIMIT}`)
  console.log(``)
  console.log(`animation declarations seen          ${animDecls}`)
  console.log(`\`uses\` rows the analyzer emitted      ${emitted}`)
  console.log(`keyword tokens skipped (not names)   ${keywordish}`)
  console.log(`SIBLING-DECLARED  real refs DROPPED  ${sibling}  across ${siblingFiles.size} files`)
  console.log(`NOT-DECLARED      priced non-resol.  ${nowhere}`)
  console.log(``)
  console.log(`SIBLING top: ${top(siblingNames, 10).map(([k, v]) => `${k}=${v}`).join(" · ") || "(none)"}`)
  console.log(`NOWHERE top: ${top(nowhereNames, 10).map(([k, v]) => `${k}=${v}`).join(" · ") || "(none)"}`)
  console.log(``)
  for (const e of examples) console.log(`  ${e}`)
  console.log(``)
  console.log(`INSTRUMENT CONTROL — a SIBLING example whose edge was emitted (must be FALSE for a real drop): ${ctrl}`)
  process.exit(0)
}
await main()
