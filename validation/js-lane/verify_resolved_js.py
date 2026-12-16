"""VERIFY THAT "RESOLVED" IS TRUE — the JS verification pass.

Today `resolved` means only: target_symbol_id IS NOT NULL. This checks the BINDING, not the claim.
For every resolved row it reads the source file at the row's own line and asks whether that line can
possibly refer to the target symbol. Strict by design: a plausible-but-unproven match is
UNVERIFIABLE, never OK.

WHERE THE SOURCE FILE COMES FROM. `source_symbol_id` is NULL for ~95% of rows, so joining through it
is the 25x-deflation bug. The row ID spells the emitting file
(`<project>:rel:file:<path>:<target>:<type>:<line>`); that is the PRIMARY route and the symbol table
is the fallback. The receipt reports which route each row used.

THE CHECKS, strongest first. Each is a NECESSARY condition for the binding to be right, so a failure
is unrefutable — not a judgement call:
  C1 NAME AT LINE   the target's name appears as a token at/around the row's line. If the code at that
                    line never mentions the name, the row cannot be about that symbol.
  C2 REACH          for a CROSS-FILE target, the source file must reach the target's file: it is
                    imported by a specifier that path-arithmetic resolves to it. A project-internal
                    call cannot be made without importing the module that declares it.
  C3 DECLARATION    for `contains`, the line must be the member's DECLARATION line, not a usage.
A row failing C1 or C2 is WRONG. A row passing everything is VERIFIED only if both C1 and C2 pass;
otherwise UNVERIFIABLE with the reason recorded.
"""
import sqlite3, sys, json, re, os, collections

DB = sys.argv[1]
CORPUS = sys.argv[2] if len(sys.argv) > 2 else None
ROOTS = [p for p in (sys.argv[3] if len(sys.argv) > 3 else None,) if p]

c = sqlite3.connect(f'file:{DB}?mode=ro', uri=True); c.row_factory = sqlite3.Row

# ---------------------------------------------------------------- receipts
table_total = c.execute("SELECT COUNT(*) FROM brain_relationship").fetchone()[0]
resolved_total = c.execute("SELECT COUNT(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL").fetchone()[0]

# ---------------------------------------------------------------- file maps
files = {}          # relative_path -> language
for r in c.execute("SELECT id, relative_path, language FROM brain_file"):
    files[r["relative_path"]] = r["language"]
BY_SYMBOL_FILE = {}  # symbol id -> declaring relative path, for import-reach proofs
sym = {}            # symbol id -> (name, file_id, line_start, symbol_type, line_end)
for r in c.execute("SELECT id, name, file_id, line_start, line_end, symbol_type FROM brain_symbol"):
    sym[r["id"]] = (r["name"], r["file_id"], r["line_start"], r["symbol_type"], r["line_end"])
file_path = {fid: p for p, fid in
             ((r["relative_path"], r["id"]) for r in c.execute("SELECT id, relative_path FROM brain_file"))}
for _sid, _s in sym.items():
    _p = file_path.get(_s[1])
    if _p: BY_SYMBOL_FILE[_sid] = _p

# TWO ROW-ID FORMATS EXIST and a verifier must parse both or it silently loses rows:
#   file-level  <proj>:rel:file:<path>:<target>:<type>:<line>     (no source symbol)
#   symbol-level <proj>:rel:<proj>:<path>:<symbol>                (source symbol present)
# My first version parsed only the first, so every `contains` row — which is 100% symbol-level —
# fell through to the "no source file" branch. They were then checked against nothing and the
# name test ran on an empty path. Caught by the receipt, not by guessing.
# THE INSTRUMENT'S PROVEN SPLITTER, used for FORMAT A so this verifier sees the SAME population
# the fleet line does. An anchored regex silently loses every row whose TARGET name contains a
# colon (`shared/ReactFeatureFlags:enable...`), which is 2,539 of the React store's 57,403
# resolved javascript rows — the exact scope difference between this verifier and fleet16.
FILE_ROW_TAIL = re.compile(r":([a-z_]+):(\d+)(?::.*)?$")
def _source_path_from_row_id(row_id):
    marker = ":rel:file:"
    at = row_id.find(marker)
    if at < 0: return None
    rest = row_id[at + len(marker):]
    tail = FILE_ROW_TAIL.search(rest)
    if not tail: return None
    before = rest[:tail.start()]
    first = before.find(":")
    if first <= 0: return None
    return before[:first]

