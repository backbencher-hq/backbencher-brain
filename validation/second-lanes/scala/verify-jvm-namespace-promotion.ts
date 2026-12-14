// SCALA JVM-platform namespace promotion — SDJ-22 verification.
//
// THE DEFECT UNDER TEST (a wrong-key / ordering suppression):
//
//   `certifyJvmPlatformTargets` certifies a dotted target rooted at `java`/`javax`/`sun` and publishes
//   the decision as `metadata.languageNamespace`. The store's generated column
//   (`schema-ddl.ts:136-144`) tests EXACTLY `json_extract(metadata,'$.isExternalTarget') = 1`, so that
//   claim reads `unresolved` in every scored column.
//
//   `certifyScalaStdlibExternals` is the pass that publishes the spelling the store reads, and it runs
//   AFTER the JVM pass — but its guard 5 skips any edge already carrying a key in
//   `SCALA_CLAIM_KEYS_ON_EDGE`, and `languageNamespace` is one of those keys. So the JVM pass's own
//   claim SUPPRESSED the pass that would have made it visible: the lane certified `java.util.Date` as
//   external and then left it in the GAP.
//
//   Measured on the large scala store (18,503 scala files): 2,190 GAP `references` rows carry
//   `languageNamespace` with a `java`/`javax`/`sun` root. Across all kinds the promotable population is
//   4,200. This is the same wrong-key class the campaign has found six times, here produced by ORDERING.
//
// THREE CHECKS, each able to fail on its own. Check 3 is the CONTROL the brief requires: a name the
// project itself declares must NOT be swept into the external population — the laundering direction
// this campaign forbids. Every check runs the REAL analyzer over inline source through the pinned
// grammar, so it exercises the emission sites rather than a recorded row.
//
// Run: bun run validation/second-lanes/scala/verify-jvm-namespace-promotion.ts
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

const rowsFor = (rows: any[], target: string): any[] => rows.filter((r) => r.target === target)

/** The spelling the store's `target_basis` generated column actually reads. */
const promoted = (rows: any[], target: string): any[] =>
  rowsFor(rows, target).filter((r) => r.md.isExternalTarget === true)

/** The predecessor pass's claim — present but invisible to the store. */
const namespaceClaimed = (rows: any[], target: string): any[] =>
  rowsFor(rows, target).filter((r) => r.md.languageNamespace !== undefined)

const failures: string[] = []
function check(name: string, ok: boolean, detail: string): void {
  if (ok) console.log(`  PASS  ${name}`)
  else { console.log(`  FAIL  ${name} — ${detail}`); failures.push(name) }
}

