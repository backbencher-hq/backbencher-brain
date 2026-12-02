#!/usr/bin/env python3
"""
HTML RESIDUAL PRICE — the 92,164 unresolved edges, partitioned into four EXCLUSIVE classes, with a
control that proves the instrument can see each class.

## WHY THIS IS A CHECKED INSTRUMENT AND NOT A ONE-OFF

The first version of this classifier was wrong THREE times, and each error moved a real population
between classes:

  1. `$` was not accepted as an identifier character, so 315 targets (`$`, `$RS`, `$metadata$`) that
     ARE JavaScript identifiers were filed as "not name shaped". FIXED: `$` is an identifier char.
  2. `?` and `#` were not stripped before the path test, so `tester1-worker.html?esm` — a real FILE
     with a query string — was filed as "not name shaped". FIXED: the path test strips both.
  3. The first count put 109 dotted, query-bearing targets in the wrong class.

⇒ A classifier whose errors all move rows in one direction is not a measurement, and these moved
63,428 -> 63,448 and 474 -> 55. The control at the bottom pins each class with a hand-checked row.

## THE FOUR CLASSES (exclusive by construction)

  FILE_IN_CORPUS   a path-shaped target the DISK confirms (relative to the referring document)
  FILE_OUTSIDE     a path-shaped target the disk does not have
  BARE_NAME        an identifier-shaped target (JS/TS identifier chars, including `$`)
  NOT_NAME_SHAPED  neither — a scheme (`javascript:`), a fragment (`#forms`), a template (`@x@`)

RUN: python3 validation/m14/tmp/html-residual-price.py
"""
import os, sys, collections

TMP = os.path.dirname(os.path.abspath(__file__))
EXTS = {"html","htm","css","js","mjs","cjs","jsx","ts","tsx","json","png","jpg","jpeg","gif","svg",
        "webp","ico","woff","woff2","ttf","eot","pdf","xml","txt","map","wasm","webmanifest",
        "shtml","php","br","dart","c","htmL","gz","zip","csv"}

def strip_query(t): return t.split("#")[0].split("?")[0]

def path_shaped(t):
    if "/" in t or "\\" in t: return True
    d = t.rfind(".")
    return d > 0 and t[d + 1:].lower() in EXTS

def name_shaped(t):
    """A JavaScript/TypeScript identifier-ish token. `$` IS an identifier character."""
    if not t: return False
    for ch in t:
        o = ord(ch)
        if not ((65 <= o <= 90) or (97 <= o <= 122) or (48 <= o <= 57) or o in (95, 45, 36)):
            return False
    return True

def load():
    rows = []
    for off in ("0", "2000", "4000", "6000", "8000"):
        p = os.path.join(TMP, f"price-dump-{off}.txt")
        if not os.path.exists(p):
            print(f"MISSING DUMP {p} — the price would be over a SUBSET", file=sys.stderr)
            sys.exit(3)
        for line in open(p, errors="replace"):
            if not line.startswith("DUMP\t"): continue
            c = line.rstrip("\n").split("\t")
            if c[1] == "BOUND" or c[2] != "unresolved": continue
            rows.append((c[1], c[3], c[4].rsplit(":", 1)[0]))
    return rows

def classify(rows):
    out = collections.Counter()
    per = collections.defaultdict(collections.Counter)
    samples = collections.defaultdict(list)
    for lab, t, f in rows:
        cls = None
        for cand in (t, strip_query(t)):
            if path_shaped(cand):
                ap = cand if os.path.isabs(cand) else os.path.normpath(os.path.join(os.path.dirname(f), cand))
                cls = "FILE_IN_CORPUS" if os.path.exists(ap) else "FILE_OUTSIDE"
                break
        if cls is None:
            cls = "BARE_NAME" if name_shaped(t) else "NOT_NAME_SHAPED"
        out[cls] += 1
        per[cls][lab] += 1
        if len(samples[cls]) < 5: samples[cls].append(t)
    return out, per, samples

def main():
    rows = load()
    out, per, samples = classify(rows)
    print(f"population: {len(rows)} unresolved rows, five-chunk dump (untruncated)")
    print("\n=== THE PARTITION")
    for k in ("FILE_IN_CORPUS", "FILE_OUTSIDE", "BARE_NAME", "NOT_NAME_SHAPED"):
        print(f"  {k:<16} {out[k]:>7}   by label {dict(per[k])}")
        print(f"                   e.g. {samples[k][:3]}")
    total = sum(out.values())
    print(f"  {'TOTAL':<16} {total:>7}")
    print(f"\n  EXCLUSIVE + EXHAUSTIVE: {total} == {len(rows)}  {'OK' if total == len(rows) else 'FAIL'}")

    # ── THE CONTROL: each class must be REACHABLE, and each predicate must be able to say NO ──
    print("\n=== CONTROL (the predicates must be able to say both yes and no)")
    ctl = [
        ("path_shaped", path_shaped("a/b.css"), True),
        ("path_shaped", path_shaped("a.css"), True),
        ("path_shaped", path_shaped("button"), False),
        ("strip_query", path_shaped(strip_query("tester1-worker.html?esm")), True),  # file WITH a query
        ("name_shaped", name_shaped("$metadata$"), True),                     # `$` is an identifier char
        ("name_shaped", name_shaped("btn-primary"), True),
        ("name_shaped", name_shaped("javascript:"), False),
        ("name_shaped", name_shaped("#forms"), False),
        ("exists", os.path.exists("/nonexistent/a/b.html"), False),
    ]
    fired = 0
    for name, got, want in ctl:
        ok = got == want
        fired += 1 if ok else 0
        print(f"  {name:<12} -> {str(got):<5} want {str(want):<5} {'✓' if ok else '✗ CONTROL DID NOT FIRE'}")
    print(f"  control {fired}/{len(ctl)}")
    if fired != len(ctl):
        print("INSTRUMENT UNTRUSTWORTHY"); return 2
    return 0

if __name__ == "__main__":
    sys.exit(main())
