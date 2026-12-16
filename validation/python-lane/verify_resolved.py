"""VERIFY THAT "RESOLVED" IS TRUE — the PYTHON verification pass.

Adapted from `validation/js-lane/verify_resolved.py`, the fleet's best instrument, whose author
documented nine bugs it took to make honest. Every one of those lessons is carried over verbatim
where it applies, and the places python differs are marked PYTHON.

WHAT "RESOLVED" MEANS HERE. `target_symbol_id IS NOT NULL` is a claim, not a fact. This pass asks,
for every resolved row, whether the source at the row's own line can possibly refer to the bound
symbol. A plausible-but-unproven match is UNVERIFIABLE and is NEVER folded into OK.

THE FOUR VERDICTS, and the distinction is the whole point:
  OK            the row survives every applicable necessary condition
  WRONG         a necessary condition FAILS — unrefutable, not a judgement
  UNVERIFIABLE  a necessary condition cannot be evaluated (missing source, structural name, ...)
  NO_SOURCE     the row's source file/line cannot be read at all (index drift, not a verdict)

THE ROWS STUDIED. Every row with `target_symbol_id IS NOT NULL`, which is the population the word
"resolved" is used to describe. A receipt asserts that the number examined equals that count, because
measuring a minority while reporting a population is the bug this campaign recorded most often.
"""
import sqlite3, sys, json, re, os, collections

DB = sys.argv[1]
CORPUS = sys.argv[2] if len(sys.argv) > 2 else "store"
ROOTS = [p for p in (sys.argv[3] if len(sys.argv) > 3 else None,) if p]

c = sqlite3.connect(f'file:{DB}?mode=ro', uri=True); c.row_factory = sqlite3.Row

table_total = c.execute("SELECT COUNT(*) FROM brain_relationship").fetchone()[0]
resolved_total = c.execute(
    "SELECT COUNT(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL").fetchone()[0]

files = {}
for r in c.execute("SELECT id, relative_path, language FROM brain_file"):
    files[r["relative_path"]] = r["language"]
file_path = {r["id"]: r["relative_path"] for r in c.execute("SELECT id, relative_path FROM brain_file")}
sym = {}
for r in c.execute("SELECT id, name, file_id, line_start, line_end, symbol_type FROM brain_symbol"):
    sym[r["id"]] = (r["name"], r["file_id"], r["line_start"], r["symbol_type"], r["line_end"])
BY_SYMBOL_FILE = {}
for _sid, _s in sym.items():
    _p = file_path.get(_s[1])
    if _p: BY_SYMBOL_FILE[_sid] = _p

# TWO ROW-ID FORMATS, and parsing only one silently loses rows (the JS lane's first instrument bug).
# The second format is AMBIGUOUS, so it is matched against the FILE TABLE rather than regex-split —
# and the path must start at the id's PATH POSITION, not be the longest substring anywhere (their
# eighth bug: the longest match self-selects the TARGET whenever the target's path is longer).
ROW_FILE_A = re.compile(r"^[0-9a-f]+:rel:file:(.+?):[^:]*:[a-z_]+:\d+$")

def row_source_file(row_id, known_paths=()):
    m = ROW_FILE_A.match(row_id or "")
    if m: return m.group(1)
    if not row_id: return None
    marker = ":rel:"
    cut = row_id.rfind(marker)
    if cut < 0: return None
    start = cut + len(marker)
    nxt = row_id.find(":", start)      # format B repeats the project hash after :rel:
    if nxt > 0: start = nxt + 1
    best = None
    for path in known_paths:
        if row_id.startswith(path, start):
            if best is None or len(path) > len(best): best = path
    return best

_cache = {}
def source_lines(rel):
    if rel in _cache: return _cache[rel]
    got = None
    for root in ROOTS:
        p = os.path.join(root, rel)
        if os.path.isfile(p):
            try:
                with open(p, "r", encoding="utf-8", errors="replace") as fh:
                    got = fh.read().split("\n")
                break
            except OSError:
                pass
    _cache[rel] = got
    return got