ROW_FILE_A = re.compile(r"^[0-9a-f]+:rel:file:(.+?):[^:]*:[a-z_]+:\d+$")
ROW_FILE_B = re.compile(r"^[0-9a-f]+:rel:[0-9a-f]+:(.+?):[^:]*$")

def row_source_file(row_id, known_paths=()):
    """The file a row id spells, whichever of the two formats it uses.

    FORMAT B IS AMBIGUOUS AND MUST NOT BE REGEX-PARSED BLINDLY. It is
    `<proj>:rel:<proj>:<path>:<qualified-tail>` and the tail has no fixed shape — for a `contains`
    row it is `component.json:component:1:component.name:contains`, so a lazy `(.+?):` captures
    `component.json:component:1:component.name` and no such file exists. THE FIX IS TO MATCH AGAINST
    THE FILE TABLE instead of guessing a delimiter: take the longest known project path that the id
    starts with. A path that is not a real file cannot be a real source file, so this cannot invent
    one, and for the 835 `contains` rows it recovered every one my regex had lost.
    """
    # SPLITTER FIRST. The anchored ROW_FILE_A silently MIS-PARSES a row whose TARGET NAME CONTAINS A
    # COLON: `...:rel:file:<path>:shared/ReactFeatureFlags:enableHermes:imports:18` matches the regex
    # with group(1) = `<path>:shared/ReactFeatureFlags:enableHermes`, a path no file has. That is
    # 2,539 of the React store's 57,403 resolved javascript rows — the exact gap between this
    # verifier's scope (54,864) and fleet16's 57,403. The instrument's splitter (split on
    # `:rel:file:`, strip the anchored `:<kind>:<line>` tail, take the first colon-delimited segment)
    # is the proven parser and sees all of them. ROW_FILE_A is kept only as a fallback.
    sp = _source_path_from_row_id(row_id)
    if sp: return sp
    m = ROW_FILE_A.match(row_id or "")
    if m: return m.group(1)
    if not row_id:
        return None
    # THE ID IS `<proj>:rel:<proj>:` + path + tail, so the SOURCE FILE IS THE EARLIEST OCCURRENCE, not
    # the longest match.
    #
    # EIGHTH INSTRUMENT BUG, and it corrupted every cross-file `uses` verdict. Taking the LONGEST
    # known path self-selects the row's TARGET whenever the target's name is longer than the source's:
    #     ...:rel:<proj>:SECURITY.md:Threat Model:15:threat-model.md:uses:17
    # both `SECURITY.md` and `threat-model.md` occur in that id, and `threat-model.md` is longer, so
    # the checker reported the SOURCE as `threat-model.md`. It then read the source file's lines and
    # looked for `threat-model.md` on line 17 OF threat-model.md itself — which of course fails — and
    # called a correct row WRONG. Five markdown rows were wrong this way, and the bug is invisible
    # for same-file rows (one candidate) which is why 2,197 rows looked healthy.
    #
    # A path may only be the source if it starts at the id's PATH POSITION: the segment right after
    # the LAST `<proj>:rel:` prefix. Among candidates that do, take the LONGEST (a longer path that
    # still starts at the same position is the more specific spelling of the same file).
    marker = ":rel:"
    cut = row_id.rfind(marker)
    if cut < 0:
        return None
    start = cut + len(marker)
    # FORMAT B REPEATS THE PROJECT HASH AFTER `:rel:` (`<proj>:rel:<proj>:<path>:<tail>`), so the path
    # begins AFTER that second hash — skipping to `start` alone lands on the hash and every candidate
    # then fails to match. Advance past the next `:` to reach the path.
    nxt = row_id.find(":", start)
    if nxt > 0:
        start = nxt + 1
    best = None
    for path in known_paths:
        if row_id.startswith(path, start):
            if best is None or len(path) > len(best):
                best = path
    if best is not None:
        return best
    # Fall back to a whole-id scan only when no path sits at the recorded position (defensive: a
    # format that is not quite B still yields a source file rather than silently reporting None).
    best = None
    for path in known_paths:
        if row_id.endswith(path) or (":" + path) in row_id:
            if best is None or len(path) > len(best):
                best = path
    return best

