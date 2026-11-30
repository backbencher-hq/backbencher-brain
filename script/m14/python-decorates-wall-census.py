"""Classify the 4,790 unresolved `decorates` rows on the two-repository indexed arm.

Every one is a DOTTED target with no claim (claimKind `-`). The question that decides whether a rule can
reach them: IS THE DOTTED ROOT A NAME THIS FILE BINDS — by an import, by a declaration, or by neither?

  root-import-bound     the file imports the root (`import dataclasses`, `from x import y as root`) ->
                        a namespace/import claim SHOULD be able to certify `root.item`
  root-declared-here    the root is a class/function this file declares -> `Owner.member` is an in-file
                        member lookup, not an external one
  root-bound-by-assign  `root = somelib.mod` or a parameter/local binding
  root-neither          nothing in the file introduces the root
"""
import collections
import re
import sys

DUMP = sys.argv[1] if len(sys.argv) > 1 else "/tmp/pywork/dump-decorates1.log"

rows = []
for line in open(DUMP, errors="ignore"):
    if not line.startswith("DUMP\t"):
        continue
    f = line.rstrip("\n").split("\t")[1:]
    if len(f) >= 8 and f[1] == "unresolved":
        rows.append(f[2])

IMPORT_RE = re.compile(r"^\s*(?:from\s+([\w.]+)\s+import\s+(.+)|import\s+([\w., ]+))")
cache = {}


def facts(path):
    if path in cache:
        return cache[path]
    imports, declared, assigned = set(), set(), set()
    try:
        with open(path, errors="ignore") as fh:
            for l in fh:
                m = IMPORT_RE.match(l)
                if m:
                    if m.group(3):
                        for part in m.group(3).split(","):
                            part = part.strip().split(" as ")[-1].strip()
                            if part:
                                imports.add(part.split(".")[0])
                                if " as " in m.group(3):
                                    imports.add(part)
                    elif m.group(2):
                        for part in m.group(2).replace("(", " ").replace(")", " ").split(","):
                            part = part.strip().split(" as ")[-1].strip()
                            if part and part != "*":
                                imports.add(part)
                d = re.match(r"^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)", l)
                if d:
                    declared.add(d.group(1))
                a = re.match(r"^\s*([A-Za-z_]\w*)\s*(?::[^=\n]*)?=(?!=)", l)
                if a:
                    assigned.add(a.group(1))
    except OSError:
        pass
    cache[path] = (imports, declared, assigned)
    return cache[path]


tally = collections.Counter()
root_tally = collections.Counter()
examples = collections.defaultdict(list)

for where in rows:
    path, _, _line = where.rpartition(":")
    target = where  # not used; recomputed below
    pass

for i, line in enumerate(open(DUMP, errors="ignore")):
    if not line.startswith("DUMP\t"):
        continue
    f = line.rstrip("\n").split("\t")[1:]
    if len(f) < 8 or f[1] != "unresolved":
        continue
    target, where = f[2], f[3]
    path, _, _lineno = where.rpartition(":")
    root = target.split(".")[0]
    imports, declared, assigned = facts(path)
    if root in imports:
        key = "root-import-bound"
    elif root in declared:
        key = "root-declared-here"
    elif root in assigned:
        key = "root-bound-by-assignment"
    else:
        key = "root-neither"
    tally[key] += 1
    root_tally[root] += 1
    if len(examples[key]) < 3:
        examples[key].append(f"{target} @ {path.split('/')[-1]}")

total = sum(tally.values())
print(f"decorates rows classified: {total}\n")
for k, v in tally.most_common():
    print(f"  {k:24s} {v:6d}  {100.0 * v / total:5.1f}%   e.g. {'; '.join(examples[k])}")
print("\nTOP ROOTS")
for k, v in root_tally.most_common(12):
    print(f"  {k:28s} {v:6d}")
