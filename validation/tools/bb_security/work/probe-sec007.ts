// SEC-007: $(( is bash ARITHMETIC, not command substitution.
// POSITIVES (no lead): pure arithmetic.
// NEGATIVES (MUST still lead): real $(command) substitution, and a source reaching it.
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

const CASES = [
  // ISOLATION MATTERS: this case must contain a SOURCE, or the symbol yields no
  // lead for that reason and the guard is never exercised. The first draft of
  // this probe omitted one, so it passed with the guard REMOVED — a vacuous
  // green, caught by planting the mutant rather than by reading the output.
  { id: "arithmetic-sleep", expectLead: false,
    src: `probe_out() {\n  local attempt=$1\n  sleep $((attempt * 2))\n  attempt=$((attempt + 1))\n  echo $attempt\n}\n` },
  { id: "arithmetic-assign-only", expectLead: false,
    src: `f() {\n  local n=3\n  local total=$((n * 4))\n}\n` },
  // NOTE the quoting: the bash masker blanks double-quoted string CONTENTS by
  // design, so `"$(cat ...)"` is invisible to EVERY sink rule and was never
  // detected. These controls use the unquoted assignment form, which is the
  // shape the rule actually sees.
  // A lead needs a SOURCE and a sink in one symbol. `x=$(cat /tmp/x)` has the
  // sink but `cat` is not a source rule, so no lead is the CORRECT answer —
  // the control therefore uses a real source (`$1`, a positional argument).
  { id: "NEG real-substitution", expectLead: true,
    src: `f() {\n  local x\n  x=$(cat $1)\n  echo $x\n}\n` },
  // CORRECTED, and the correction is the lesson: this control used to assert a
  // lead for `out=$(curl -s http://constant/x)`. The only "source" there is the
  // word `curl`, which is the command BEING RUN — the URL is a constant, and
  // nothing attacker-influenced reaches anything. No lead is the right answer,
  // and SEC-008 established that (`isSourceInsideSinkArgument`). The control now
  // carries a source that a command actually consumes.
  { id: "NEG substitution-with-source", expectLead: true,
    src: `f() {\n  local out\n  out=$(cat $1)\n  echo $out\n}\n` },
]

let fail = 0
for (const c of CASES) {
  const leads = analyzeSymbol({ language: "bash", source: c.src, symbolId: "s", file: "f.sh" }, {})
  const got = leads.length > 0
  const ok = got === c.expectLead
  if (!ok) fail++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${c.id.padEnd(26)} expected=${c.expectLead ? "lead" : "no-lead"} got=${got ? "lead(" + leads.length + ")" : "no-lead"}`)
}
console.log(`\nSEC-007: ${CASES.length - fail}/${CASES.length} cases as expected`)
process.exit(fail === 0 ? 0 : 1)
