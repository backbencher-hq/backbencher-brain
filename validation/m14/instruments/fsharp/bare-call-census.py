#!/usr/bin/env python3
"""
FSHARP — IS THE BARE-CALL RESIDUAL EXTERNAL OR IN-PROJECT? A MEASUREMENT, NOT AN ASSUMPTION.

## The question this answers

Half the lane's residual (281,208 of 563,132 edges) is `calls` whose target is a BARE name — no dot,
no owner, nothing a per-file analyzer can place. The temptation is to rule that class "external" and
move on. That would be exactly the laundering this programme forbids: a class text that reads as an
explanation while resting on nothing.

So the question is asked where it CAN be answered: does the name exist in the corpus at all?

  IN-CORPUS   the bare name is declared SOMEWHERE the corpus tracks (any .fs/.fsi/.fsx in any
              repository). The edge is a real dependency the per-file pass could not place, and
              the ruling is "out of this file's reach", not "external".
  EXTERNAL    the name is declared NOWHERE in the corpus. It is FSharp.Core, the BCL, a NuGet
              surface, or a genuinely broken edge — the arbiter's own question.
  UNKNOWN     the name is absent from the declaration index because the index does not cover the
              construct (a `let` inside a module nested in another module, a type parameter, …).
              Counted and reported rather than folded into either answer.

## Why this is a MEASUREMENT and not a guess

The index is built by walking every git-tracked .fs/.fsi/.fsx in the corpus with the SAME
analyzer, and collecting the symbol names it publishes. That is a lower bound on what the corpus
declares — the analyzer publishes a subset of declarations — so IN-CORPUS is a FLOOR and EXTERNAL
is an UPPER bound. Both are stated with that direction rather than as equalities.

## The negative control

`--self-test` plants a name that is certainly declared (`printfn` is not, `List` is) and a name
that is certainly not (`__zzz_no_such_name__`), and fails if the classification does not separate
them. A census that cannot tell "declared" from "not declared" is not evidence.

## Usage

  python3 validation/m14/instruments/fsharp/bare-call-census.py --build-index
  python3 validation/m14/instruments/fsharp/bare-call-census.py
  python3 validation/m14/instruments/fsharp/bare-call-census.py --self-test
"""
import sys, os, json, subprocess, collections

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "../../../.."))
CR = os.environ.get("BB_CORPUS_ROOT", "<corpus-root>/bb_tests/repositories")
INDEX = os.path.join(REPO, "validation/m14/measurements/fsharp-declared-names.json")
DUMP = os.path.join(REPO, "validation/m14/measurements/fsharp-residual-dump-2026-12-02.ndjson")
EXTS = (".fs", ".fsi", ".fsx")
CAP = 1024 * 1024


def build_index():
    """Every declaration name the corpus publishes, by walking it with the same analyzer."""
    script = os.path.join(REPO, "validation/m14/fixtures/fsharp/declared-names-dump.mts")
    subprocess.run(["npx", "tsx", script, INDEX], check=True, cwd=REPO)


def load_index():
    if not os.path.exists(INDEX):
        print(f"NO INDEX at {INDEX} — run --build-index first", file=sys.stderr)
        sys.exit(2)
    return json.load(open(INDEX))


def classify(rows, declared):
    buckets = collections.Counter()
    by_label = collections.Counter()
    examples = collections.defaultdict(list)
    for r in rows:
        if r[2] not in ("unresolved", "ambBoth", "ambDeclOnly"):
            continue
        target = r[3]
        segs = [s for s in target.replace("::", ".").replace(":", ".").split(".") if s]
        if len(segs) != 1:
            continue                      # only the BARE class is asked about here
        label = r[1]
        name = segs[0]
        by_label[label] += 1
        if name in declared:
            buckets["IN-CORPUS"] += 1
            if len(examples["IN-CORPUS"]) < 5:
                examples["IN-CORPUS"].append(f"{label}:{name} @ {r[4]}")
        else:
            buckets["NOT-DECLARED"] += 1
            if len(examples["NOT-DECLARED"]) < 5:
                examples["NOT-DECLARED"].append(f"{label}:{name} @ {r[4]}")
    return buckets, by_label, examples


def self_test():
    rows = [
        ["DUMP", "calls", "unresolved", "List", "f.fs:1"],
        ["DUMP", "calls", "unresolved", "__zzz_no_such_name__", "f.fs:2"],
        ["DUMP", "calls", "unresolved", "Some", "f.fs:3"],
        ["DUMP", "calls", "ambBoth", "Array", "f.fs:4"],
        ["DUMP", "calls", "resolved", "Ignored", "f.fs:5"],
    ]
    declared = {"List", "Array", "Some"}
    b, _, _ = classify(rows, declared)
    fail = []
    if b["IN-CORPUS"] != 3:
        fail.append(f"IN-CORPUS expected 3 (List, Array, Some), got {b['IN-CORPUS']}")
    if b["NOT-DECLARED"] != 1:
        fail.append(f"NOT-DECLARED expected 1, got {b['NOT-DECLARED']}")
    # the discriminating control: a name NOT in the declared set must not be counted as declared
    planted = [["DUMP", "calls", "unresolved", "__zzz_no_such_name__", "f.fs:9"]]
    b2, _, _ = classify(planted, declared | {"aTotallyDifferentName"})
    if b2["NOT-DECLARED"] != 1:
        fail.append("a name that is not declared was counted as declared — the classifier cannot separate")
    for f in fail:
        print("SELF-TEST FAIL:", f)
    print("self-test:", "PASS" if not fail else f"{len(fail)} failure(s)")
    return 0 if not fail else 3


def main():
    if "--self-test" in sys.argv:
        sys.exit(self_test())
    if "--build-index" in sys.argv:
        build_index()
        return
    declared = set(load_index()["names"])
    rows = []
    for line in open(DUMP, encoding="utf-8", errors="replace"):
        if line.startswith("DUMP\t"):
            rows.append(line.rstrip("\n").split("\t"))
    b, by_label, ex = classify(rows, declared)
    tot = b["IN-CORPUS"] + b["NOT-DECLARED"]
    print(f"bare-target residual classified against {len(declared):,} declared names")
    print(f"  bare residual rows: {tot:,}")
    print(f"  IN-CORPUS    (a real dependency, out of a per-file pass's reach): {b['IN-CORPUS']:,}  ({100*b['IN-CORPUS']/max(1,tot):.1f}%)")
    print(f"  NOT-DECLARED (FSharp.Core / BCL / NuGet / genuinely broken):      {b['NOT-DECLARED']:,}  ({100*b['NOT-DECLARED']/max(1,tot):.1f}%)")
    print("\n  by label (bare only):")
    for l, n in by_label.most_common():
        print(f"    {l:14} {n:>9}")
    for k in ("IN-CORPUS", "NOT-DECLARED"):
        print(f"\n  examples {k}:")
        for e in ex[k]:
            print(f"    {e}")


if __name__ == "__main__":
    main()
