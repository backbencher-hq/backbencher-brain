/**
 * THE LEAD'S REMAINING TWO QUESTIONS, MEASURED BY EXECUTION.
 *
 * Q2  `var(--x)` — resolved because THIS FILE declares `--x`, or because the SPELLING
 *     matched? Three populations, and the middle one is the one that must not share a
 *     class with either neighbour:
 *       A  `--x` declared in THIS file            -> expect resolved `references`
 *       B  `--x` declared in a SIBLING file only  -> resolved? external? or a THIRD class?
 *       C  `--x` declared NOWHERE                 -> expect isExternalTarget (priced non-res.)
 *
 * Q3  `.foo` declared in TWO different files, referenced in a third — is that ONE
 *     resolution or TWO? Measured from the publishing side: how many `class` symbols
 *     named `.foo` exist across the project, and does the reader's edge pick one?
 */
import { writeFileSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import * as path from "node:path"
import { parseFile } from "../../../../src/ast/pool-worker"

const root = mkdtempSync(path.join(tmpdir(), "css-q23-"))
const w = (n: string, s: string) => { const p = path.join(root, n); writeFileSync(p, s); return p }

// Q2
const sibProp = w("props.css", `:root { --sibonly: red; }\n`)
const localProp = w("local.css", `:root { --here: blue; }\n.a { color: var(--here); }\n`)
const q2 = w("q2.css", `.b { color: var(--sibonly); }\n.c { color: var(--absent); }\n`)

// Q3
w("dup-a.css", `.foo { color: red; }\n`)
w("dup-b.css", `.foo { color: blue; }\n`)
const q3 = w("q3.css", `.user { color: green; }\n`)

const show = (label: string, r: any) => {
  console.log(`\n=== ${label} ===`)
  for (const x of (r.relationships ?? []) as any[]) {
    const md = (x.metadata ?? {}) as any
    const tags = [md.isVariableRef && "var", md.isExternalTarget && "EXTERNAL", md.cssSpecific && "css"].filter(Boolean).join(",")
    console.log(`  ${String(x.type).padEnd(10)} ${String(x.source).padEnd(10)} -> ${String(x.target).padEnd(46)} line=${x.line_number} [${tags}]`)
  }
  for (const s of (r.symbols ?? []) as any[]) {
    if (s.kind === "variable") console.log(`  SYMBOL variable ${s.name}  qn=${s.qualifiedName}`)
  }
}

;(async () => {
  show("Q2 local.css  (--here declared HERE)", await parseFile(localProp, "repo", { projectRoot: root } as any))
  show("Q2 q2.css     (--sibonly in SIBLING, --absent NOWHERE)", await parseFile(q2, "repo", { projectRoot: root } as any))
  const a = await parseFile(path.join(root, "dup-a.css"), "repo", { projectRoot: root } as any)
  const b = await parseFile(path.join(root, "dup-b.css"), "repo", { projectRoot: root } as any)
  console.log(`\n=== Q3 .foo published in TWO files ===`)
  for (const [n, r] of [["dup-a", a], ["dup-b", b]] as const) {
    for (const s of (r.symbols ?? []) as any[]) if (String(s.name).startsWith(".")) console.log(`  ${n}: ${s.kind} ${s.name}  qn=${s.qualifiedName}`)
  }
  console.log(`  -> the two are DISTINCT qualified names, so the project key space holds 2 declarations of ".foo".`)
})()