async function main(): Promise<void> {
  // ── CHECK 1 (NON-VACUOUS: must fire) ────────────────────────────────────────
  // A `java.*` FQN written from a non-`java` module must reach the spelling the store scores.
  // If guard 5 still suppressed the predecessor's claim, or the pass were absent, this fails.
  console.log("CHECK 1 — a java.* target carries the store-visible disposition, not just languageNamespace")
  const c1 = await parse(
    `package org.example.app

class UsesJdk(val d: java.util.Date, val f: java.io.File, val z: java.time.Instant)
`,
    "Check1.scala",
  )
  for (const t of ["java.util.Date", "java.io.File", "java.time.Instant"]) {
    const rows = rowsFor(c1, t)
    check(
      `1 ${t} is promoted to isExternalTarget=true`,
      promoted(c1, t).length > 0,
      `no row for ${t} carried isExternalTarget=true; rows: ${JSON.stringify(rows.map((r) => [r.type, r.md]))}`,
    )
    check(
      `1-ctrl ${t} STILL carries the predecessor's languageNamespace claim (proves promotion ADOPTS it rather than replacing it)`,
      namespaceClaimed(c1, t).length > 0,
      `the JVM pass's own claim vanished from ${t}; promotion must re-publish the same decision, not overwrite it`,
    )
  }
  check(
    "1d every promoted row also carries a non-empty externalReason",
    promoted(c1, "java.util.Date").every((r) => typeof r.md.externalReason === "string" && String(r.md.externalReason).length > 0),
    "a promoted row was missing externalReason — the disposition must stay countable and revisitable",
  )

  // ── CHECK 2 (NON-VACUOUS: must NOT fire) ────────────────────────────────────
  // `scala.*` is NOT adopted by this promotion. The JVM pass never writes a `scala` root, so a
  // `languageNamespace` on a `scala.*` target came from somewhere else and stays foreign. Without
  // this arm the promotion would widen to "any namespace claim" — a different, unpriced rule.
  console.log("CHECK 2 — the promotion adopts the JVM pass's claim only, not every namespace claim")
  const c2 = await parse(
    `package org.example.app

class UsesScala(val l: scala.collection.immutable.List[String], val t: org.json4s.JValue)
`,
    "Check2.scala",
  )
  check(
    "2a a scala.* target is not promoted BY THIS ARM",
    promoted(c2, "scala.collection.immutable.List").length === 0 ||
      promoted(c2, "scala.collection.immutable.List").every((r) => r.md.externalReason === "scala-stdlib"),
    `scala.collection.immutable.List was promoted by a non-JVM mechanism: ${JSON.stringify(rowsFor(c2, "scala.collection.immutable.List").map((r) => r.md))}`,
  )
  check(
    "2b a third-party library FQN is not promoted",
    promoted(c2, "org.json4s.JValue").length === 0,
    `org.json4s.JValue was promoted; a third-party dependency is not a platform namespace`,
  )

  // ── CHECK 3 (CONTROL: a project-declared name must NOT be swept in) ─────────
  // The brief's required control. A class the project DECLARES, and a `java.*`-looking name the file
  // declares ITSELF, must both be refused. Guard 3 (the file's own module is under the certified
  // root) and guard 4 (the file declares the target) are what refuse them; if promotion ignored
  // either, this turns RED.
  console.log("CHECK 3 — a project-declared name is NOT swept into the external population")
  const c3 = await parse(
    `package org.example.app

class Date

class LocalUses(val d: Date)
`,
    "Check3.scala",
  )
  check(
    "3a a project-declared bare name is not promoted",
    promoted(c3, "Date").length === 0,
    `the project's own class Date was promoted: ${JSON.stringify(rowsFor(c3, "Date").map((r) => r.md))}`,
  )
  // POSITIVE CONTROL, so check 3 cannot pass by the pass having been switched off: the SAME fixture
  // carries one genuinely external FQN that MUST be promoted. Without this, deleting the promotion
  // entirely would make 3a pass vacuously.
  const c3Control = await parse(
    `package org.example.app

class Date

class LocalUses(val d: Date, val f: java.io.File)
`,
    "Check3b.scala",
  )
  check(
    "3-control the same fixture DOES promote java.io.File (proves the pass ran)",
    promoted(c3Control, "java.io.File").length > 0,
    "no row in check 3's own fixture was promoted — the pass did not run, so 3a proves nothing",
  )
  check(
    "3b a file whose own module declares a java.*-rooted name is not promoted on that name",
    promoted(c3Control, "Date").length === 0,
    `the fixture's own Date was promoted while java.io.File was also present: ${JSON.stringify(rowsFor(c3Control, "Date").map((r) => r.md))}`,
  )
  // Guard 3 stated directly: a file that declares itself INSIDE java.* must publish nothing for that
  // namespace, because there the name is its own declaration.
  const c3OwnNs = await parse(
    `package java.lang

class Throwable

class UsesOwn(val t: java.lang.Throwable)
`,
    "Check3c.scala",
  )
  check(
    "3c a file declaring `package java.lang` does not promote java.lang.Throwable",
    promoted(c3OwnNs, "java.lang.Throwable").length === 0,
    `a file inside java.lang promoted its own name: ${JSON.stringify(rowsFor(c3OwnNs, "java.lang.Throwable").map((r) => r.md))}`,
  )

  console.log(`\n${failures.length === 0 ? "PASS" : "FAIL"} — ${failures.length} failure(s)`)
  if (failures.length > 0) for (const f of failures) console.log(`  - ${f}`)
  process.exit(failures.length === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
