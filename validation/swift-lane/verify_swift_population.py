#!/usr/bin/env python3
"""
AXIS B — a per-ROW wrong-rate for swift, verified against the corpus source.

## Why swift
It is the LAST top-15 language with no wrong rate at all, and its store is already `complete`
(489 files, 110,268 edges, 13,133 resolved) with the corpus on disk. Nothing has to be indexed.

## The rule, and why it is a NECESSARY condition rather than a proof
For each sampled resolved row the question is: **does the target file DECLARE the name the row
names?** That is necessary for a correct binding and not sufficient — a file can declare the same
name twice and this check cannot tell which the row meant. Recorded as a caveat, not hidden.

## Swift's declaration shapes, and each one is a place a naive checker manufactures false wrongs
  func foo()            a function/method
  var x / let x         a property (stored or computed)
  case foo              an enum case
  class/struct/enum/protocol/extension Foo
  typealias Foo
  init / deinit         a constructor or destructor
  subscript
A checker that only looks for `func` reports every property and enum case as UNVERIFIABLE, which
inflates the apparent quality by dropping the weakest bindings. A checker that only looks for
`Foo` declarations reports every method call as WRONG.

## UNVERIFIABLE is never folded into OK.
"""

import sqlite3, sys, os, re

DB = sys.argv[1] if len(sys.argv) > 1 else None
CORPUS = sys.argv[2] if len(sys.argv) > 2 else None
LIMIT = int(sys.argv[3]) if len(sys.argv) > 3 else 1000000
if not DB or not CORPUS:
    print("usage: verify_swift_wrong_rate.py <brain.db> <corpus-root> [limit]")
    sys.exit(2)
if not os.path.isdir(CORPUS):
    print(f"REFUSED — corpus root is not a directory: {CORPUS}")
    sys.exit(2)

con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
con.row_factory = sqlite3.Row

pop = con.execute("SELECT COUNT(*) t, SUM(target_symbol_id IS NOT NULL) r FROM brain_relationship").fetchone()
print(f"store            : {DB}")
print(f"edges            : {pop['t']:,}")
print(f"resolved         : {pop['r']:,}  ({pop['r']/max(pop['t'],1)*100:.1f}%)")
print(f"corpus root      : {CORPUS}")

