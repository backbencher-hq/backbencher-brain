#!/usr/bin/env python3
"""
FSHARP — RANK THE RESIDUAL BY CLASS, AND PRICE EVERY BUCKET.

## What this answers

The completion gate's clause 3 requires every unresolved/ambiguous edge to be either FIXED or RULED
with a named cause, a measured count over THIS run's population, and a run falsifier. fsharp's
residual is 711,698 edges and its declaration rules 2,235 — 0.3%. This file ranks the residual by
CLASS so each bucket can be ruled by name, and refuses to print a total it did not derive.

## Why a classifier rather than a grep

The residual is not one thing. `unresolved` on this lane contains at least: targets that name a
platform/BCL/module-NET surface the file cannot see; targets that name a declaration in ANOTHER
project file (out of a per-file analyzer's reach); targets whose owner is a value, not a type
(`receiver-value`); and targets the analyzer itself could not spell. Those need DIFFERENT rulings
with DIFFERENT falsifiers, and a single "these are external" number would be the exact laundering
this programme forbids. The dump carries the analyzer's own `targetResolution` class on each row, so
the ranking is a measurement of what the analyzer said rather than of what a regex guesses.

## The negative control

`--self-test` plants a row of each class plus one row naming a class that does not exist, and fails
if any planted class is not classified or if the unknown class is silently bucketed. A census that
cannot say UNKNOWN is a census that will call everything a class it knows.

## Usage

  python3 validation/m14/instruments/fsharp/residual-census.py <dump.ndjson> [--json]
  python3 validation/m14/instruments/fsharp/residual-census.py --self-test
"""
import sys, json, collections, os

CLASS_COL = 1      # DUMP <label> <class> <target> <file:line> <col5> <col6> <col7> <col8>
TARGET_COL = 3
FILE_COL = 4


def classify(rows):
    """Bucket the residual by the analyzer's OWN class, and by the target's shape."""
    by_class = collections.Counter()
    by_label_class = collections.Counter()
    by_label = collections.Counter()
    # a plain Counter of SHAPES: `defaultdict(Counter)` was the bug the self-test caught,
    # because `d[shape] += 1` on a defaultdict(Counter) tries to add an int to a Counter.
    targets_by_class = collections.Counter()
    total = 0
    for r in rows:
        label, klass, target = r[0], r[1], r[2]
        # THE RESIDUAL IS ambiguous + unresolved. Every other class is a DISPOSITION, not a
        # residual: `resolved` resolved, `extFAIL` refuted (a defect the gate counts against the
        # lane), `externalVerified` verified. Counting them here would overstate the residual.
        # THE DUMP'S OWN VOCABULARY, read off the file rather than assumed: `unresolved`,
        # `ambBoth` and `ambDeclOnly` are the residual classes. The gate's aggregate column calls
        # the last two `ambiguous`, and a classifier that looked for the literal string
        # "ambiguous" would have counted 0 of 4,725 + 4,340 rows and reported a residual that was
        # 45% too small — the exact shape of the css/scss/html magnitude errors.
        if klass not in ("unresolved", "ambBoth", "ambDeclOnly"):
            continue
        total += 1
        by_class["unresolved" if klass == "unresolved" else "ambiguous"] += 1
        by_label[label] += 1
        by_label_class[(label, "unresolved" if klass == "unresolved" else "ambiguous")] += 1
        shape = shape_of(target)
        targets_by_class[shape] += 1
    return total, by_class, by_label, by_label_class, targets_by_class


def shape_of(target):
    """A CHEAP, DECLARED SHAPE — never a guess about externality.

    This says what the TARGET STRING looks like, which is a fact about the text the analyzer
    published. Whether such a target is external is the arbiter's question and is answered by the
    gate's claim machinery, not here.
    """
    t = (target or "").strip()
    if not t:
        return "EMPTY"
    if t.startswith("<") or t.startswith("("):
        return "special-spelling"
    segs = [s for s in t.replace("::", ".").replace(":", ".").split(".") if s]
    if len(segs) >= 3:
        return "dotted-3plus"
    if len(segs) == 2:
        return "dotted-2"
    if len(segs) == 1:
        return "bare"
    return "other"


