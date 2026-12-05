# The controls behind the `__byKind` block, and what each one would have failed on

A count is only evidence if a wrong count is refused. Four controls were run; the two that
matter most are quoted verbatim below.

## 1. The count check is LIVE, not skipped

Clause 6 verifies a kind count only when the ruling's `population` string equals
`populationFingerprint(rep)` **exactly** (`incoming-gate.ts:3756`). `kind-block.mjs` emits the
log's human `population:` line, which does NOT equal that fingerprint — so a block copied
straight from it would have every count check silently skipped. That is a guard that cannot
fail, and it is the failure this lane was told to look for.

Proven live with `BB_GATE_DEBUG_MEASURED=1 BB_GATE_DEBUG_FP=1`:

```
  [R115] run fingerprint: "parsed=958/958 admitted=958 exts=rb index=no"
  [R114] measured kinds populated: 14
```

## 2. NEGATIVE CONTROL — a count off by ONE is refused by name

`calls` was planted at 58088 against the measured 58087. The gate refused:

```
  clause 6 FAILS — 1 problem(s) over 14 syntactic kind(s) ... — cause "calls" states count
  58088, but this run MEASURED 58087 edge(s) — a kind count that disagrees with its own
  population is not a measurement
```

Restored to 58087 and re-run: `clause 6 ok — 12 produced (10 non-zero, 2 measured ZERO), 2
declared not-expressible ... UNREFUTED by the grammar's own 282-node vocabulary`.

## 3. The grammar refuter fired on TWO of the four zeroes

`script/m14/ruby-kind-refuter-check.mts` imports `kindHasGrammarCandidate` from a copy of the
gate's own lines (`incoming-gate.ts:3589-3628`, diffed identical apart from the `export`
keyword) rather than re-implementing it:

```
  implements   hasCandidate=false  => notExpressible is UNREFUTED
  decorates    hasCandidate=false  => notExpressible is UNREFUTED
  renders      hasCandidate=true   => notExpressible is REFUTED
  part_of      hasCandidate=true   => notExpressible is REFUTED
```

So `renders` and `part_of` are stated as `count: 0` + `verdict: "produced"` and NOT as
`notExpressible` — the gate would have refused that claim, which is exactly what happened to
powershell, vb and three of the lead's css rulings.

## 4. The planted controls — every `false` above CAN flip

```
  contains     = true      POSITIVE control (grammar carries block/body nodes)
  undefined    = undefined an UNREAD vocabulary is 'not asked', never 'no candidate'
  PLANTED 'interface_declaration' -> implements = true
  PLANTED 'annotation_node'       -> decorates  = true
  PLANTED 'jsx_element'           -> renders    = true
  PLANTED 'namespace_declaration' -> part_of    = true
```

The two `false` results are evidence only because the same function returns `true` the moment
the node that would carry the kind exists. A check that cannot fire in either direction is
not evidence.

## 5. The extension set was measured, not assumed

`rb,rake,gemspec,ru` parses 974/974 but reports `degraded (regex fallback): 16` — exactly the
corpus's 16 non-`.rb` ruby files. `kind-block.mjs` REFUSED that log (exit 3, degraded 16).
The router's own one-table line for that run prints `THIS RUN IS A SUBSET OF THE LANE'S
SPELLINGS`, and for `rb` alone prints `SAME as this run`. The measured population is `.rb`:
958 parsed of 958, 0 parse failures, 0 degraded.

## 6. ONE THING THIS LANE BROKE, AND IT IS IN THE SHARED GATE — REPORTED, NOT WORKED AROUND

`script/m14/completion-gate.ts` has a positive control hardcoded to ruby
(`selfTest`, line 660). Adding `__byKind` to ruby's declaration made that control FATAL:
it reads every entry in `causeRulings` and requires a parseable `population`, and
`__byKind` is a MARKER whose members each carry their own population but which has no
`.population` of its own.

**The rule flags the marker, not a defect.** Measured over the whole fleet
(`script/m14/ruby-bykind-hollow-probe.mjs`):

```
carrying __byKind : 24
HOLLOW-flagged    : 24
flagged WITHOUT the marker: 0
carrying the marker but NOT flagged: 0
=> flagged === carries-__byKind: true
```

It is a 1:1 correspondence, so the check cannot distinguish "this lane has a hollow cause"
from "this lane migrated to the clause-6 namespace". Ruby was clean immediately before the
block (105 entries, 0 hollow) and is the only lane the completion gate evaluates far enough
to report, which is why it surfaced here first.

**THE TWO GATES DISAGREE ABOUT THE SAME KEY.** `incoming-gate.ts` EXCLUDES `__byKind` by
design (R112, line 3673: "`__byKind` is excluded structurally because its members carry no
`population`"). `completion-gate.ts` has no such exclusion and no reserved-marker list at all.

This is not worked around — `__byKind` is the clause-6 namespace the fleet standardised on
and removing it to please one gate would undo the work. The fix belongs in
`completion-gate.ts` (skip keys beginning `__`, or exclude `__byKind` exactly as the incoming
gate does), and it is the lead's file. Ruby's own verdicts are unaffected: clause 3 and
clause 6 both stay green in the incoming gate, which is the gate that carries the verdict.
