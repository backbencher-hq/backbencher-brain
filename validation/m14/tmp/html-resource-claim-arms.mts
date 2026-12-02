#!/usr/bin/env bun
/**
 * THE 63,428 — CAN AN ANALYZER-LEVEL CLAIM MAKE THEM RESOLVE? Both arms, by EXECUTION.
 *
 * The measured fact: 63,428 `uses` edges name a file that EXISTS ON DISK and resolve to nothing.
 * 62,938 of them sit OUTSIDE the referring document's own directory (overwhelmingly `../styles/x.css`),
 * 490 sit beside it. Two claim keys could in principle cover them, and this probe runs BOTH through
 * the gate's OWN classifier rather than reasoning about them:
 *
 *   ARM A  `importProjectFile` (the FILE claim). The analyzer already publishes it for HTML-document
 *          targets when the file exists and is under the cap. Published on a RESOURCE target, does it
 *          verify?
 *   ARM B  `sourcePathClaim`. The analyzer publishes it for NETWORK urls. Its polarity is INVERTED
 *          (a candidate the gate admits REFUTES it), so on a resource it would VERIFY — the question
 *          is whether that verification is a TRUE statement about the project.
 *
 * The gate's `facts.files` is built from `admitted` ONLY (`incoming-gate.ts:630`), and `admitted` is
 * the LANE's list — for html, the thirteen HTML spellings. So `app.js` beside `index.html` is not in
 * it. This probe pins what that means for each arm.
 *
 * RUN: BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun run validation/m14/tmp/html-resource-claim-arms.mts
 */
import { existsSync, statSync } from "node:fs"
import * as path from "node:path"
import { classifyEdge } from "../../../script/m14/incoming-rule"

const REPO = path.join(process.env.BB_CORPUS_ROOT ?? "", "Exposed")
const DOC = path.join(REPO, "docs/api/exposed-core/index.html")
const REL_DOC = "docs/api/exposed-core/index.html"

// THE GATE'S OWN FACTS, built exactly as `projectFactsForFiles` builds them from the html lane's
// admitted list: HTML files only. The two resources below are REAL FILES on the repo's disk.
const htmlAdmitted = [
  "docs/api/index.html",
  REL_DOC,
  "docs/api/exposed-core/org.jetbrains.exposed.v1.core/index.html",
]
const facts: any = { packages: new Set<string>(), files: new Set(htmlAdmitted), sdkLib: false }

const RESOURCES = ["../styles/main.css", "../scripts/main.js", "../images/logo-icon.svg"]
const declCount = new Map<string, number>() // nothing declares these names — the count model has no answer

console.log("=== THE TARGETS, and the truth about each (on disk)")
for (const t of RESOURCES) {
  const abs = path.resolve(path.dirname(DOC), t)
  const ex = existsSync(abs)
  const rel = path.relative(REPO, abs).split(path.sep).join("/")
  console.log(`  ${JSON.stringify(t)}`)
  console.log(`     exists on disk=${ex}${ex ? ` (${statSync(abs).size} bytes)` : ""}  repo-relative=${rel}`)
  console.log(`     in the gate's facts.files=${facts.files.has(rel)}   ← admission-scoped to html`)
}

const relOf = (t: string) => path.relative(REPO, path.resolve(path.dirname(DOC), t)).split(path.sep).join("/")

console.log("\n=== ARM A — the analyzer publishes `importProjectFile` (the FILE claim)")
for (const t of RESOURCES) {
  const rel = relOf(t)
  const c = classifyEdge(declCount, new Map(), t, { kind: "projectFile", candidates: [rel] }, facts, undefined, undefined, undefined, DOC)
  console.log(`  target=${JSON.stringify(t)} claim={projectFile:${JSON.stringify(rel)}} ⇒ ${c.outcome}` +
    `   ${c.outcome === "externalRefuted" ? "** REFUTED — would count against the lane **" : ""}`)
}

console.log("\n=== ARM B — the analyzer publishes `sourcePathClaim` ('no project file admits this')")
for (const t of RESOURCES) {
  const c = classifyEdge(declCount, new Map(), t, { kind: "sourcePath", sources: [t] }, facts, undefined, undefined, undefined, DOC)
  console.log(`  target=${JSON.stringify(t)} claim={sourcePath:[${JSON.stringify(t)}]} ⇒ ${c.outcome}`)
}
console.log("  ^ these VERIFY — but the statement is 'the project admits no file answering this'.")
console.log("    Every one of these files IS in the project. A verified FALSE claim is laundering, not a fix.")

console.log("\n=== CONTROL — the SAME two arms on an HTML document that IS admitted")
const docTarget = "org.jetbrains.exposed.v1.core/index.html"
const relDocT = relOf(docTarget)
const aOk = classifyEdge(declCount, new Map(), docTarget, { kind: "projectFile", candidates: [relDocT] }, facts, undefined, undefined, undefined, DOC)
const bOk = classifyEdge(declCount, new Map(), docTarget, { kind: "sourcePath", sources: [docTarget] }, facts, undefined, undefined, undefined, DOC)
console.log(`  importProjectFile on an ADMITTED html doc ⇒ ${aOk.outcome}  ${aOk.outcome === "externalVerified" ? "CONTROL FIRED ✓ (the arm works when facts can see the file)" : "✗"}`)
console.log(`  sourcePathClaim  on an ADMITTED html doc ⇒ ${bOk.outcome}  ${bOk.outcome === "externalRefuted" ? "CONTROL FIRED ✓ (inverted polarity, as documented)" : "✗"}`)
console.log(`\n  ⇒ ARM A cannot verify while facts.files is admission-scoped: the file it must see is not there.`)
console.log(`  ⇒ ARM B verifies by asserting a FALSEHOOD. Neither is an analyzer-level fix.`)
