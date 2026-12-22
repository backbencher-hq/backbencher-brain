// FALSIFIER for PB-FEATURE at the ANALYZER boundary — and a record of the over-claim it replaced.
//
// HISTORY, because this file used to assert the opposite and was RED against the current code:
// a first version of PB-FEATURE stamped `isExternalTarget` on every `option`-modified feature import
// in the ANALYZER. The protoc-free oracle caught it at once: `cpp_options.proto`, `cpp_features.proto`
// and `unittest_custom_options.proto` ARE in the corpus and were binding correctly, so 9 resolvable
// rows had been declared external. The analyzer sees ONE FILE and cannot know what the corpus holds,
// so no absence claim belongs there. Commit `9361ec798` moved the disposition to
// `src/ast/protobuf-external-declaration.ts`, a RESOLVER pass with a refutation arm; the emission
// site keeps only the shape flag `isFeatureImport`.
//
// So the contract THIS file now pins at the analyzer boundary is:
//   0 non-vacuity — the feature import exists and is recognized as a feature import;
//   1 the analyzer does NOT make an absence claim on it (no isExternalTarget, no externalReason) —
//     that is the resolver's fact to establish against the file table, not the analyzer's guess;
//   2 CONTROL — an ordinary absent dependency is not claimed external either;
//   3 nothing is lost: the feature shape flag survives, and the modifier is recorded.
//
// The resolver-side claim (a feature import naming no admitted corpus file becomes external, and an
// IN-CORPUS feature import is DECLINED) is pinned by verify-feature-resolver.ts, run beside this.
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
  "1 the analyzer makes NO absence claim on a feature import (no isExternalTarget / externalReason)",
  feature?.metadata?.isExternalTarget !== true && feature?.metadata?.externalReason === undefined,
  JSON.stringify(feature?.metadata ?? null),
)

// THE CONTROL: `missing/nowhere.proto` is an ordinary dependency naming an absent file. It must NOT be
// claimed as a feature import — that is a different, unevidenced judgement.
const ordinary = byTarget("missing/nowhere.proto")
check(
  "2 CONTROL — an ordinary absent dependency is NOT claimed",
  ordinary?.metadata?.isExternalTarget !== true,
  JSON.stringify(ordinary?.metadata ?? null),
)
check(
  "3 the feature shape flag survives and the modifier is recorded (nothing lost)",
  feature?.metadata?.isFeatureImport === true && feature?.metadata?.modifier === "option",
  `isFeatureImport=${String(feature?.metadata?.isFeatureImport)} modifier=${String(feature?.metadata?.modifier)}`,
)

console.log(failed === 0 ? "\nPASS (4/4)" : `\nFAIL (${failed}/4)`)
process.exit(failed === 0 ? 0 : 1)
