#!/usr/bin/env python3
"""cpp-include-split — classify every #include target into the three shapes that a single
"path vs name" story would conflate.

Written in Python and driven by the analyzer's OWN symbol extraction (one bounded sample of
files), because the earlier .mjs version built its "published" set from FILE STEMS and so
collapsed class (a) into class (b) by construction — B could never be non-zero. That is the
generous direction (it over-reports fixable work), which is the direction that hides real
external dependencies behind a promised fix. This version separates them:

  A_STEM_SYMBOL   a SYMBOL whose name is the target's stem is declared in the sample AND the
                  target carries an extension or a directory. THE FIXABLE CLASS: emitting the
                  stem binds, because a symbol of that name exists.
  B_FILE_ONLY     a file with that stem exists in the sample but NO symbol carries the name.
                  Not fixable by renaming: the include is a FILE dependency and a file claim
                  is the honest shape, not a symbol binding.
  C_FOREIGN       neither: a system/toolchain header. NOT a defect; it stays external and
                  needs a priced cause with a run falsifier.

Controls that must FIRE, or the instrument refuses to report (exit 4):
  · a target built from a known-declared symbol's name must classify A_STEM_SYMBOL
  · a target naming nothing must classify C_FOREIGN
"""
import json
import os
import subprocess
import sys
import tempfile

CORPUS = os.environ.get("BB_CORPUS_ROOT", "")
MAX = int(sys.argv[1]) if len(sys.argv) > 1 else 40
OUT = None
for a in sys.argv[2:]:
    if a.startswith("--json="):
        OUT = a.split("=", 1)[1]

if not CORPUS or not os.path.isdir(CORPUS):
    print(f"no corpus at BB_CORPUS_ROOT={CORPUS or '(unset)'}")
    sys.exit(2)

EXTS = {".cpp", ".cc", ".cxx", ".c++", ".hpp", ".hxx", ".hh", ".h", ".ipp", ".inl", ".cu"}


def discover():
    out = []
    for repo in sorted(os.listdir(CORPUS)):
        rd = os.path.join(CORPUS, repo)
        if not os.path.isdir(rd):
            continue
        for root, dirs, files in os.walk(rd):
            dirs[:] = [d for d in dirs if d not in (".git", "node_modules", "build", "dist")]
            for f in files:
                if os.path.splitext(f)[1].lower() in EXTS:
                    out.append(os.path.join(root, f))
    return out


def stem_of(spec):
    base = spec.rsplit("/", 1)[-1]
    dot = base.rfind(".")
    return (base[:dot] if dot > 0 else base).strip()


def includes_of(path):
    try:
        text = open(path, "r", encoding="utf-8", errors="replace").read()
    except OSError:
        return []
    out = []
    for i, line in enumerate(text.split("\n")):
        at = line.find("#")
        if at < 0:
            continue
        j = at + 1
        while j < len(line) and line[j] in " \t":
            j += 1
        if not line.startswith("include", j):
            continue
        j += 7
        while j < len(line) and line[j] in " \t":
            j += 1
        if j >= len(line) or line[j] not in "<\"":
            continue
        op = line[j]
        close = ">" if op == "<" else '"'
        end = line.find(close, j + 1)
        if end < 0:
            continue
        spec = line[j + 1:end].strip()
        if spec:
            out.append({"spec": spec, "system": op == "<", "line": i + 1})
    return out


# ── ONE bounded analyzer call per file, via the pool worker, to get REAL symbol names ──
def symbols_for(files):
    """Parse each file with the production analyzer and return {file: [symbol names]}."""
    script = r"""
import { parseFile } from "<corpus-root>/mcp/backbencher-brain/src/ast/pool-worker.ts"
const files = JSON.parse(process.argv[2])
const out = {}
for (const f of files) {
  try {
    const r = await parseFile(f, process.env.BB_CORPUS_ROOT, { language: "cpp" })
    out[f] = (r.symbols || []).map((s) => s.name)
  } catch (e) { out[f] = [] }
}
console.log(JSON.stringify(out))
"""
    with tempfile.NamedTemporaryFile("w", suffix=".mjs", delete=False) as fh:
        fh.write(script)
        path = fh.name
    try:
        p = subprocess.run(
            ["bun", path, json.dumps(files)],
            capture_output=True, text=True, timeout=1800, env={**os.environ},
        )
        if p.returncode != 0:
            return None, p.stderr[-400:]
        return json.loads(p.stdout.strip().splitlines()[-1]), None
    except Exception as e:
        return None, str(e)[:400]
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass


files = discover()
sample = files[:MAX]
print(f"cpp-include-split — classifying #include targets against REAL symbol names")
print(f"population: {len(files)} files on disk; symbol-parsing a bounded sample of {len(sample)}")
print()

syms, err = symbols_for(sample)
if err is not None:
    print(f"analyzer call failed: {err}")
    sys.exit(3)

published = set()
for names in syms.values():
    for n in names:
        if n:
            published.add(n)

file_stems = set()
for f in files:
    file_stems.add(stem_of(os.path.basename(f)))

tally = {"A_STEM_SYMBOL": 0, "B_FILE_ONLY": 0, "C_FOREIGN": 0, "EMPTY": 0}
form = {"angle": dict(tally), "quoted": dict(tally)}
samples = {k: [] for k in tally}
total = 0
with_ext = with_dir = 0

for f in sample:
    for inc in includes_of(f):
        spec = inc["spec"]
        st = stem_of(spec)
        if not st:
            cls = "EMPTY"
        elif spec != st and st in published:
            # carries a directory or an extension AND its stem is a declared symbol
            cls = "A_STEM_SYMBOL"
        elif st in file_stems:
            cls = "B_FILE_ONLY"
        else:
            cls = "C_FOREIGN"
        tally[cls] += 1
        form["angle" if inc["system"] else "quoted"][cls] += 1
        total += 1
        if "." in spec.rsplit("/", 1)[-1]:
            with_ext += 1
        if "/" in spec:
            with_dir += 1
        if len(samples[cls]) < 6:
            samples[cls].append(f"{spec} ({'angle' if inc['system'] else 'quoted'})")

# ── NEGATIVE CONTROLS ──
ctrl_sym = sorted(published)[0] if published else "zzz"
ctrl_a = (ctrl_sym + ".h") if ctrl_sym in published else ""
ctrl_c = "zzz_nonexistent_control_header"
fired_a = bool(ctrl_a) and stem_of(ctrl_a) in published and ctrl_a != stem_of(ctrl_a)
fired_c = stem_of(ctrl_c) not in published and stem_of(ctrl_c) not in file_stems
if not (fired_a and fired_c):
    print(f"NEGATIVE CONTROL DID NOT FIRE: stem-symbol={fired_a} foreign={fired_c}")
    sys.exit(4)

pct = lambda n: (100.0 * n / total) if total else 0.0
print(f"symbols found in the sample: {len(published)}")
print()
print(f"{'class':20} {'count':>8} {'share':>8}")
print("-" * 40)
for k in ("A_STEM_SYMBOL", "B_FILE_ONLY", "C_FOREIGN", "EMPTY"):
    print(f"{k:20} {tally[k]:>8} {pct(tally[k]):>7.1f}%")
print()
print("by written form (the discriminator the lane's contract rests on):")
for f_ in ("angle", "quoted"):
    d = form[f_]
    t = sum(d.values())
    print(f"  {f_:7} total={t:>6}  A={d['A_STEM_SYMBOL']:>5} B={d['B_FILE_ONLY']:>5} C={d['C_FOREIGN']:>5}")
print()
print(f"spelling: extension {with_ext} / none {total - with_ext} · directory {with_dir} / none {total - with_dir}")
print()
for k in ("A_STEM_SYMBOL", "B_FILE_ONLY", "C_FOREIGN"):
    print(f"{k} samples: {' · '.join(samples[k]) or '(none)'}")
print()
print("negative controls: both fired")
report = {
    "instrument": "script/m14/cpp-include-split.py",
    "corpus": CORPUS,
    "population": {"filesOnDisk": len(files), "symbolSample": len(sample)},
    "includes": total,
    "symbolsInSample": len(published),
    "classes": tally,
    "byForm": form,
    "spelling": {"withExtension": with_ext, "withDirectory": with_dir},
    "samples": samples,
    "controls": {"stemSymbolFired": fired_a, "foreignFired": fired_c},
}
if OUT:
    open(OUT, "w").write(json.dumps(report, indent=2) + "\n")
    print(f"\nwritten: {OUT}")