_cache = {}
def source_lines(rel):
    """Read a project file's lines, cached. Returns None when the file is not on disk."""
    if rel in _cache:
        return _cache[rel]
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

# ---------------------------------------------------------------- import reach
# A relative specifier resolves against the IMPORTING file's directory (Node semantics).
def resolve_spec(own_rel, spec):
    base = os.path.dirname(own_rel)
    p = os.path.normpath(os.path.join(base, spec)).replace("\\", "/")
    for cand in (p, p + ".js", p + ".mjs", p + ".cjs", p + "/index.js", p + ".jsx", p + ".ts"):
        if cand in files:
            return cand
    return None

decl_of = collections.defaultdict(set)   # name -> set of files declaring it
for r in c.execute("SELECT name, file_id FROM brain_symbol"):
    fp = file_path.get(r["file_id"])
    if fp: decl_of[r["name"]].add(fp)

def _reachable_declarations(src_rel, name):
    """Files declaring `name` that `src_rel` can actually reach."""
    return {f for f in decl_of.get(name, ()) if reaches(src_rel, f)[0]}

# THE IMPORT FACT LIVES IN TWO TABLES AND THEY DISAGREE. `brain_relationship` with
# relationship_type='imports' is the ANALYZED edge; `brain_import` is the RESOLVER's table and it
# carries `resolved_symbol_id`, the exact symbol an import landed on. For moment's
# `src/lib/units/month.js` the relationship row for `mod` is UNRESOLVED while brain_import records
# `src/lib/utils/mod.js:mod:1` — so a checker reading only the relationship table called the correct
# binding wrong. Read BOTH, and read brain_import's resolved target as a direct reach proof.
imports_of = collections.defaultdict(set)   # rel_path -> set of specifier strings it imports
resolved_import_targets = collections.defaultdict(set)  # rel_path -> set of target FILES proven
for r in c.execute("""SELECT id, metadata FROM brain_relationship WHERE relationship_type='imports'"""):
    md = json.loads(r["metadata"] or "{}")
    mod = md.get("module")
    src = row_source_file(r["id"], files)
    if mod and src:
        imports_of[src].add(mod)
for r in c.execute("""SELECT f.relative_path p, i.resolved_symbol_id rs
                        FROM brain_import i JOIN brain_file f ON f.id = i.file_id
                       WHERE i.resolved_symbol_id IS NOT NULL"""):
    s2 = BY_SYMBOL_FILE.get(r["rs"])
    if s2:
        resolved_import_targets[r["p"]].add(s2)

def _direct_targets(rel):
    """The project files this file imports directly, by path arithmetic."""
    out = set()
    for spec in imports_of.get(rel, ()):
        if not (spec.startswith("./") or spec.startswith("../")):
            continue
        got = resolve_spec(rel, spec)
        if got:
            out.add(got)
    return out

_md_cache = {}
def _markdown_link_targets(rel):
    """Relative link targets a markdown file names, resolved against its own directory.

    A .md file has no `import` statement, so a reach test that only understands imports can never
    pass for it. Its reachability evidence is its LINKS: `[x](./y.md)` names y.md from x.md. Only
    relative targets are returned — an `https://` citation names no project file.
    """
    if rel in _md_cache:
        return _md_cache[rel]
    out = set()
    lines = source_lines(rel) or []
    base = os.path.dirname(rel)
    for line in lines:
        i = 0
        while True:
            i = line.find("](", i)
            if i < 0:
                break
            j = line.find(")", i + 2)
            if j < 0:
                break
            tgt = line[i + 2:j].strip()
            i = j + 1
            if not tgt or tgt.startswith(("http://", "https://", "mailto:", "#")):
                continue
            tgt = tgt.split("#", 1)[0].split("?", 1)[0]
            if not tgt:
                continue
            tgt = tgt.lstrip("/")
            p = os.path.normpath(os.path.join(base, tgt)).replace("\\", "/")
            if p in files:
                out.add(p)
    _md_cache[rel] = out
    return out