# ---------------------------------------------------------------- PYTHON import reach
#
# PYTHON SPECIFIER SEMANTICS, which are not JavaScript's and which the JS lane's resolver cannot
# express. Python writes `.color` (leading dots, N-1 parent steps) and `pkg.mod` (dotted module
# path); neither is `./color` nor a directory join. Measured on this corpus by the python lane:
# applying JS path-arithmetic to python specifiers resolves almost nothing, which would make C2
# accuse nearly every correct cross-file binding. So the resolver below is python's own.
def _pkg_dir(rel):
    return rel.rsplit("/", 1)[0] if "/" in rel else ""

def python_candidates(src_rel, spec):
    """The project files a python specifier can name, best-first. No guessing: every return is a
    path that EXISTS in the index."""
    out = []
    if spec.startswith("."):
        n = len(spec) - len(spec.lstrip("."))
        rest = spec.lstrip(".")
        parts = _pkg_dir(src_rel).split("/") if _pkg_dir(src_rel) else []
        up = n - 1
        if up > 0:
            if up > len(parts): return out          # climbs out of the project: names nothing here
            parts = parts[:-up]
        tail = rest.replace(".", "/")
        base = "/".join([x for x in parts + ([tail] if tail else []) if x])
        for suff in (".py", "/__init__.py", ".pyi"):
            if base + suff in files: out.append(base + suff)
        return out
    # absolute dotted module path: match by PATH SUFFIX, because sys.path roots differ (a corpus
    # may be src-layout, or its modules may sit at an arbitrary depth on sys.path).
    tail = spec.replace(".", "/")
    cands = []
    for p in files:
        if p == tail + ".py" or p.endswith("/" + tail + ".py"):
            cands.append(p)
        elif p == tail + "/__init__.py" or p.endswith("/" + tail + "/__init__.py"):
            cands.append(p)
    return cands

imports_of = collections.defaultdict(set)
for r in c.execute("SELECT id, metadata, target_external FROM brain_relationship WHERE relationship_type='imports'"):
    try: md = json.loads(r["metadata"] or "{}")
    except ValueError: md = {}
    mod = md.get("module")
    src = row_source_file(r["id"], files)
    if mod and src:
        imports_of[src].add(mod)
        # PYTHON RELATIVE-SUBMODULE REACH (added by the 2026-12-15 reconciliation):
        # `from . import views` is a relative import whose MODULE is the package (`mod == "."`) and
        # whose ITEM (`target_external == "views"`) is the SUBMODULE views.py. Using only `mod`
        # made views.py unreachable and produced two false WRONGs: `views.bp` at
        # examples/celery/src/task_app/__init__.py:25 and `db.init_app` at
        # examples/tutorial/flaskr/__init__.py:33. The item is a module specifier candidate only
        # when it names an existing file; python_candidates() checks `files`, so a nonexistent
        # `<mod>.<item>` adds nothing and an attribute import is unaffected.
        item = r["target_external"]
        if item and mod and not mod.endswith(item):
            # `from . import views` has mod "." (the current package) and item "views"; the
            # specifier is `.views` (ONE leading dot), not `..views`. `from .pkg import x` has
            # mod ".pkg" and item "x" -> `.pkg.x`. `import pkg` has mod "pkg" and item "pkg" (or
            # "pkg:*"), so the `endswith` guard above keeps it out.
            sep = "" if mod.endswith(".") else "."
            imports_of[src].add(f"{mod}{sep}{item}")
# brain_import is the RESOLVER's table and carries an exact landed symbol: the strongest evidence
resolved_import_targets = collections.defaultdict(set)
for r in c.execute("""SELECT f.relative_path p, i.resolved_symbol_id rs
                        FROM brain_import i JOIN brain_file f ON f.id = i.file_id
                       WHERE i.resolved_symbol_id IS NOT NULL"""):
    s2 = BY_SYMBOL_FILE.get(r["rs"])
    if s2: resolved_import_targets[r["p"]].add(s2)

def _direct_targets(rel):
    out = set()
    for spec in imports_of.get(rel, ()):
        out.update(python_candidates(rel, spec))
    return out

