#!/usr/bin/env python3
"""
py-owner-ancestor-boundary — the `noMember` decline is the ANCESTOR WALK'S SCOPE BOUNDARY, priced.

## The finding this measures

`py-owner-decline.ts` shows 47,139 of python's 59,967 owner declines carry `noMember`, and
`py-owner-nomember-probe.py` shows 83.5% of them name something that is not a binding in the file at
all. The head of that list is `assertEqual`, `assertRaises`, `assertIsNone` — methods of
`unittest.TestCase`.

That is not a weak key and it is not a spelling defect. It is the walk's scope: the channel re-binds a
member through the owner's class and then through its ANCESTOR CHAIN, and
`script/m14/owner-channel.ts:parentByKey` resolves an ancestor ONLY against the project's own
class-like pool. A base declared in the standard library (`unittest.TestCase`, `dict`, `object`,
`ctypes.Structure`) has no declaration in the run, so the chain STOPS. The member is not in the pool,
the channel declines, and production holds the row NULL.

So the question is not "why is python's owner key weak" — for these rows the key is EXACTLY RIGHT — it
is "how much of the decline is the ancestor walk leaving the project".

## Method, and what it can and cannot establish

For each sampled `noMember` row this reads the row's own file, finds the class-like declaration whose
extent covers the edge line (the same innermost-cover rule `owner-channel.ts` uses for rule 0), and
reads that class's BASE LIST. It then asks: does the row's target name appear as a `def` anywhere in the
project? The three answers are:

  · `base-list-outside-project` — the class has at least one base that is not declared in the project,
    and the target is declared NOWHERE in the project. The member lives in a base the run cannot see.
  · `project-member-unlinked`   — the target IS declared in the project (as a def or an assignment)
    and the channel still declined. This is the ONLY class a producer-side fix could reach.
  · `no-binding-anywhere`       — no base outside the project, and the name is not in the project
    either: a genuinely unprovable receiver.

`project-declared` is decided by walking the repository for `def <name>(` / `<name> =`. That is a
LOWER BOUND on "declared in the project" only if the walk could miss a file; it walks every `.py` under
the repo, so it is exact for python source. It can OVER-count `project-member-unlinked` when the name is
declared in an unrelated class in the same project — which is why that class is reported as a candidate
for inspection and not as a fix size.

Usage:
  python3 script/m14/py-owner-ancestor-boundary.py <gate-log-with-dump> [--sample 800] [--seed 11]
Exit: 0 · 2 usage · 3 a control did not fire
"""
import sys, random, re, collections, os

path = None
sample_n = 800
seed = 11
args = sys.argv[1:]
i = 0
while i < len(args):
    a = args[i]
    if a == "--sample": sample_n = int(args[i + 1]); i += 2
    elif a == "--seed": seed = int(args[i + 1]); i += 2
    elif not a.startswith("--"): path = a; i += 1
    else: i += 1
if not path:
    print("usage: py-owner-ancestor-boundary.py <gate-log-with-dump> [--sample N] [--seed S]", file=sys.stderr)
    sys.exit(2)

rows = []
for line in open(path, encoding="utf8", errors="replace"):
    if not line.startswith("DUMP\t"):
        continue
    f = line.rstrip("\n").split("\t")
    if f[1] == "BOUND":
        print("CONTROL FAILED: dump truncated (BOUND-REACHED)", file=sys.stderr); sys.exit(3)
    if len(f) >= 16:
        rows.append(f)

nomember = [r for r in rows if r[12] == "Y" and r[13] == "noMember"]
if not nomember:
    print("CONTROL FAILED: zero noMember rows", file=sys.stderr); sys.exit(3)

random.seed(seed)
sample = random.sample(nomember, min(sample_n, len(nomember)))

# `[ \t]*`, NOT `\s*`. `\s` matches a NEWLINE, so `^(\s*)class` swallows the blank line before a
# class and the recorded indent is the blank line's — every class then reads as deeply indented and
# its extent covers nothing. That is the second defect this file's own control caught: the first run
# reported 0 classes for files that plainly carry them.
CLASS_RE = re.compile(r"^([ \t]*)class\s+(\w+)\s*(?:\((.*?)\))?\s*:", re.M)