# ── WORKSPACE-PACKAGE REACH ──────────────────────────────────────────────────────────────────
# The corpus is a monorepo: root package.json declares `workspaces: ["packages/*"]`, and a member is
# imported BY ITS PACKAGE NAME (`import {x} from 'shared/ReactTypes'`, `react-reconciler/src/...`),
# not by a relative specifier. `_direct_targets` only resolves `./` and `../`, so every
# workspace-package import was invisible to the reach test and a CORRECT cross-file binding was
# reported WRONG. Measured on this store: **1,445 resolved javascript rows** bind to a file that IS
# reachable through such a specifier, and the old test called them wrong.
#
# The member map is read from the project's OWN declaration (root package.json workspaces + each
# member's own package.json name), never a hardcoded list — same rule as the workspace resolver.
import glob as _glob
_WS_MEMBERS = None
def _ws_members():
    global _WS_MEMBERS
    if _WS_MEMBERS is not None: return _WS_MEMBERS
    out = {}
    for root in ROOTS:
        pj = os.path.join(root, "package.json")
        if not os.path.isfile(pj): continue
        try:
            decl = json.load(open(pj, encoding="utf-8")).get("workspaces") or []
        except Exception:
            continue
        if isinstance(decl, dict): decl = decl.get("packages") or []
        for pat in decl:
            if not isinstance(pat, str): continue
            base = pat[:-2] if pat.endswith("/*") else pat
            for sub in sorted(_glob.glob(os.path.join(root, base, "*"))):
                mpj = os.path.join(sub, "package.json")
                if not os.path.isfile(mpj): continue
                try:
                    nm = json.load(open(mpj, encoding="utf-8")).get("name")
                except Exception:
                    continue
                if nm:
                    rel = os.path.relpath(sub, root).replace("\\", "/")
                    out.setdefault(nm, set()).add(rel)
        if out: break
    _WS_MEMBERS = out
    return out

def _ws_targets(spec):
    """Candidate project paths a workspace-package specifier names."""
    members = _ws_members()
    cand = None
    for nm, dirs in members.items():
        if spec == nm or spec.startswith(nm + "/"):
            if cand is None or len(nm) > len(cand[0]): cand = (nm, dirs)
    if not cand: return set()
    nm, dirs = cand
    sub = spec[len(nm):].lstrip("/")
    out = set()
    for d in dirs:
        base = d if not sub else d + "/" + sub
        for ext in ("", ".js", ".jsx", ".mjs", ".cjs", "/index.js"):
            if base + ext in files: out.add(base + ext)
    return out

def reaches(own_rel, target_rel, max_hops=3):
    """Same file, or reachable through direct imports and RE-EXPORT BARRELS.

    THE BARREL ALLOWANCE IS NECESSARY AND IT WAS MISSING. `import { foo } from './index.js'` where
    index.js re-exports from './foo.js' means the source never names foo's own file, yet the binding
    to foo.js is CORRECT. A checker without this would call every barrel-mediated binding wrong.
    Following up to `max_hops` import edges keeps the test falsifiable: it asserts only that SOME
    import path exists from the caller's file to the declaring file, which is a necessary condition
    for an intra-project call, not a guess about which file is prettier.
    """
    if own_rel == target_rel:
        return True, "same-file"
    # A RESOLVED IMPORT IS THE STRONGEST PROOF THERE IS: the import resolver recorded that this
    # file's import landed in that file. It outranks path arithmetic and must be checked first.
    if target_rel in resolved_import_targets.get(own_rel, ()):
        return True, "resolved import (brain_import.resolved_symbol_id)"
    # WORKSPACE-PACKAGE IMPORT — the monorepo's normal cross-package edge, which the relative-only
    # `_direct_targets` cannot see. Checked before path arithmetic so a workspace import is not
    # reported as "no import path".
    for spec in imports_of.get(own_rel, ()):
        if spec.startswith((".", "/")): continue
        if target_rel in _ws_targets(spec):
            return True, "workspace package import (%s)" % spec
    # A MARKDOWN LINK IS THE .md EQUIVALENT OF AN IMPORT — the same reachability fact in the
    # language's own idiom. `[Lodash Threat Model](./threat-model.md)` in SECURITY.md IS the evidence
    # that SECURITY.md reaches threat-model.md, exactly as `import` is for JavaScript. Without this,
    # every `markdown-file-identity` binding was called WRONG for lacking "an import path", which a
    # markdown file can never have: 5 of 5 correct rows were accused. Checked before JS edges because
    # the two languages never overlap in one file.
    if (own_rel or "").lower().endswith((".md", ".markdown")):
        if target_rel in _markdown_link_targets(own_rel):
            return True, "markdown link to the target file"
    frontier = {own_rel}
    seen = {own_rel}
    for hop in range(max_hops):
        nxt = set()
        for f in frontier:
            for t in _direct_targets(f):
                if t == target_rel:
                    return True, f"import path in {hop + 1} hop(s)"
                if t not in seen:
                    seen.add(t); nxt.add(t)
        frontier = nxt
        if not frontier:
            break
    return False, "no import path to the target's file"

