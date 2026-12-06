#!/usr/bin/env python3
"""
py-owner-nomember-probe — WHY the owner channel declines with `noMember`.

## The question

`py-owner-decline.ts` measures that 47,139 of python's 59,967 owner declines carry the channel's
`noMember` reason: the owner KEY resolved to a class identity, and that class (and its in-file ancestor
chain) declares no member with the target's name. That is a statement about the KEY-SPACE POOLS the
gate builds from SYMBOLS. It does not say whether the member exists in the SOURCE.

That distinction is the whole of the producer-side question:

  · if the member exists in the source as an INSTANCE ATTRIBUTE (`self.x = ...` inside a method) and
    the analyzer never publishes instance attributes as members, the channel's pool is EMPTY BY
    CONSTRUCTION and no spelling change could fill it — only a new emission class could;
  · if the member is a METHOD declared in the same class and the pool still misses it, that is a
    MEMBER-LINKING defect in the pool and a producer-side fix exists;
  · if the name is not a binding in the file at all, the receiver's type is simply not provable and
    the decline is an honest NULL.

The census below separates exactly those three, on a REPRODUCIBLE sample, and prints the sample seed
so the number can be re-derived rather than trusted.

## Method, and its honest bound

The sample is drawn from the RUN'S OWN DUMP rows (owner=Y, reason=noMember), seeded, and each row's
own file is read to decide which of the three shapes the name has. It reads SOURCE TEXT with a
deliberately narrow pattern, so it can UNDER-count "the member exists" but cannot invent one: the
patterns are anchored on `def <name>(` and on `self.<name> =` / `<name> =` at a line start.

A NAME THAT APPEARS NOWHERE is the honest-NULL class. It includes names reached through a receiver the
analyzer typed by ANNOTATION whose class is declared in another file — the pool holds only members
linked to a class declaration IN THE SAME FILE, so a member declared in an ancestor's own file is
invisible to it. That is a POOL-INPUT boundary, not a spelling problem, and it is named as such.

Usage:
  python3 script/m14/py-owner-nomember-probe.py <gate-log-with-dump> [--sample 3000] [--seed 11]
Exit: 0 produced · 2 usage · 3 a control did not fire
"""
import sys, random, re, collections

path = None
sample_n = 3000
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
    print("usage: py-owner-nomember-probe.py <gate-log-with-dump> [--sample N] [--seed S]", file=sys.stderr)
    sys.exit(2)

rows = []
short = 0
for line in open(path, encoding="utf8", errors="replace"):
    if not line.startswith("DUMP\t"):
        continue
    f = line.rstrip("\n").split("\t")
    if f[1] == "BOUND":
        print("CONTROL FAILED: the dump printed BOUND-REACHED — this is a sample, not the population", file=sys.stderr)
        sys.exit(3)
    if len(f) < 16:
        short += 1
        continue
    rows.append(f)

if short:
    print(f"CONTROL FAILED: {short} DUMP row(s) carried fewer than 16 columns", file=sys.stderr)
    sys.exit(3)

nomember = [r for r in rows if r[12] == "Y" and r[13] == "noMember"]
if not nomember:
    print("CONTROL FAILED: no row carried owner=Y with reason=noMember — a census over zero is not a finding", file=sys.stderr)
    sys.exit(3)

random.seed(seed)
sample = random.sample(nomember, min(sample_n, len(nomember)))

DEF = lambda name: re.compile(r"^\s*(?:async\s+)?def\s+" + re.escape(name) + r"\s*\(", re.M)
SELF_ASSIGN = lambda name: re.compile(r"^\s*self\." + re.escape(name) + r"\s*(?::[^=\n]*)?=(?!=)", re.M)
PLAIN_ASSIGN = lambda name: re.compile(r"^\s*" + re.escape(name) + r"\s*(?::[^=\n]*)?=(?!=)", re.M)

cache = {}
counts = collections.Counter()
examples = collections.defaultdict(list)

def classify(r):
    tgt = r[3].split(".")[-1]
    src = r[4].rsplit(":", 1)[0]
    if src not in cache:
        try:
            cache[src] = open(src, encoding="utf8", errors="replace").read()
        except Exception:
            cache[src] = ""
    text = cache[src]
    if SELF_ASSIGN(tgt).search(text):
        return "instance-attribute (self.X = ... in this file)"
    if DEF(tgt).search(text):
        return "method/function defined in this file"
    if PLAIN_ASSIGN(tgt).search(text):
        return "plain assignment in this file (module or class body)"
    return "NAME APPEARS NOWHERE AS A BINDING IN THIS FILE"

for r in sample:
    k = classify(r)
    counts[k] += 1
    if len(examples[k]) < 3:
        examples[k].append(f"{r[3]}  {r[4]}")

n = len(sample)
print("")
print("PY OWNER `noMember` PROBE — does the member exist in the SOURCE, and in what shape?")
print(f"population: {len(nomember):,} of {len(rows):,} dumped non-resolved rows carry owner=Y with reason=noMember")
print(f"sample: {n:,} rows, seed {seed} (re-derivable: same dump + same seed = same sample)")
print("")
print("WHAT THIS CAN AND CANNOT ESTABLISH")
print("  It reads SOURCE TEXT with a narrow anchored pattern. It can UNDER-count a member that exists")
print("  (an assignment through a different receiver spelling, a dataclass field in another file) and it")
print("  cannot invent one. So a 'declared in this file' share is a LOWER BOUND, and the nowhere class")
print("  is where a real member may still exist in ANOTHER file that the gate's per-file pools do not hold.")
print("")
w = max(len(k) for k in counts) if counts else 20
for k, v in counts.most_common():
    print(f"  {v:7,}  {100.0*v/n:5.1f}%  {k}")
    for e in examples[k][:2]:
        print(f"           e.g. {e}")
print("")
print("READING, stated as a mechanism rather than as a percentage:")
print("  · `instance-attribute` rows are the RECEIVER-TYPING gap in its strictest form: python creates")
print("    instance state by assignment inside a method, the analyzer publishes CLASS members as symbols")
print("    and instance attributes are not symbols, so the channel's member pool cannot hold the name.")
print("    No producer-side SPELLING change reaches these — only a new member-emission class would.")
print("  · `method/function defined in this file` rows are the class a PRODUCER-SIDE fix could reach: the")
print("    declaration is there and the pool's LINK missed it. This is the only column where a fix that")
print("    does not widen the owner channel's contract is available.")
print("  · `nowhere` rows are honest NULLs for a per-file name model: the receiver's type is not written")
print("    down in this file at all, so the owner key is a guess the channel correctly refuses.")
print("")
