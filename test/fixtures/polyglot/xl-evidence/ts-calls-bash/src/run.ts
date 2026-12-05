// XL-4 POSITIVE CONTROL: a REAL typescript -> bash hand-off that also COLLIDES BY NAME.
//
// The collision is what makes this test discriminating. If the bash half declared a name
// nothing on the TypeScript side mentions, no row would ever be bound across the language
// boundary and the gate would have nothing to judge — the fixture would "pass" whichever
// policy was installed, which tests nothing.
//
// So `run` calls `deployTarget()` (the bash function's exact name) AND names the script in a
// spawnSync call. A name-only resolver WILL bind that call to the bash function, and then:
//
//   * the old gate judged by the PAIR LIST. `typescript|bash` is not in P02_BRIDGE_PAIRS, so
//     it withdrew the binding as a coincidence — even though the spawn record names the
//     script, i.e. the evidence that the boundary was really crossed;
//   * the evidence policy admits it, because `bridge_mechanism` names how.
import { spawnSync } from "node:child_process"

/** Fires the hand-off. Returns the child's exit status. */
export function run(): number {
  const r = spawnSync("bash", ["scripts/deploy.sh"], { encoding: "utf8" })
  // The cross-language call. `deployTarget` is declared in scripts/deploy.sh.
  deployTarget()
  return r.status ?? 1
}

declare function deployTarget(): void