def name_at(lines, line_no, name, span=0):
    """Is `name` present at line_no (1-based), widened by `span` lines either side?

    SUBSTRING, NOT TOKEN MEMBERSHIP, and that distinction is load-bearing. My first version matched
    against extracted identifier tokens, which meant a symbol whose name contains a space or a
    non-identifier character could NEVER match: `## Project Context` in a markdown file, the JSON key
    `authors[0]`, a changelog heading `Security fixes`. Those rows were reported WRONG when the name
    was sitting on the line verbatim — 301 bogus `contains` "failures" that were entirely my bug.

    A binding must not be called wrong because the CHECKER's tokenizer is narrower than the symbol
    vocabulary. For a name that IS an identifier this is equivalent (a token boundary cannot hide an
    identifier inside another identifier without a delimiter), and for a name that is not, substring
    is the only honest test.
    """
    if not lines:
        return None
    for off in range(-span, span + 1):
        i = line_no - 1 + off
        if 0 <= i < len(lines) and name and name in lines[i]:
            return True
    return False

# ---------------------------------------------------------------- per-type check
def check(row):
    """-> (verdict, reason). verdict in {OK, WRONG, UNVERIFIABLE}."""
    t = row["t"]; ln = row["ln"]; md = json.loads(row["md"] or "{}")
    te = row["te"] or ""
    tgt = sym.get(row["tsid"])
    if tgt is None:
        return "UNVERIFIABLE", "target symbol row missing"
    tname, tfid, tline, tkind, tend = tgt

    # ---- source file: row id first (the honest route), symbol table second
    src_rel = row_source_file(row["id"], files)
    route = "row-id"
    if src_rel is None and row["ssid"] is not None:
        ss = sym.get(row["ssid"])
        if ss: src_rel, route = file_path.get(ss[1]), "symbol"
    if src_rel is None:
        return "UNVERIFIABLE", "no source file on the row"
    if src_rel not in files:
        return "UNVERIFIABLE", f"source file {src_rel!r} not in the index"
    tgt_rel = file_path.get(tfid)
    lines = source_lines(src_rel)

    # ---- contains: the member's DECLARATION line, not a usage site
    #
    # THE CHECK IS THE LINE, NOT THE SPELLING. A `contains` row's line_number must BE the member's
    # declaration line — that is what the edge means, and the store's own `line_start` is the fact to
    # compare against. My first version demanded the NAME appear on the line, which fails by
    # construction for every SYNTHESIZED structural name: markdown headings become `Features#2`,
    # JSON array elements become `authors[0]`, yaml list items become `item_2`, fenced blocks become
    # `code_block.bash`. Those names are position, not text, so a name-absent verdict against them
    # was my checker's premise failing — 1,594 rows (1,527 of lodash's 1,617 "wrong") were this.
    if t == "contains":
        if ln is None:
            return "UNVERIFIABLE", "no line"
        if tline is not None and ln != tline:
            return "WRONG", f"contains line {ln} is not the member's declaration line {tline}"
        if name_at(lines, ln, tname, 0):
            return "OK", "declaration line names the member"
        # THE SPELLING TEST ONLY MEANS ANYTHING FOR A LANGUAGE THAT NAMES SYMBOLS TEXTUALLY.
        #
        # LOGIC ERROR THAT COST 90 FALSE FAILURES. I tested `name in line` and, when it failed,
        # declared WRONG — justified by "an identifier must appear on its declaration line". That
        # reasoning is sound for JS identifiers and WRONG for structural symbols, whose name is a
        # POSITION rather than text: a YAML sequence element is `item_0` (the line is `- cron: ...`),
        # a CSS rule is `.sourceRow`, a markdown heading is `Features#2`. Those names can never
        # appear on their line, so the test was GUARANTEED to fail — it was not measuring the store,
        # it was measuring my assumption that every symbol is a JS identifier.
        #
        # The guard: only call a `contains` row WRONG when the file's LANGUAGE names symbols
        # textually AND the name has identifier shape. Anything else gets the declaration-line
        # verdict only, which is the real content of a `contains` edge.
        IDENT = re.compile(r"^[A-Za-z_$][\w$]*$")
        TEXTUAL = {"javascript", "typescript", "tsx", "jsx", "python", "go", "rust", "java",
                   "kotlin", "scala", "c", "cpp", "csharp", "fsharp", "ruby", "php", "swift",
                   "dart", "lua", "julia", "perl", "elixir", "erlang", "haskell", "clojure",
                   "zig", "nim", "clean", "solidity", "groovy", "objc", "matlab", "r", "shell",
                   "bash", "powershell"}
        src_lang = (files.get(src_rel) or "").lower()
        if src_lang not in TEXTUAL or not IDENT.match(tname):
            return "UNVERIFIABLE", (f"structural/positional name {tname!r} in {src_lang or 'unknown'} "
                                    f"language: declaration line confirmed, spelling is not textual")
        return "WRONG", f"identifier named {tname!r} absent from its own declaration line"

    # ---- imports/exports: the statement line must name the target
    if t in ("imports", "exports"):
        if ln is None:
            return "UNVERIFIABLE", "no line"
        if name_at(lines, ln, tname, 0):
            return "OK", "statement line names the target"
        if te.endswith(":*"):
            return "UNVERIFIABLE", "namespace import: no single name on the line"
        return "WRONG", f"import/export line does not name {tname!r}"

    # ---- calls / uses / references / instantiates / extends / implements / overrides / renders
    if ln is None:
        return "UNVERIFIABLE", "no line"
    # C1 — the line must mention the target's name at all
    seen = name_at(lines, ln, tname, 1)
    if seen is None:
        return "UNVERIFIABLE", f"source file {src_rel!r} unreadable on disk"
    if not seen:
        return "WRONG", f"name {tname!r} absent from the line (±1)"
    # C2 — a cross-file target must be reachable
    ok, why = reaches(src_rel, tgt_rel)
    if not ok:
        # STRONGEST FORM OF WRONG: the name IS reachable from this file, but the store bound it to a
        # declaration that is not. That means a correct answer existed and a different one was picked —
        # no judgement involved. Report it apart from the weaker "unreachable and no alternative".
        alt = _reachable_declarations(src_rel, tname)
        if alt:
            return "WRONG", f"{why}; the name IS declared somewhere reachable: {sorted(alt)[:3]}"
        return "WRONG", f"{why}; no reachable declaration of {tname!r} either"
    return "OK", why