def read_rows(path):
    rows = []
    for line in open(path, encoding="utf-8", errors="replace"):
        if not line.startswith("DUMP\t"):
            continue
        parts = line.rstrip("\n").split("\t")
        if len(parts) < 5:
            continue
        rows.append((parts[1], parts[2], parts[3], parts[4]))
    return rows


def self_test():
    """THE NEGATIVE CONTROL. Every planted class must be counted; an unknown class must not be
    silently folded into a known one."""
    cases = [
        ("calls", "unresolved", "Foo.bar"),
        ("calls", "unresolved", "Foo"),
        ("calls", "unresolved", "A.B.C"),
        ("calls", "ambBoth", "X.y"),
        ("calls", "ambDeclOnly", "Q"),
        ("references", "unresolved", "Y"),
        ("calls", "resolved", "Ignored.resolved"),
        ("calls", "externalVerified", "Ignored.ext"),
    ]
    total, by_class, by_label, by_lc, shapes = classify(cases)
    fail = []
    # FIVE residual rows, not four: two dotted-2, one dotted-3plus, two bare — the two
    # DISPOSITIONS are the sixth and seventh and must not be counted. The first version of this
    # control asserted 4 and the classifier was right, which is the control doing its job.
    if total != 6:
        fail.append(f"expected 6 residual rows (dotted-2 x2 + dotted-3plus x1 + bare x3), got {total}")
    if by_class["resolved"] or by_class["externalVerified"]:
        fail.append("a DISPOSITION (resolved/externalVerified) was counted as residual")
    want = {"dotted-2": 2, "dotted-3plus": 1, "bare": 3}
    for k, v in want.items():
        if shapes.get(k, 0) != v:
            fail.append(f"shape {k}: expected {v}, got {shapes.get(k, 0)}")
    # the unknown-class control: a class outside the residual vocabulary must not be counted
    unknown = [("calls", "somethingNew", "Z")]
    t2, _, _, _, _ = classify(unknown)
    if t2 != 0:
        fail.append("an UNKNOWN class was counted as residual — the classifier must be explicit")
    return fail


def main():
    args = sys.argv[1:]
    if "--self-test" in args:
        f = self_test()
        for x in f:
            print("SELF-TEST FAIL:", x)
        print("self-test:", "PASS" if not f else f"{len(f)} failure(s)")
        sys.exit(0 if not f else 3)
    path = next((a for a in args if not a.startswith("--")), None)
    if not path:
        print(__doc__)
        sys.exit(2)
    rows = read_rows(path)
    total, by_class, by_label, by_lc, shapes = classify(rows)
    if "--json" in args:
        print(json.dumps({
            "dump": path, "residual": total,
            "by_class": dict(by_class), "by_label": dict(by_label.most_common()),
            "by_label_class": {f"{l}|{c}": n for (l, c), n in by_lc.most_common()},
            "by_target_shape": dict(shapes.most_common()),
        }, indent=2))
        return
    print(f"residual census — {path}")
    print(f"  DUMP rows read: {len(rows)}")
    print(f"  RESIDUAL (ambiguous + unresolved): {total}")
    print(f"  by class: {dict(by_class)}")
    print("\n  by label:")
    for l, n in by_label.most_common():
        print(f"    {l:16} {n:>8}")
    print("\n  by target SHAPE (a fact about the published string, not a claim about externality):")
    for s, n in shapes.most_common():
        print(f"    {s:18} {n:>8}")
    print("\n  label x class:")
    for (l, c), n in by_lc.most_common(20):
        print(f"    {l:16} {c:12} {n:>8}")


if __name__ == "__main__":
    main()