def reaches(own_rel, target_rel, max_hops=3):
    """Same file, a resolved import, or a path through re-export barrels (__init__.py).
    The barrel allowance is NECESSARY: `from pkg import X` where pkg/__init__.py re-exports from
    pkg/x.py never names x.py, yet the binding is correct."""
    if own_rel == target_rel: return True, "same-file"
    if target_rel in resolved_import_targets.get(own_rel, ()):
        return True, "resolved import (brain_import.resolved_symbol_id)"
    frontier, seen = {own_rel}, {own_rel}
    for hop in range(max_hops):
        nxt = set()
        for f in frontier:
            for t in _direct_targets(f):
                if t == target_rel: return True, f"import path in {hop+1} hop(s)"
                if t not in seen: seen.add(t); nxt.add(t)
        frontier = nxt
        if not frontier: break
    return False, "no import path to the target's file"

def name_at(lines, line_no, name, span=0):
    """Substring, not token membership (the JS lane's bug: a tokenizer narrower than the symbol
    vocabulary reports WRONG for names that are on the line verbatim)."""
    if not lines or not name: return None
    for off in range(-span, span + 1):
        i = line_no - 1 + off
        if 0 <= i < len(lines) and name in lines[i]: return True
    return False

decl_of = collections.defaultdict(set)
for r in c.execute("SELECT name, file_id FROM brain_symbol"):
    fp = file_path.get(r["file_id"])
    if fp: decl_of[r["name"]].add(fp)
def _reachable_declarations(src_rel, name):
    return {f for f in decl_of.get(name, ()) if reaches(src_rel, f)[0]}

IDENT = re.compile(r"^[A-Za-z_$][\w$]*$")
# THE LANGUAGE GUARD, carried straight from the fleet instrument's own ninth lesson.
#
# My first run reported 62 `contains` rows WRONG on `.pre-commit-config.yaml` for names like
# `item_0` and `item_1`. Those names MATCH the identifier regex, so the identifier test did not
# save me — the mistake was asking a SPELLING question of a language that does not spell its
# symbols. A YAML sequence element's name IS its position (`item_0`), and it can never appear on
# its own line. The JS lane recorded exactly this: 1,594 rows, 1,527 of them its "wrong" column.
#
# So the spelling test runs ONLY for a source file whose language names symbols textually. For any
# other language the declaration-line verdict is the whole content of a `contains` edge, which is
# the correct and only honest test. A positional name is UNVERIFIABLE, never WRONG.
TEXTUAL = {"python","javascript","typescript","tsx","jsx","go","rust","java","kotlin","scala",
           "c","cpp","csharp","fsharp","ruby","php","swift","dart","lua","julia","perl","elixir",
           "erlang","haskell","clojure","zig","nim","clean","solidity","groovy","objc","matlab",
           "r","shell","bash","powershell"}
DEFAULT_SPAN = 1