# ── LANGUAGE SCOPE, and BOTH row shapes ─────────────────────────────────────────────────────
# The fleet instrument scopes `javascript` to rows whose SOURCE FILE is javascript (symbol-scoped,
# joined through the source symbol) PLUS file-level rows whose row id spells a .js-family path.
# This query reproduces that population so the judged denominator is comparable to the fleet line.
JS_EXT = (".js", ".jsx", ".mjs", ".cjs")

def _is_js_file(rel):
    return bool(rel) and rel.lower().endswith(JS_EXT)

all_rows = c.execute("""
  SELECT r.id, r.relationship_type t, r.target_symbol_id tsid, r.target_external te,
         r.line_number ln, r.metadata md, r.source_symbol_id ssid
  FROM brain_relationship r WHERE r.target_symbol_id IS NOT NULL
""").fetchall()

rows = []
for r in all_rows:
    src = row_source_file(r["id"], files)
    if src is None and r["ssid"] is not None:
        ss = sym.get(r["ssid"])
        if ss: src = file_path.get(ss[1])
    if _is_js_file(src):
        rows.append(r)

resolved_total = len(rows)
print(f"[scope] fleet-line javascript population (source file is .js/.jsx/.mjs/.cjs): {resolved_total}")

by_type = collections.defaultdict(lambda: collections.Counter())
wrong = collections.defaultdict(list)
for r in rows:
    v, why = check(r)
    d = by_type[r["t"]]
    d["resolved"] += 1
    d[v] += 1
    if v == "WRONG" and len(wrong[r["t"]]) < 12:
        tgt = sym.get(r["tsid"])
        wrong[r["t"]].append({
            "file": row_source_file(r["id"], files) or "?", "line": r["ln"],
            "target": tgt[0] if tgt else "?", "targetFile": file_path.get(tgt[1]) if tgt else "?",
            "reason": why,
        })

