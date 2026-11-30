"""Price the SECOND half of the `uses` wall: how many self/cls member reads have a DECLARATION SITE?

The census found 16,579 (61.1%) unresolved `uses` rows whose receiver is the implicit `self`/`cls` — and
`memberOwnerOf` returns the enclosing class for those unconditionally, so the rows DO carry
`metadata.owner`. They are still unresolved, which means the owner channel declined them: the class
appears not to declare the member. In python the canonical declaration site for an instance attribute is
an ASSIGNMENT in a method, `self.x = ...`, not a class-body line.

So this prices the prize: of those rows, how many have `self.<leaf> =` / `self.<leaf>: T =` anywhere in
the same file, or `def <leaf>` / `<leaf> =` in a class body? Those are the rows a member index that
counts instance-attribute assignments would resolve.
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

file_lines = {}


def lines_of(path):
    if path not in file_lines:
        try:
            with open(path, errors="ignore") as fh:
                file_lines[path] = fh.readlines()
        except OSError:
            file_lines[path] = []
    return file_lines[path]


def source_line(path, lineno):
    ls = lines_of(path)
    return ls[lineno - 1].rstrip("\n") if 0 < lineno <= len(ls) else ""


tally = collections.Counter()
examples = collections.defaultdict(list)

for r in rows:
    path, _, lineno = r["where"].rpartition(":")
    try:
        lineno = int(lineno)
    except ValueError:
        continue
    leaf = r["target"]
    line = source_line(path, lineno)
    m = re.search(r"(self|cls)\." + re.escape(leaf) + r"\b", line)
    if not m:
        continue

    text = "".join(lines_of(path))
    inst = re.search(r"\b(?:self|cls)\." + re.escape(leaf) + r"\s*(?::[^=\n]*)?=(?!=)", text)
    body_def = re.search(r"^\s+def\s+" + re.escape(leaf) + r"\b", text, re.M)
    body_assign = re.search(r"^\s{4,}" + re.escape(leaf) + r"\s*(?::[^=\n]*)?=(?!=)", text, re.M)
    ann = re.search(r"^\s{4,}" + re.escape(leaf) + r"\s*:\s*[^=\n]+$", text, re.M)
    prop = re.search(r"@property\b[^\n]*\n\s+def\s+" + re.escape(leaf) + r"\b", text)

    if prop:
        key = "property-getter-in-this-file"
    elif body_def:
        key = "class-body-def-in-this-file"
    elif inst:
        key = "instance-attribute-assignment-in-this-file"
    elif body_assign:
        key = "class-body-assignment-in-this-file"
    elif ann:
        key = "class-body-annotation-in-this-file"
    else:
        key = "NO-declaration-site-anywhere-in-this-file"
    tally[key] += 1
    if len(examples[key]) < 2:
        examples[key].append(f"{leaf} <- {m.group(1)} @ {path.split('/')[-1]}:{lineno}")

total = sum(tally.values())
print(f"self/cls rows priced: {total}\n")
for k, v in tally.most_common():
    print(f"  {k:44s} {v:6d}  {100.0 * v / total:5.1f}%   e.g. {'; '.join(examples[k])}")
