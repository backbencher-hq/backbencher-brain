# GO — WHOLE-POPULATION AXIS B VERIFICATION

Checker: `validation/go-lane/verify-go-whole-population.py`
Falsifier: `validation/go-lane/falsify-go-checker.py`
Store: `.tmp-go-whole/data/projects/a34162e6b12cabecb3e7286e0bce59652cbf1331/brain.db` (status `complete`)
Corpus: `.corpus/nomad` (module `github.com/hashicorp/nomad`)

## Result — 1.005%, and the published 3.63% does not survive the population

| | value |
|---|---:|
| `brain_relationship` total | 405,994 |
| resolved (`target_symbol_id` set) | 122,719 |
| examined, Go-source rows | 93,131 |
| skipped, non-Go source | 29,588 |
| **decided (OK + WRONG)** | **75,256** |
| **WRONG** | **756** |
| **wrong rate of decided** | **1.005%** |
| UNVERIFIABLE | 17,875 (**never counted as OK**) |

The published figure was **3.63% (5,053 / 139,229)** — from a *different* population basis (all resolved
rows, including non-Go sources) and a different instrument. On the whole Go-source population the rate
is **1.005%**, roughly a third of the published number.

## Per type — and `uses` is 12.7× the language average

| type | resolved | OK | WRONG | UNVER | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| contains | 22,891 | 22,891 | 0 | 0 | 22,891 | 0.000% |
| **uses** | 20,678 | 3,940 | **572** | 16,166 | 4,512 | **12.677%** |
| calls | 20,341 | 20,059 | 46 | 236 | 20,105 | 0.229% |
| references | 14,936 | 14,547 | 136 | 253 | 14,683 | 0.926% |
| exports | 10,613 | 10,494 | 0 | 119 | 10,494 | 0.000% |
| instantiates | 2,575 | 2,569 | 2 | 4 | 2,571 | 0.078% |
| mixes_in | 773 | 0 | 0 | 773 | 0 | n/a |
| implements | 279 | 0 | 0 | 279 | 0 | n/a |
| extends | 41 | 0 | 0 | 41 | 0 | n/a |
| overrides | 4 | 0 | 0 | 4 | 0 | n/a |

**`uses` at 12.68% against a 1.005% language average** is exactly the hiding the owner predicted: four
types at or near zero conceal one that is twelve times the average. Of 20,678 `uses` rows, 16,166 are
UNVERIFIABLE (`member-access-needs-receiver-typing`) because Go's member access needs the receiver's
static type — so the 12.68% is over the 4,512 rows where the question is answerable, and **that share is
stated in every reading of the number**.

The `mixes_in` / `implements` / `extends` / `overrides` rows are all UNVERIFIABLE
(`semantics-not-covered-by-this-pass`): the instrument does not model those semantics for Go, and saying
so is the honest outcome rather than reporting them as clean.

## The control found a REAL defect in the instrument, and I fixed it

**The checker initially FAILED falsification**, reproducibly across seeds:

```
PLANT-TARGET: planted 269, caught 171, inconclusive 92, FALSE-PASS 6  FAIL
FALSE PASSES — the checker returned OK for a planted wrong binding:
  nomad/keyring_endpoint_test.go:26      planted=srv
  client/allocrunner/consul_hook_test.go:91   planted=t
  client/allocrunner/group_service_hook_test.go:92  planted=hookResources
  drivers/docker/config.go:142           planted=danglingContainersBlock
  nomad/eval_broker_test.go:896          planted=eval
  nomad/structs/structs.go:9927          planted=err
```

Every false pass had one shape: **the planted name APPEARS on the line but is not called there.**

```
drivers/docker/config.go:142   danglingContainersBlock = hclspec.NewObject(...)   <- an assignment
nomad/structs/structs.go:9927  escaped, err := escapingfs.PathEscapesAlloc...      <- a declaration
client/allocrunner/consul_hook_test.go:91   ci.Parallel(t)                        <- an argument
nomad/keyring_endpoint_test.go:26  testutil.WaitForKeyring(t, srv.RPC, "global")    <- a field access
```

**Root cause:** for a `calls` row the checker computed `min(occs, key=score)`, which returns *something*
even when every occurrence scores 2 (none followed by `(` or `[`). The row then fell through to the
bare-identifier branch, found the target in the same package, and returned **OK — for a line that never
calls it.**

**A second, worse finding: the fix initially changed nothing.** The falsifier carries its own
*duplicated* `judge()` rather than importing the verifier's, by explicit design ("if it drifted from the
real checker the control would be testing a different instrument"). So patching the verifier alone left
the control measuring the old logic. **Both copies** now carry the guard:

```python
if rt == "calls" and not any(o["followedBy"] in ("(", "[") for o in occs):
    return "wrong", "calls-row-with-no-call-on-its-line"
```

Why WRONG and not UNVERIFIABLE: the row *asserts* a callable was called at that line, and the line does
not call it. That is a refutation, not an absence of evidence. Filing it under the word the fleet uses
for "cannot decide" would hide a real defect.

### Control result after the fix

```
PLANT-TARGET: planted 269, caught 183, inconclusive 86, FALSE-PASS 0  PASS
PLANT-TEXT:   planted 400, caught 400, inconclusive 0,  FALSE-PASS 0  PASS
PASS — every planted row was caught at the checker's OWN sampled positions.
```

The control plants **both** the target symbol and the spelling, so a common name that is legitimately
declared in the new file cannot rescue a plant.

### Why the Go number did not move after the fix

The branch fires **0 times on real Go rows** — the six false passes were all *plants*. Real `calls` rows
in nomad always name something invoked on their line. So the fix repaired the instrument's ability to be
falsified without changing the measurement, which is the correct outcome and is recorded rather than
presented as an improvement.

## The oracle is the corpus, not the store

`brain_symbol` is read for exactly three identity facts (name, file, line, kind, owner) and **never**
supplies a verdict. This matters because three lanes in this campaign built their oracle from
`brain_symbol` itself and could not fail: elixir 2,907/2,907, swift 13,133/13,133, clojure 12,874 of
16,586.

## Limits

1. **17,875 UNVERIFIABLE rows (19.2% of examined)** are excluded from the rate and stated. They are
   dominated by `uses` (16,166), where Go's member access requires the receiver's static type.
2. **The rate is over Go-source rows only.** 29,588 resolved rows whose source is not Go are excluded and
   counted; a row whose source is a YAML file is not a Go binding question.
3. **One corpus.** `nomad` only. `consul` was previously reported to agree with the sample instrument and
   has not been re-run against this one.
4. **Name-presence plus package locality is necessary, not sufficient.** The instrument does not verify
   which of several same-named declarations a call site selects (overload/interface dispatch).
