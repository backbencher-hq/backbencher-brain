// SCALA stdlib external disposition — SDJ-21 verification.
//
// The claim under test: `certifyScalaStdlibExternals` stamps `isExternalTarget: true` +
// `externalReason: "scala-stdlib"` on rows whose target carries an FQN rooted at
// `scala`/`java`/`javax`/`sun`, and on NOTHING ELSE.
//
// THREE CHECKS, each one able to fail on its own. The third exists because the brief's
// alternative rule ("an unqualified name on Scala's Predef/AnyVal surface") was measured to be
// false at scale on the scala store — the bare uppercase population is dominated by ScalaTest,
// Mockito, json4s, Jetty and Guava names — so a check that only proved the positive arm would
// certify exactly the mislabelling the negative arm is here to refuse.
//
// The corpus (`.corpus2/scala-small`) is no longer on disk, so every check runs the REAL analyzer
// over inline source through the pinned grammar. That is the stronger test anyway: it exercises the
// emission site rather than a recorded row.
//
// Run: bun run validation/second-lanes/scala/verify-stdlib-external.ts
// Exit 0 = all three hold. Exit 1 = at least one claim is false.
import fs from "node:fs"
import path from "node:path"
import { RealScalaAnalyzer } from "../../../src/ast/real-scala-analyzer"

const ROOT = path.resolve(path.dirname(process.argv[1] ?? "."), "..", "..", "..")

let parser: any

async function parse(src: string, file: string): Promise<any[]> {
  if (!parser) {
    const wts: any = await import("web-tree-sitter")
    const P = wts.Parser ?? wts.default ?? wts
    const L = wts.Language ?? wts.default?.Language
    await P.init({ locateFile: () => path.join(ROOT, "node_modules", "web-tree-sitter", "tree-sitter.wasm") })
    const lang = await L.load(fs.readFileSync(path.join(ROOT, "wasm", "tree-sitter-scala.wasm")))
    parser = new P()
    parser.setLanguage(lang)
  }
  const tree = parser.parse(src)
  const analyzer = new RealScalaAnalyzer()
  const res: any = analyzer.analyze(tree.rootNode, src, file)
  return (res.relationships ?? []).map((r: any) => ({
    type: String(r.type),
    target: String(r.target ?? ""),
    md: (r.metadata ?? {}) as Record<string, unknown>,
  }))
}

const claimedStdlib = (rows: any[], target: string): any[] =>
  rows.filter((r) => r.target === target && r.md.isExternalTarget === true && r.md.externalReason === "scala-stdlib")

const claimedAny = (rows: any[], target: string): any[] =>
  rows.filter((r) => r.target === target && (r.md.isExternalTarget !== undefined || r.md.externalReason !== undefined))

const failures: string[] = []
function check(name: string, ok: boolean, detail: string): void {
  if (ok) console.log(`  PASS  ${name}`)
  else { console.log(`  FAIL  ${name} — ${detail}`); failures.push(name) }
}