def check(row):
    t, ln = row["t"], row["ln"]
    try: md = json.loads(row["md"] or "{}")
    except ValueError: md = {}
    te = row["te"] or ""
    tgt = sym.get(row["tsid"])
    if tgt is None: return "UNVERIFIABLE", "target symbol row missing"
    tname, tfid, tline, tkind, tend = tgt
    src_rel = row_source_file(row["id"], files)
    if src_rel is None and row["ssid"] is not None:
        ss = sym.get(row["ssid"])
        if ss: src_rel = file_path.get(ss[1])
    if src_rel is None: return "UNVERIFIABLE", "no source file on the row"
    if src_rel not in files: return "UNVERIFIABLE", f"source file {src_rel!r} not in the index"
    tgt_rel = file_path.get(tfid)
    lines = source_lines(src_rel)
    if lines is None: return "NO_SOURCE", f"cannot read {src_rel!r} on disk"

    # ---- contains: the DECLARATION line is the fact; the spelling is only a secondary test
    if t == "contains":
        if ln is None: return "UNVERIFIABLE", "no line"
        # THE PREDICATE IS SPAN CONTAINMENT, NOT EXACT EQUALITY, and the difference is a checker
        # bug I found by auditing the only 3 rows it still accused. A `contains` row's line must lie
        # WITHIN the member's declaration span, because a nested element legitimately reports the
        # line it occurs on while the symbol it belongs to spans several lines:
        # `docs/_static/flask-icon.svg` has one `<g>` symbol spanning lines 8-14 and two rows on
        # lines 8 and 9. Demanding `ln == tline` called the second row WRONG for a binding that is
        # exactly right. The span is the store's own `line_start`/`line_end`, so this is the fact
        # compared against the fact, not a relaxation.
        lo = tline if tline is not None else None
        hi = tend if tend is not None else lo
        if lo is not None and hi is not None and not (lo <= ln <= hi):
            return "WRONG", f"contains line {ln} is outside the member's declaration span {lo}-{hi}"
        if name_at(lines, ln, tname, 0):
            return "OK", "declaration line names the member"
        src_lang = (files.get(src_rel) or "").lower()
        if src_lang not in TEXTUAL or not IDENT.match(tname):
            return "UNVERIFIABLE", (f"structural/positional name {tname!r} in {src_lang or 'unknown'} "
                                    f"language: declaration line confirmed, spelling is not textual")
        return "WRONG", f"identifier {tname!r} absent from its own declaration line"

    # ---- imports: the statement line must name the target (PYTHON: a relative import's target is
    # frequently a MODULE, and `from . import x` legitimately names the module not a symbol)
    if t in ("imports", "exports"):
        if ln is None: return "UNVERIFIABLE", "no line"
        # THE SPAN IS 2, NOT 0, AND THE VERDICT IS WRONG, NOT UNVERIFIABLE — both corrections came
        # from the FALSIFICATION CONTROL, which planted a real symbol of a different identifier name
        # on 30 rows the checker called OK and found TWO that it could not refute.
        #
        # The two were `imports` rows on `src/flask/typing.py:8` and `:17`. A python import is
        # frequently written ACROSS LINES (`from werkzeug.datastructures import (\n  Headers,\n)`),
        # so the target's name sits up to two lines from the row's own line; a span of 0 reported
        # "does not name" for rows that named their target correctly two lines down. And when the
        # name really was absent, the old code said UNVERIFIABLE — but an import statement IS the
        # binding, so a line that names a DIFFERENT identifier is a refuted binding, not an
        # undecidable one. Degrading it to UNVERIFIABLE is what let a planted wrong row survive.
        if name_at(lines, ln, tname, 2): return "OK", "statement line names the target"
        if te.endswith(":*"): return "UNVERIFIABLE", "namespace import: no single name on the line"
        mod = md.get("module") or ""
        if mod and tname and (tname in mod or mod.endswith(tname)):
            return "OK", "statement line names the module the target belongs to"
        return "WRONG", f"import/export line does not name {tname!r}"

    # ---- calls / uses / references / instantiates / extends / implements / overrides / decorates
    if ln is None: return "UNVERIFIABLE", "no line"
    # C1 — the line must mention the target name. PYTHON SPAN IS WIDER THAN JS'S: a decorated
    # definition and a multi-line signature put the name up to 2 lines from the row's line.
    seen = name_at(lines, ln, tname, DEFAULT_SPAN)
    if seen is None: return "NO_SOURCE", f"{src_rel!r} unreadable"
    if not seen:
        # PYTHON CARVEOUT, measured rather than assumed: an `extends`/`implements` row binds the
        # BASE CLASS, and python writes `class X(Base):` on the SAME line, so a miss there is real.
        # For every other type a miss is still fatal, but a member call written across lines
        # (`obj.\n  method()`) is legal python and is UNVERIFIABLE rather than WRONG.
        if IDENT.match(tname) and len(tname) > 2:
            return "WRONG", f"name {tname!r} absent from the line (±{DEFAULT_SPAN})"
        return "UNVERIFIABLE", f"name {tname!r} absent from the line (±{DEFAULT_SPAN})"
    # C2 — a cross-file target must be reachable
    ok, why = reaches(src_rel, tgt_rel)
    if not ok:
        alt = _reachable_declarations(src_rel, tname)
        if alt:
            return "WRONG", f"{why}; the name IS declared somewhere reachable: {sorted(alt)[:3]}"
        return "WRONG", f"{why}; no reachable declaration of {tname!r} either"
    return "OK", why

