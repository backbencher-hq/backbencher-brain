// FALSIFIER for PB-FEATURE: a protobuf `option`-modified feature import names a file the COMPILER
// supplies (`java_features.proto`), so when the corpus does not contain it the row must carry
// `isExternalTarget` + a named reason — and an ORDINARY dependency must NOT be swept in.
//
// The CONTROL (check 3) is the point: a fix that flagged every unbound import would pass checks 1-2.
//
// exit 0 = all pass · exit 1 = a check failed
import { ASTEngine } from "../../../src/ast/engine"

const fixture = `syntax = "proto2";
package demo;

import "google/protobuf/descriptor.proto";
import option "java_features.proto";
import "missing/nowhere.proto";

message M {
  optional string name = 1;
}
`
const out: any = await ASTEngine.parseFile("/tmp/pb-feature-fixture.proto", fixture)
const imports = (out?.relationships ?? []).filter((r: any) => String(r.type) === "imports")
const byTarget = (t: string) => imports.find((r: any) => String(r.target) === t)

let failed = 0
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`)
  if (!ok) failed++
}

console.log(`imports: ${imports.map((r: any) => r.target).join(", ") || "(none)"}`)

const feature = byTarget("java_features.proto")
check("0 non-vacuity — the feature import exists", feature !== undefined)
check(
  "1 a feature import carries isExternalTarget",
  feature?.metadata?.isExternalTarget === true,
  JSON.stringify(feature?.metadata ?? null),
)
check(
  "2 the feature import carries a named reason",
  typeof feature?.metadata?.externalReason === "string",
  String(feature?.metadata?.externalReason ?? "missing"),
)

// THE CONTROL: `missing/nowhere.proto` is an ordinary dependency naming an absent file. It must NOT be
// claimed as a feature import — that is a different, unevidenced judgement.
const ordinary = byTarget("missing/nowhere.proto")
check(
  "3 CONTROL — an ordinary absent dependency is NOT claimed",
  ordinary?.metadata?.isExternalTarget !== true,
  JSON.stringify(ordinary?.metadata ?? null),
)
check(
  "4 isFeatureImport survives on the feature row (nothing lost)",
  feature?.metadata?.isFeatureImport === true,
  String(feature?.metadata?.isFeatureImport),
)

console.log(failed === 0 ? "\nPASS (5/5)" : `\nFAIL (${failed}/5)`)
process.exit(failed === 0 ? 0 : 1)
