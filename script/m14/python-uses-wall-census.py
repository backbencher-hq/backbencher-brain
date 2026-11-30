"""Classify the 27,145 unresolved `uses` rows on the two-repository indexed arm.

Each row is a BARE member-read leaf (reasonCode `member-read`, no owner claim). The census answers the
one question that decides whether any rule can reach them: WHAT IS THE RECEIVER, and is the leaf a name
the file itself declares?

  self / cls receiver      the implicit receiver — owner should be proven, so a row here is a GAP
  imported name            `np.ndarray` / `os.path` — a module or imported object's member (external)
  call-result              `x.y().z` — the receiver's type is a runtime value
  parameter / local        argparse Namespace, config dict, response object — runtime-typed
  subscript / other        `d["k"].attr`, `(a or b).attr`

Reuses nothing from the analyzer: it reads the row's own source line.
"""
import collections
import re
import sys

DUMP = sys.argv[1] if len(sys.argv) > 1 else "/tmp/pywork/dump-uses1.log"

rows = []
for line in open(DUMP, errors="ignore"):
    if not line.startswith("DUMP\t"):
        continue
    f = line.rstrip("\n").split("\t")[1:]
    if len(f) >= 8 and f[1] == "unresolved":
        rows.append({"target": f[2], "where": f[3]})

line_cache = {}


def source_line(path, lineno):
    key = (path, lineno)
    if key in line_cache:
        return line_cache[key]
    text = ""
    try:
        with open(path, errors="ignore") as fh:
            for i, l in enumerate(fh, 1):
                if i == lineno:
                    text = l.rstrip("\n")
                    break
    except OSError:
        pass
    line_cache[key] = text
    return text


IMPORT_RE = re.compile(r"^\s*(?:from\s+([\w.]+)\s+import\s+(.+)|import\s+([\w., ]+))")


def imports_of(path):
    """The names this file binds through imports: module roots and imported items."""
    names = set()
    try:
        with open(path, errors="ignore") as fh:
            for l in fh:
                m = IMPORT_RE.match(l)
                if not m:
                    continue
                if m.group(3):
                    for part in m.group(3).split(","):
                        part = part.strip().split(" as ")[-1].strip()
                        if part:
                            names.add(part.split(".")[0])
                elif m.group(2):
                    for part in m.group(2).replace("(", " ").replace(")", " ").split(","):
                        part = part.strip().split(" as ")[-1].strip()
                        if part and part != "*":
                            names.add(part)
    except OSError:
        pass
    return names


def declares(path, name):
    """Is `name` declared by this file at all (def/class/assignment)?"""
    pat = re.compile(r"^\s*(?:def|class)\s+" + re.escape(name) + r"\b|^\s*" + re.escape(name) + r"\s*(?::[^=]*)?=")
    try:
        with open(path, errors="ignore") as fh:
            for l in fh:
                if pat.match(l):
                    return True
    except OSError:
        pass
    return False


imports_cache = {}
classes = collections.Counter()
recv_kind = collections.Counter()
declared_leaf = collections.Counter()
examples = collections.defaultdict(list)

for r in rows:
    path, _, lineno = r["where"].rpartition(":")
    try:
        lineno = int(lineno)
    except ValueError:
        classes["unreadable-row"] += 1
        continue
    if path not in imports_cache:
        imports_cache[path] = imports_of(path)
    line = source_line(path, lineno)
    leaf = r["target"]

    # the receiver: the dotted prefix immediately before this leaf on the line
    m = re.search(r"([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*)\." + re.escape(leaf) + r"\b", line)
    recv = m.group(1) if m else ""
    root = recv.split(".")[0] if recv else ""

    if not line:
        cls = "line-unavailable"
    elif not m:
        cls = "receiver-not-on-this-line"
    elif root in ("self", "cls"):
        cls = "self-or-cls"
    elif root in imports_cache[path]:
        cls = "imported-name"
    elif "." in recv or re.search(r"\w+\s*\(\s*\)", line[: m.start()] if m else ""):
        cls = "call-or-chain-receiver"
    elif root.islower() and re.search(r"^\s*" + re.escape(root) + r"\s*[:=]", line):
        cls = "parameter-or-local"
    else:
        cls = "other-receiver"

    classes[cls] += 1
    if len(examples[cls]) < 3:
        examples[cls].append(f"{r['target']} <- {recv or '?'} @ {path.split('/')[-1]}:{lineno}")
    declared_leaf["declared-in-this-file" if declares(path, leaf) else "not-declared-here"] += 1

total = sum(classes.values())
print(f"rows classified: {total}\n")
print("BY RECEIVER")
for k, v in classes.most_common():
    print(f"  {k:26s} {v:6d}  {100.0 * v / total:5.1f}%   e.g. {'; '.join(examples[k])}")
print("\nIS THE LEAF A NAME THIS FILE DECLARES?")
for k, v in declared_leaf.most_common():
    print(f"  {k:26s} {v:6d}  {100.0 * v / total:5.1f}%")