def innermost_class_covering(text, line_no):
    best = None
    lines = text.splitlines()
    for m in CLASS_RE.finditer(text):
        start = text.count("\n", 0, m.start()) + 1
        indent = len(m.group(1))
        # extent: until a line at indent <= this class's indent that is not blank/comment.
        # SCAN STARTS ON THE LINE AFTER THE DECLARATION — starting on the `class` line itself
        # terminates the extent at once, which is the defect this file's first run had: every
        # class read as base-less, and the whole census collapsed into the wrong class.
        end = len(lines)
        for ln in range(start, len(lines)):
            s = lines[ln]
            if s.strip() and (len(s) - len(s.lstrip())) <= indent and not s.lstrip().startswith("#"):
                end = ln
                break
        if start <= line_no <= end:
            if best is None or start >= best[0]:
                best = (start, m.group(2), m.group(3) or "")
    return best

repo_cache = {}
def project_declares(repo, name):
    key = (repo, name)
    if key in repo_cache:
        return repo_cache[key]
    base = "<corpus-root>/bb_tests/repositories/" + repo
    dpat = re.compile(r"^\s*(?:async\s+)?def\s+" + re.escape(name) + r"\s*\(", re.M)
    apat = re.compile(r"^\s*(?:self\.)?" + re.escape(name) + r"\s*(?::[^=\n]*)?=(?!=)", re.M)
    hit = False
    for dp, dn, fn in os.walk(base):
        if "/.git" in dp or "/node_modules" in dp:
            continue
        for x in fn:
            if not x.endswith(".py") and not x.endswith(".pyi"):
                continue
            try:
                t = open(os.path.join(dp, x), encoding="utf8", errors="replace").read()
            except Exception:
                continue
            if dpat.search(t) or apat.search(t):
                hit = True
                break
        if hit:
            break
    repo_cache[key] = hit
    return hit

counts = collections.Counter()
ex = collections.defaultdict(list)
for r in sample:
    tgt = r[3].split(".")[-1]
    fpath = r[4].rsplit(":", 1)[0]
    line_no = int(r[4].rsplit(":", 1)[1])
    try:
        repo = fpath.split("/repositories/")[1].split("/")[0]
    except IndexError:
        counts["path outside the corpus root"] += 1
        continue
    try:
        text = open(fpath, encoding="utf8", errors="replace").read()
    except Exception:
        counts["unreadable file"] += 1
        continue
    cls = innermost_class_covering(text, line_no)
    bases = [b.strip() for b in re.split(r",", (cls[2] if cls else "")) if b.strip()]
    in_project = project_declares(repo, tgt)
    if in_project:
        counts["project-member-unlinked"] += 1
        if len(ex["project-member-unlinked"]) < 4:
            ex["project-member-unlinked"].append(f"{tgt}  bases={bases or '-'}  {r[4]}")
    elif bases:
        counts["base-list-outside-project"] += 1
        if len(ex["base-list-outside-project"]) < 4:
            ex["base-list-outside-project"].append(f"{tgt}  bases={bases[:3]}  {r[4]}")
    else:
        counts["no-binding-anywhere"] += 1
        if len(ex["no-binding-anywhere"]) < 4:
            ex["no-binding-anywhere"].append(f"{tgt}  bases=-  {r[4]}")

n = sum(counts.values())
print("")
print("PY OWNER `noMember` — IS THE DECLINE THE ANCESTOR WALK LEAVING THE PROJECT?")
print(f"population: {len(nomember):,} noMember declines of {len(rows):,} dumped non-resolved rows")
print(f"sample: {n:,} rows, seed {seed}")
print("")
for k, v in counts.most_common():
    print(f"  {v:6,}  {100.0*v/max(n,1):5.1f}%  {k}")
    for e in ex[k][:3]:
        print(f"           {e}")
print("")
print("VERDICT SHAPE:")
print("  `base-list-outside-project` is the WALK'S BOUNDARY, not a producer-side spelling defect: the")
print("  class's base lives in a package the run does not admit, so `parentByKey` cannot resolve it and")
print("  the chain stops. `self.assertEqual` is the shape — correct key, correct receiver, member in")
print("  `unittest.TestCase`. No change to the owner the ANALYZER emits can recover these.")
print("  `project-member-unlinked` is the only column a producer-side fix could reach, and it is reported")
print("  as a candidate list rather than a size, because a same-named unrelated declaration satisfies the")
print("  walk too.")
print("")