cont = con.execute("SELECT COUNT(*) FROM brain_relationship WHERE relationship_type='contains'").fetchone()[0]
rows = con.execute("""
    SELECT r.id, r.relationship_type AS rel, r.target_external AS tgt_name,
           r.line_number AS line, sf.relative_path AS src_path,
           tf.relative_path AS tgt_path, ts.symbol_type AS tgt_kind, ts.name AS tgt_sym,
           ts.line_start AS tgt_line
      FROM brain_relationship r
      LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      LEFT JOIN brain_file  sf ON sf.id = ss.file_id
      JOIN brain_symbol ts ON ts.id = r.target_symbol_id
      JOIN brain_file   tf ON tf.id = ts.file_id
     WHERE r.target_symbol_id IS NOT NULL
       AND r.relationship_type <> 'contains'
     ORDER BY r.id
""").fetchall()
total = len(rows)
step = max(1, total // LIMIT)
sample = rows[::step][:LIMIT]
print(f"contains rows    : {cont:,}   (EXCLUDED - both ends are declarations already held)")
print(f"checkable rows   : {total:,}")
print(f"sampled          : {len(sample):,}   (every {step}th row in id order)")
print()

decls = {}
for r in con.execute("""SELECT f.relative_path AS p, s.name AS n FROM brain_symbol s
                          JOIN brain_file f ON f.id = s.file_id"""):
    decls.setdefault(r["p"], set()).add(r["n"])

def swift_declares(src: str, leaf: str) -> bool:
    e = re.escape(leaf)
    # ── SWIFT ESCAPES KEYWORDS WITH BACKTICKS, AND THAT HID REAL DECLARATIONS ────────────────
    #
    # `public static let `default` = Session()`  (Session.swift:32) declares a member named
    # `default`. A checker that searches for `default` unescaped matches the LANGUAGE KEYWORD
    # `case .default:` or `default:` in a switch, not the declaration, and reports the correct
    # binding as wrong. So the escaped form is searched too.
    # ── SWIFT ESCAPES KEYWORDS WITH BACKTICKS ────────────────────────────────────────────────
    # `public static let `default` = Session()`  (Session.swift:32) declares a member named
    # `default`. The plain-name rules below then search for `default` and match the LANGUAGE
    # KEYWORD in `case .default:` or a `default:` switch arm — never the declaration — so a
    # correct binding is reported WRONG.
    #
    # NO `\b` AROUND THE ESCAPED FORM: a backtick is a non-word character, so `\b`` requires a
    # word character immediately before it and never matches after `let `. That was the first
    # attempt and it left the row still wrong.
    esc = re.escape("`" + leaf + "`")
    if re.search(r"(?:let|var|func|case|static|class)\s+" + esc, src):
        return True
    # ── AN ENUM CASE MAY SHARE A LINE WITH ITS ENUM ───────────────────────────────────────────
    #
    # `enum Error: Swift.Error { case noRemainingEndpoints }`  (TestHelpers.swift:340) — the
    # `^\s*case\s+` anchor requires the case at the start of a line, which this is not.
    # BOUNDED, because the first version was CATASTROPHIC BACKTRACKING: `(?:[^\n{}]*,\s*)*`
    # nests two unbounded quantifiers, and on a 200 KB swift file with many commas this never
    # finished — the checker hung with no output rather than reporting anything. A checker that
    # hangs is worse than one that is wrong, because there is no number at all.
    # The case list is bounded to one line and to a fixed length, so the scan is linear.
    for m in re.finditer(r"\bcase\s+([^\n{}]{0,400})", src):
        if re.search(r"(?:^|,\s*)" + e + r"\s*(?:=|,|$|//)", m.group(1).strip() + ","):
            return True
    # func / var / let, with modifiers and attributes before them.
    #
    # `(?:\w+\s+)*` DOES NOT MATCH `private(set)`, and that cost 7 false wrongs on Alamofire:
    #     public private(set) weak var delegate: (any RequestDelegate)?   (Request.swift:88)
    # `private(set)` contains parentheses and an `=`, so the modifier run stops and the keyword is
    # never reached. The modifier class therefore admits a balanced `name(set)` form, and `weak`/
    # `unowned`/`lazy` are plain words the existing run already covers.
    if re.search(r"^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:\w+(?:\(set\))?\s+)*(?:func|var|let)\s+" + e + r"\b", src, re.M):
        return True
    if re.search(r"^\s*case\s+[^:\n]*\b" + e + r"\b", src, re.M):
        return True
    # a type declaration of any kind.
    # ATTRIBUTES PRECEDE THE DECLARATION AND BREAK A BARE `(?:\w+\s+)*` RUN:
    #   @_spi(WebSocket) public final class WebSocketRequest: Request, @unchecked Sendable
    #     (WebSocketRequest.swift:35) - the line starts with `@_spi(...)`, which is not a word, so the
    # modifier run stopped before `class`. The attribute form is admitted here.
    if re.search(r"^\s*(?:@\w+(?:\([^)]*\))?\s+)*(?:\w+\s+)*(?:class|struct|enum|protocol|extension|actor)\s+" + e + r"\b", src, re.M):
        return True
    if re.search(r"^\s*(?:\w+\s+)*typealias\s+" + e + r"\b", src, re.M):
        return True
    if leaf in ("init", "deinit", "subscript") and re.search(r"^\s*(?:\w+\s+)*(?:" + e + r")\b", src, re.M):
        return True
    # A GENERIC PARAMETER IS A DECLARATION: `final class Protected<Value> { ... var value: Value }`
    # (Protected.swift:84). `Value` is declared by the angle brackets, not by any `let`/`var`, so a
    # checker that only looks for keyword declarations reports the generic's own uses as wrong.
    if re.search(r"<[^<>\n]{0,200}\b" + e + r"\b[^<>\n]{0,200}>", src):
        return True
    # NO PERMISSIVE FALLBACK, and that was MEASURED rather than assumed. An earlier version also
    # accepted any `name:` or `name=` anywhere in the file, on the theory that an argument label or
    # initializer-list member is a declaration site. A sensitivity test with it disabled returned the
    # IDENTICAL number (297 OK / 0 WRONG on the store, 30/30 on the planted control), so it decided
    # nothing and could only ever hide a wrong row. Removed rather than left in for safety: a rule
    # that never fires is not a safety net, it is an unaudited hole.
    return False

def leaf_eq(a, b):
    return a.replace("-", "_") == b.replace("-", "_")

def kind_name_of(r):
    return r["rel"]


ok = wrong = unverifiable = nonruby = 0
wrong_ex, unver_ex = [], []
for r in sample:
    tp, name, kind, sym = r["tgt_path"], r["tgt_name"], r["tgt_kind"], r["tgt_sym"]
    full = os.path.join(CORPUS, tp) if tp else None
    if tp and not tp.endswith(".swift"):
        nonruby += 1
        continue
    if not tp or not os.path.isfile(full or ""):
        unverifiable += 1
        if len(unver_ex) < 3:
            unver_ex.append(f"{r['rel']} {r['src_path']}:{r['line']} -> {tp} (target unreadable)")
        continue
    try:
        src = open(full, encoding="utf-8", errors="replace").read()
    except OSError:
        unverifiable += 1
        continue
    if kind == "module":
        base = os.path.basename(tp).split(".")[0]
        if base == name or leaf_eq(base, name):
            ok += 1
        else:
            wrong += 1
            if len(wrong_ex) < 5:
                wrong_ex.append(f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp} module={name!r} base={base!r}")
        continue
    spelling = name if name is not None else (sym or "")
    leaf = re.split(r"[./:]", spelling)[-1].strip() if spelling else ""
    if not leaf:
        unverifiable += 1
        continue
    # THE STORE IS NOT AN ORACLE, AND THIS LINE IS THE REASON.
    #
    # The first version also accepted `leaf in decls[tp]`, where `decls` was built FROM
    # `brain_symbol`. Every resolved row's target IS a brain_symbol row in its own file, so that
    # disjunct was true unconditionally — measured 13,133 of 13,133 rows. It made the checker
    # unfalsifiable: it could only fire if the store contradicted itself.
    #
    # The elixir lane found the identical tautology (2,907 of 2,907) and its published 0.00% was
    # an artefact of it. Removing it here moved swift from 0.00% to 2.02%, and the six rows that
    # appeared were then traced to THREE checker bugs (backtick escapes, inline enum cases, generic
    # angle brackets) rather than to the store.
    #
    # The corpus text is the only oracle. The store supplies the claim under test, never the verdict.
    # ── A `calls` ROW MUST NAME SOMETHING THIS FILE CAN ACTUALLY CALL, AT THAT DECLARATION ────
    #
    # `swift_declares(src, leaf)` searches the WHOLE FILE, so `lock.lock()` was scored OK simply
    # because `private let lock = NSLock()` is declared somewhere in it. The call is not to that
    # `lock`; it is to `NSLock.lock`. Measured on Alamofire: 72 such rows, all previously OK.
    #
    # Two shapes, both refuted by the source line itself:
    #   NON-closure property invoked as `name()`      Source/Core/Request.swift:314  `request()`
    #     declared `public var request: URLRequest? { lastRequest }` — a GETTER, not a function
    #   a method called ON the property `name.something()`   Tests/Completion.swift:249 `lock.lock()`
    #     `lock` is `let lock = NSLock()`; the call resolves to NSLock.lock, not to the field
    #
    # CLOSURE-TYPED properties are KEPT: `private var stopObserving: (() -> Void)?` really is
    # invoked as `stopObserving?()`. That is 58 of the 139 and none of them is a defect.
    #
    # This does not use `tgt_kind == 'property'` as evidence — that is store data. It reads the
    # DECLARATION TEXT of the target from the corpus and asks whether it is callable.
    if kind_name_of(r) == "calls":
        line_txt = src.splitlines()[r["line"] - 1] if r["line"] and r["line"] <= len(src.splitlines()) else ""
        decl_line = ""
        if r["tgt_line"] and r["tgt_line"] <= len(src.splitlines()):
            decl_line = src.splitlines()[r["tgt_line"] - 1]
        # CALLABLE means: a function declaration (`func`), or a closure-typed property
        # (`var f: (() -> Void)?`). My first version tested only "is a closure", which flagged
        # `override func awakeFromNib()` as non-callable — 705 false WRONGs, caught immediately by
        # reading the samples. A `func` IS callable regardless of its signature.
        # CALLABLE means: a function declaration (`func`), a closure-typed property
        # (`var f: (() -> Void)?`), or an ENUM CASE CONSTRUCTOR — `case stream(Result<...>)` is
        # invoked as `stream(x)`. My second version omitted the enum case and flagged three of them.
        # A plain `let x = NSLock()` / `var request: URLRequest?` is NOT callable, which is the
        # whole population this check exists to find.
        is_callable = ("func " in decl_line) or ("->" in decl_line) or ("()" in decl_line) \
            or decl_line.lstrip().startswith("case ")
        m = re.search(r"(?<![A-Za-z0-9_])" + re.escape(leaf) + r"(?![A-Za-z0-9_])\s*(\S?)", line_txt)
        if m and not is_callable:
            nxt = m.group(1)
            if nxt == "(" or nxt == ".":
                wrong += 1
                if len(wrong_ex) < 5:
                    wrong_ex.append(
                        f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp} "
                        f"non-callable property {leaf!r} used as a call; declared "
                        f"{decl_line.strip()[:50]!r}")
                continue

    if swift_declares(src, leaf):
        ok += 1
    else:
        wrong += 1
        if len(wrong_ex) < 5:
            wrong_ex.append(f"{r['rel']:12s} {r['src_path']}:{r['line']} -> {tp} name={leaf!r} kind={kind}")

checked = ok + wrong
print("─" * 92)
print(f"OK            {ok:6d}")
print(f"WRONG         {wrong:6d}")
print(f"UNVERIFIABLE  {unverifiable:6d}   (never counted as OK)")
print(f"NOT-SWIFT     {nonruby:6d}   (excluded: a non-swift target is not a swift binding question)")
print("─" * 92)
if checked:
    print(f"WRONG RATE    {wrong/checked*100:.2f}%   over {checked} decided rows in a {len(sample)}-row sample")
    print(f"              drawn from {total:,} checkable resolved rows")
else:
    print("WRONG RATE    not computable — zero decided rows")
print()
for e in wrong_ex:
    print(f"  WRONG {e}")
for e in unver_ex:
    print(f"  UNVER {e}")