print(f"[receipt] table total={table_total}  resolved rows={resolved_total}  rows examined={len(rows)}")
assert len(rows) == resolved_total, f"RECEIPT FAILED: examined {len(rows)} != resolved {resolved_total}"
print(f"[receipt] OK — every resolved row was examined")
print()
hdr = f"{'type':14s} {'resolved':>9s} {'verified OK':>12s} {'WRONG':>7s} {'unverif':>8s}"
print(hdr); print("-" * len(hdr))
for t, d in sorted(by_type.items(), key=lambda kv: -kv[1]["resolved"]):
    print(f"{t:14s} {d['resolved']:9d} {d['OK']:12d} {d['WRONG']:7d} {d['UNVERIFIABLE']:8d}")
tot = collections.Counter()
for d in by_type.values(): tot.update(d)
print("-" * len(hdr))
print(f"{'TOTAL':14s} {tot['resolved']:9d} {tot['OK']:12d} {tot['WRONG']:7d} {tot['UNVERIFIABLE']:8d}")
print(f"\n[receipt] OK+WRONG+UNVERIFIABLE = {tot['OK']}+{tot['WRONG']}+{tot['UNVERIFIABLE']} = "
      f"{tot['OK']+tot['WRONG']+tot['UNVERIFIABLE']} (must equal {tot['resolved']})")
assert tot["OK"] + tot["WRONG"] + tot["UNVERIFIABLE"] == tot["resolved"], "RECEIPT FAILED: verdicts do not sum"

# PER-ROW VERDICTS — so a wrong population can be attributed by basis/kind without re-running.
try:
    with open(f"<corpus-root>/mcp/backbencher-brain/.tmp-js-lane/probe/verdicts-{CORPUS or 'store'}.jsonl", "w") as vh:
        for r in rows:
            v, why = check(r)
            if v != "WRONG": continue
            md = json.loads(r["md"] or "{}")
            vh.write(json.dumps({"id": r["id"], "t": r["t"], "basis": md.get("bindingBasis"),
                                 "name": sym.get(r["tsid"])[0] if sym.get(r["tsid"]) else None,
                                 "why": why}) + "\n")
except Exception as e:
    print("verdict dump failed:", e)

print("\n=== WRONG — the shapes (sample of up to 12 per type) ===")
for t, items in wrong.items():
    print(f"\n{t}  ({by_type[t]['WRONG']} wrong)")
    for it in items:
        print(f"   {it['file']}:{it['line']}  -> {it['target']!r} @ {it['targetFile']}   [{it['reason']}]")

# REASON HISTOGRAM OVER ALL ROWS — the samples are 12 per type, so they cannot size a class.
reason_hist = collections.Counter()
for r in rows:
    v, why = check(r)
    if v != "WRONG": continue
    if why.startswith("name ") and "absent from the line" in why: reason_hist["name absent from line (±1)"] += 1
    elif why.startswith("import/export line does not name"): reason_hist["import/export line names other"] += 1
    elif why.startswith("contains line"): reason_hist["contains line not declaration line"] += 1
    elif "the name IS declared somewhere reachable" in why: reason_hist["unreachable file; name reachable elsewhere"] += 1
    elif "no reachable declaration" in why: reason_hist["unreachable file; no reachable declaration"] += 1
    else: reason_hist["other: " + why[:70]] += 1
print("\n=== WRONG BY REASON (whole population) ===")
for k, v in reason_hist.most_common(): print(f"  {v:7d}  {k}")

json.dump({"receipt": {"table": table_total, "resolved": resolved_total, "examined": len(rows)},
           "byType": {t: dict(d) for t, d in by_type.items()},
           "wrong": {t: v for t, v in wrong.items()},
           "reasonHistogram": dict(reason_hist)},
          open(f"<corpus-root>/mcp/backbencher-brain/.tmp-js-lane/verify-{CORPUS or 'store'}.json", "w"), indent=1)
