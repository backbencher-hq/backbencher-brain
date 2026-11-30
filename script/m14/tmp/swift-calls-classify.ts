// THE CAUSE TABLE for swift `calls`. Two populations joined, so every residual row lands in exactly
// one class:
//
//   the GATE DUMP  = the rows the gate called unresolved/ambiguous (its name model's answer)
//   the DECLARED SET = every name this repository declares (a census over the same repository)
//
// A row whose target IS declared but did not resolve is a DIFFERENT defect from one whose target is
// declared NOWHERE: the first is the receiver name-model wall, the second is a VOCABULARY wall that no
// resolver change can reach.
import { parseFile } from "../../../src/ast/pool-worker"
import { getParser } from "../../../src/ast/engine"
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import * as path from "node:path"

const CR = process.env.BB_CORPUS_ROOT ?? "/home/ishaq2321/bb_tests/repositories"
const repo = process.argv[2] ?? "alamofire"
const dumpPath = process.argv[3]!
const outPath = process.argv[4] ?? `validation/m14/measurements/swift-calls-classes-${repo}-2026-11-29.json`
const dir = path.join(CR, repo)
const files = execFileSync("git", ["-C", dir, "ls-files", "-z"], { encoding: "utf8", maxBuffer: 1 << 28 })
  .split("\0").filter((f) => f.endsWith(".swift"))

await getParser("swift")
const declared = new Set<string>()
for (const rel of files) {
  let r: any
  try { r = await (parseFile as any)(path.join(dir, rel), dir) } catch { continue }
  if (r?.fallback) continue
  for (const s of r.symbols ?? []) if (s?.name) declared.add(String(s.name))
}

// ── THE CAUSES ────────────────────────────────────────────────────────────────────────────────────
// The UNDECLARED half is split by the ONLY evidence available without guessing: names the test
// framework and the language's own extension surface provide. Each set is CLOSED and named, never a
// regex that could grow to cover the corpus.
const XCTEST = new Set([
  "expectation", "waitForExpectations", "wait", "fulfillment", "measure", "XCTAssertEqual",
  "XCTAssertTrue", "XCTAssertFalse", "XCTAssertNil", "XCTAssertNotNil", "XCTAssertNoThrow",
  "XCTAssertThrowsError", "XCTFail", "XCTSkip", "XCTExpectFailure", "waitForExpectations(timeout:handler:)",
])
const COMBINE = new Set([
  "sink", "eraseToAnyPublisher", "setFailureType", "publish", "receive", "subscribe", "store",
  "assign", "compactMap", "flatMap", "map", "filter", "removeDuplicates", "dropFirst", "prefix",
  "first", "collect", "share", "print", "handleEvents", "replaceNil", "tryMap", "catch",
])
const SWIFT_EXTENSION_SURFACE = new Set([
  "joined", "contains", "forEach", "removeAll", "append", "insert", "removeFirst", "sorted",
  "allSatisfy", "enumerated", "range", "dropFirst", "hasPrefix", "hasSuffix", "replacingOccurrences",
  "appendingPathComponent", "base64EncodedString", "lowercased", "uppercased", "trimmingCharacters",
  "lengthOfBytes", "cString", "deallocate", "withUnsafeBytes", "withUnsafePointer", "withCString",
  "reserveCapacity", "assumingMemoryBound", "load", "async", "asyncAfter", "dispatchPrecondition",
  "concurrentPerform", "withCheckedContinuation", "withTaskGroup", "withTaskCancellationHandler",
  "addTask", "yield", "exit", "readDataToEndOfFile", "waitUntilExit", "fileExists",
  "createDirectory", "open", "read", "close", "write",
])

type Row = { outcome: string; target: string; loc: string; claimKind: string; bindReason: string; reasonCode: string }
const dump: Row[] = readFileSync(dumpPath, "utf8").split("\n")
  .filter((l) => l.startsWith("DUMP\t") && !l.includes("\tBOUND\t"))
  .map((l) => { const p = l.split("\t"); return { outcome: p[2]!, target: p[3]!, loc: p[4]!, claimKind: p[5]!, bindReason: p[7]!, reasonCode: p[8]! } })
  .filter((r) => r.outcome === "unresolved" || r.outcome === "ambBoth" || r.outcome === "ambDeclOnly")

const classes: Record<string, { rows: number; distinct: Set<string>; examples: Map<string, number> }> = {}
const bump = (k: string, t: string) => {
  const c = classes[k] ?? (classes[k] = { rows: 0, distinct: new Set(), examples: new Map() })
  c.rows++; c.distinct.add(t); c.examples.set(t, (c.examples.get(t) ?? 0) + 1)
}
for (const r of dump) {
  const t = r.target
  const isDeclared = declared.has(t)
  if (isDeclared) {
    // IT IS DECLARED AND STILL DID NOT RESOLVE — the name model's wall, split by what it saw.
    bump(r.outcome === "unresolved" ? "B. declared but UNRESOLVED (bind failed)" : "C. declared but AMBIGUOUS (many declarations)", t)
    continue
  }
  // DECLARED NOWHERE — a vocabulary wall. Named subsets first, closed sets only.
  if (XCTEST.has(t)) bump("A1. undeclared: XCTest framework (test-only API)", t)
  else if (COMBINE.has(t)) bump("A2. undeclared: Combine reactive operator", t)
  else if (SWIFT_EXTENSION_SURFACE.has(t)) bump("A3. undeclared: stdlib/Foundation extension member", t)
  else if (/^duckdb_|^sqlite3_|^sqlite_|^uv_|^SSL_|^EVP_|^_?dispatch_/.test(t)) bump("A4. undeclared: C library function (FFI, declared in a C header)", t)
  else if (/^\$/.test(t)) bump("A5. undeclared: closure parameter ($0 etc.)", t)
  else bump("A6. undeclared: UNCLASSIFIED (needs a named cause)", t)
}

const out = {
  at: new Date().toISOString(), repo, dumpPath,
  filesParsed: files.length, declaredNames: declared.size,
  residualRows: dump.length,
  claimKeysOnResidual: [...new Set(dump.map((r) => r.claimKind))],
  reasonCodesOnResidual: [...new Set(dump.map((r) => r.bindReason).concat(dump.map((r) => r.reasonCode)))],
  causes: Object.fromEntries(Object.entries(classes).sort((a, b) => b[1].rows - a[1].rows).map(([k, v]) => [k, {
    rows: v.rows, distinct: v.distinct.size,
    share: +(v.rows / dump.length).toFixed(4),
    top: [...v.examples.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n, c]) => `${n}(${c})`),
  }])),
}
writeFileSync(outPath, JSON.stringify(out, null, 2))
console.log(`residual rows ${dump.length} · declared names ${declared.size}`)
console.log(`claim keys present: ${JSON.stringify(out.claimKeysOnResidual)}`)
console.log(`bind/conf reason codes present: ${JSON.stringify(out.reasonCodesOnResidual)}`)
for (const [k, v] of Object.entries(out.causes)) {
  console.log(`${String(v.rows).padStart(5)}  ${(v.share * 100).toFixed(1).padStart(5)}%  ${k}  — ${v.distinct} distinct`)
  console.log(`            ${v.top.join(" ")}`)
}