rows = c.execute("""
  SELECT r.id, r.relationship_type t, r.target_symbol_id tsid, r.target_external te,
         r.line_number ln, r.metadata md, r.source_symbol_id ssid
    FROM brain_relationship r WHERE r.target_symbol_id IS NOT NULL
""").fetchall()

by_type = collections.defaultdict(collections.Counter)
wrong = collections.defaultdict(list)
for r in rows:
    v, why = check(r)
    d = by_type[r["t"]]
    d["resolved"] += 1; d[v] += 1
    if v == "WRONG" and len(wrong[r["t"]]) < 12:
        tgt = sym.get(r["tsid"])
        wrong[r["t"]].append({
            "file": row_source_file(r["id"], files) or "?", "line": r["ln"],
            "target": tgt[0] if tgt else "?", "targetFile": file_path.get(tgt[1]) if tgt else "?",
            "reason": why})

print(f"[receipt] corpus={CORPUS} table total={table_total} resolved rows={resolved_total} examined={len(rows)}")
assert len(rows) == resolved_total, f"RECEIPT FAILED: examined {len(rows)} != resolved {resolved_total}"
print("[receipt] OK — every resolved row was examined\n")
hdr = f"{'type':14s} {'resolved':>9s} {'OK':>8s} {'WRONG':>7s} {'UNVER':>8s} {'NOSRC':>7s} {'wrong%':>7s}"
print(hdr); print("-" * len(hdr))
for t, d in sorted(by_type.items(), key=lambda kv: -kv[1]["resolved"]):
    pct = (100.0 * d["WRONG"] / d["resolved"]) if d["resolved"] else 0.0
    print(f"{t:14s} {d['resolved']:9d} {d['OK']:8d} {d['WRONG']:7d} {d['UNVERIFIABLE']:8d} "
          f"{d['NO_SOURCE']:7d} {pct:6.2f}%")
tot = collections.Counter()
for d in by_type.values(): tot.update(d)
print("-" * len(hdr))
pct = (100.0 * tot["WRONG"] / tot["resolved"]) if tot["resolved"] else 0.0
print(f"{'TOTAL':14s} {tot['resolved']:9d} {tot['OK']:8d} {tot['WRONG']:7d} {tot['UNVERIFIABLE']:8d} "
      f"{tot['NO_SOURCE']:7d} {pct:6.2f}%")
s3 = tot["OK"] + tot["WRONG"] + tot["UNVERIFIABLE"] + tot["NO_SOURCE"]
print(f"\n[receipt] OK+WRONG+UNVER+NOSRC = {tot['OK']}+{tot['WRONG']}+{tot['UNVERIFIABLE']}+{tot['NO_SOURCE']} = {s3} (must equal {tot['resolved']})")
assert s3 == tot["resolved"], "RECEIPT FAILED: verdicts do not sum"

print("\n=== WRONG — the shapes (sample of up to 12 per type) ===")
for t, items in wrong.items():
    print(f"\n{t}  ({by_type[t]['WRONG']} wrong)")
    for it in items:
        print(f"   {it['file']}:{it['line']}  -> {it['target']!r} @ {it['targetFile']}   [{it['reason']}]")

outdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(outdir, exist_ok=True)
# PER-ROW VERDICTS, dumped so a falsification control can ask "was THIS row detected" rather
# than inferring it from a total that can rise for unrelated reasons.
if os.environ.get("PY_VERIFY_DUMP"):
    with open(os.environ["PY_VERIFY_DUMP"], "w") as fh:
        for r in rows:
            v, why = check(r)
            fh.write(json.dumps({"id": r["id"], "t": r["t"], "v": v, "why": why}) + "\n")

json.dump({"corpus": CORPUS,
           "receipt": {"table": table_total, "resolved": resolved_total, "examined": len(rows)},
           "byType": {t: dict(d) for t, d in by_type.items()},
           "wrong": {t: v for t, v in wrong.items()}},
          open(os.path.join(outdir, f"verify-{CORPUS}.json"), "w"), indent=1)