async function main(): Promise<void> {
  // ── CHECK 1 (NON-VACUOUS: must fire) ────────────────────────────────────────
  // A dotted stdlib FQN must be stamped. If the emission site were absent or gated shut,
  // this fails — which is the whole claim.
  console.log("CHECK 1 — a dotted stdlib FQN is stamped isExternalTarget/externalReason")
  const c1 = await parse(
    `package org.example.app

import scala.util.matching.Regex

class Matcher(val pattern: scala.collection.immutable.List[String]) {
  def asRegex: Regex = new Regex(pattern.mkString("|"))
}
`,
    "Check1.scala",
  )
  const c1List = claimedStdlib(c1, "scala.collection.immutable.List")
  const c1Regex = claimedStdlib(c1, "scala.util.matching.Regex")
  check(
    "1a scala.collection.immutable.List carries the stdlib disposition",
    c1List.length > 0,
    `no row for scala.collection.immutable.List carried isExternalTarget=true/externalReason=scala-stdlib; rows targeting it: ${JSON.stringify(c1.filter((r) => r.target === "scala.collection.immutable.List").map((r) => r.md))}`,
  )
  check(
    "1b scala.util.matching.Regex carries the stdlib disposition",
    c1Regex.length > 0,
    `no row for scala.util.matching.Regex carried the disposition; rows: ${JSON.stringify(c1.filter((r) => r.target === "scala.util.matching.Regex").map((r) => r.md))}`,
  )
  check(
    "1c every stdlib-stamped row also carries a non-empty externalProof",
    c1List.concat(c1Regex).every((r) => typeof r.md.externalProof === "string" && String(r.md.externalProof).length > 40),
    "a stamped row was missing the provenance string",
  )

  // ── CHECK 2 (NON-VACUOUS: must NOT fire) ────────────────────────────────────
  // The negative arm. Third-party bare names and a locally-declared type must be left alone;
  // if the emission site widened to "looks standard", this fails.
  console.log("CHECK 2 — third-party and locally-declared targets are NOT stamped")
  const c2 = await parse(
    `package org.example.app

import org.scalatest.Matchers
import org.json4s.JValue

class LocalList

class Uses(val j: JValue, val m: Matchers, val l: LocalList, val s: scala.util.Try[String])
`,
    "Check2.scala",
  )
  for (const bare of ["Matchers", "JValue", "LocalList"]) {
    check(
      `2 ${bare} is NOT stamped scala-stdlib`,
      claimedAny(c2, bare).length === 0,
      `row for bare ${bare} was stamped: ${JSON.stringify(claimedAny(c2, bare).map((r) => r.md))}`,
    )
  }
  // POSITIVE CONTROL, so this check cannot pass by the pass having run at all: the SAME fixture
  // carries one dotted stdlib FQN that MUST be stamped. Without this, deleting the emission site
  // would make checks 2 and 3 pass vacuously.
  check(
    "2-control the same fixture DOES stamp one dotted stdlib FQN (proves the pass ran)",
    claimedStdlib(c2, "scala.util.Try").length > 0,
    "no row in check 2's own fixture was stamped — the pass did not run, so 2a-2c prove nothing",
  )
  check(
    "2d a bare platform name on the Predef surface is not stamped scala-stdlib by this pass",
    claimedStdlib(c2, "String").length === 0,
    `bare String was stamped scala-stdlib; that arm belongs to SCALA_PLATFORM_BARE_TYPES (strict-absent), not here`,
  )

  // ── CHECK 3 (NON-VACUOUS: the guard must hold) ──────────────────────────────
  // Guard 3: a file whose OWN module is under the root it would certify must publish nothing.
  // Without this the pass would relabel a declaration as external — the hiding risk SDJ-16 named.
  console.log("CHECK 3 — a file declaring inside the certified namespace publishes no claim")
  const c3 = await parse(
    `package scala.collection.custom

import scala.collection.immutable.List

class Own(val l: scala.collection.immutable.List[String])
`,
    "Check3.scala",
  )
  // POSITIVE CONTROL: the identical target, written from a file whose module is NOT under the
  // certified root, MUST be stamped. That is what makes guard 3 a real guard rather than a check
  // that passes because nothing was ever certified.
  const c3Control = await parse(
    `package org.example.app

class Outside(val l: scala.collection.immutable.List[String])
`,
    "Check3b.scala",
  )
  check(
    "3-control the same target from an outsider module IS stamped (proves guard 3 is what refused it)",
    claimedStdlib(c3Control, "scala.collection.immutable.List").length > 0,
    "the outsider file did not stamp scala.collection.immutable.List, so 3a proves nothing about the guard",
  )
  const ownRows = c3.filter((r) => r.md.isExternalTarget === true && r.md.externalReason === "scala-stdlib")
  check(
    "3a no row in a `package scala.*` file carries the stdlib disposition",
    ownRows.length === 0,
    `${ownRows.length} row(s) were stamped inside a file whose own module is under the certified root: ${JSON.stringify(ownRows.map((r) => [r.type, r.target]))}`,
  )

  console.log(`\n${failures.length === 0 ? "PASS" : "FAIL"} — ${3 - Math.min(failures.length, 3)}/3 checks hold; ${failures.length} failure(s)`)
  if (failures.length > 0) for (const f of failures) console.log(`  - ${f}`)
  process.exit(failures.length === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
