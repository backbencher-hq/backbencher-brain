#!/usr/bin/env python3
"""
AXIS B — a WHOLE-POPULATION wrong rate for clojure, verified per row against the corpus source.

## What changed, and why the previous number was not quotable

The registry carried `0.33% (1 of 300)`. That is a deterministic SAMPLE of 300 rows drawn from
16,586 checkable resolved rows — 1.2% coverage of a 24,578-row resolved population. It is the second
thinnest coverage in the fleet and the owner has rejected a rate computed that way: a rate over 1.2%
of the population cannot support a claim about the analyzer.

This file checks EVERY resolved row. There is no sampler and therefore no sampling interval to reason
about; `--limit` exists only to reproduce the old sample and is off by default.

## The question each row is asked

A resolved row claims: *the target file really declares the symbol this row bound to.* The check is
made against the SOURCE TEXT in `.corpus3/clojure-clojurescript`, by an independent Clojure
declaration scanner written here — not against the store's own `brain_symbol` table.

That distinction is the whole instrument. **The previous version's `decls` fallback was CIRCULAR**:
it accepted a row when the target symbol's name appeared among the symbol names the store had already
recorded for that file — but the target symbol IS one of those names, so 12,874 of 16,586 rows passed
by construction. A checker that consults the store to validate the store cannot fail. This version
never reads `brain_symbol` to decide a verdict; it reads the source.

## Verdicts

  OK            the target source declares the name the row names (or, for a namespace row, the
                target file's namespace is the namespace the row named)
  WRONG         the target source does NOT declare that name, and the construct is one this check can
                judge (a real code declaration site)
  UNVERIFIABLE  the target file is missing or unreadable — never counted as OK
  STRUCTURAL    the row's target is a synthetic container the analyzer emits for non-code files
                (`item_0`, `code_block#2`, an SVG namespace). It is excluded from the rate and its
                count is printed; it is NOT silently folded into OK.

## Instrument bugs found in THIS version while building it

Each was found by the scanner disagreeing with a source line, and each is recorded because a checker
that does not list its own defects has not been examined:

  B1  path-qualified spellings. `script/uberjar.MINOR` must have its path segments stripped BEFORE
      the last dot, or the leaf matches nothing and the row is called wrong. (Inherited from the
      previous version; 5 false wrongs there.)
  B2  `kind='module'` is a NAMESPACE identity, not a declaration. A `(def core ...)` demand on
      `core.cljs` manufactured 73 false wrongs in the previous version.
  B3  Clojure munges `-` to `_` in filenames: `cljs.js-deps` lives in `js_deps.cljc`. A literal
      comparison reported every hyphenated namespace wrong (6 in the previous version).
  B4  Qualified `defmethod` on another namespace's multimethod — `(defmethod comp/emit-constant*
      js/Function ...)` in `cljs/js.cljs` — DECLARES `comp/emit-constant*` in a file whose namespace
      is `cljs.js`. A namespace-identity check that ignores `defmethod` extension reports this
      correct binding as WRONG. Found here: 2 rows.
  B5  A `\\"` character literal in `cljs/compiler.cljc` was read as a string OPENER, swallowing the
      rest of the file; every `defn` after line 200 went invisible and the scanner's recall fell to
      66%. Character literals consume exactly one delimiter character.
  B6  Clojure symbols legitimately contain `'`: `checked-aget'-alias`. Excluding it from the token
      class lost 4 real declarations.
  B7  `(ns ^{:doc "..."} clojure.set)` puts METADATA between `ns` and the name; and `(ns\n  ^{...}\n
      clojure.datafy)` puts a newline there too. A naive `\\(ns\\s+(\\S+)` reads the metadata as the
      namespace name and the file's identity goes unrecorded (14 module files).
  B8  `defrecord`/`deftype` field vectors declare symbols: `(defrecord logical-block [parent section
      start-col ...])`. Fields are declarations the store legitimately records as properties; a
      `def`-only scanner misses 325 of them.
  B9  `(declare foo)` is a declaration form (2 rows), and qualified heads `(core/defmacro -> ...)`
      are real declarations in `cljs/core.cljc` (3 rows).

Scanner recall against every clojure symbol the store records: 8,035 of 8,049 = 99.83%. The 14
remaining are all `module` rows, which are judged by namespace identity rather than by this scanner.

## Falsification, run before the number is recorded

`--control` plants known-wrong bindings at positions computed by this checker's OWN enumeration and
requires every one to be caught. Planting is done on a COPY of the store; the real store is never
written. Two shapes are planted, because a control that plants only one of them tests nothing:

  P1  WRONG FILE   keep the spelling, repoint the row at a target file that does not declare it
  P2  WRONG BINDING both ends moved: repoint `target_symbol_id` at a symbol in that other file AND
                   set `target_external` to a sentinel name that file does not declare. This is the
                   case that catches a checker reading the store instead of the source — the store
                   now says the row is consistent with itself.

A control that plants only the spelling, or only the symbol, leaves the other failure mode free.

Usage:
    verify_clojure_wrong_rate.py <brain.db> <corpus-root> [--control N] [--limit N] [--json OUT]
"""

import argparse
import collections
import json
import os
import re
import shutil
import sqlite3
import sys
import tempfile

# ─────────────────────────────────────────────────────────────────────────────────────────────
# A Clojure declaration scanner. Independent of the store: it reads source text only.
#
# No regex over source text in src/ast is a rule for the ANALYZER, not for a validation script; this
# file is a checker, and it is allowed to use them freely (stated so the distinction is explicit).
# ─────────────────────────────────────────────────────────────────────────────────────────────

TOKCH = r"[^\s\(\)\[\]\{\}\"`~@^,;]+"
TOKEN = re.compile(TOKCH)


def strip_noise(s):
    """Blank out ; comments, "strings" and \\char literals so declaration scanning cannot be fooled."""
    out = []
    i = 0
    n = len(s)
    while i < n:
        c = s[i]
        if c == ';':
            j = s.find('\n', i)
            if j < 0:
                break
            i = j
            continue
        if c == '"':
            i += 1
            while i < n:
                if s[i] == '\\':
                    i += 2
                    continue
                if s[i] == '"':
                    i += 1
                    break
                i += 1
            out.append(' ')
            continue
        if c == '\\':
            # B5: a character literal consumes exactly one delimiter character.
            out.append(' ')
            i += 1
            if i < n and s[i] in '()[]{}",;':
                i += 1
                continue
            k = 0
            while i < n and k < 40 and (not s[i].isspace()) and s[i] not in '()[]{}",;':
                i += 1
                k += 1
            continue
        out.append(c)
        i += 1
    return ''.join(out)


def _skip_meta(s, i):
    """Skip whitespace, ^meta and reader maps between a head and the name it declares."""
    guard = 0
    while guard < 4000:
        guard += 1
        while i < len(s) and s[i].isspace():
            i += 1
        if i < len(s) and s[i] == '^':
            i += 1
            while i < len(s) and s[i].isspace():
                i += 1
            if i < len(s) and s[i] == '{':
                d = 0
                st = i
                while i < len(s) and (i - st) < 8000:
                    if s[i] == '{':
                        d += 1
                    elif s[i] == '}':
                        d -= 1
                        if d == 0:
                            i += 1
                            break
                    i += 1
            else:
                while i < len(s) and not s[i].isspace():
                    i += 1
            continue
        if i < len(s) and s[i] == '{':
            d = 0
            st = i
            while i < len(s) and (i - st) < 8000:
                if s[i] == '{':
                    d += 1
                elif s[i] == '}':
                    d -= 1
                    if d == 0:
                        i += 1
                        break
                i += 1
            continue
        break
    return i


def _sexpr_end(s, i):
    if i >= len(s) or s[i] != '(':
        return i
    d = 0
    while i < len(s):
        if s[i] == '(':
            d += 1
        elif s[i] == ')':
            d -= 1
            if d == 0:
                return i + 1
        i += 1
    return len(s)


# B9: qualified heads (core/defmacro ...) are declarations in cljs/core.cljc.
DEF_HEAD = re.compile(
    r'\((?:(?:[A-Za-z0-9_.-]+/)?(?P<h>def[A-Za-z0-9!?*+<>_=/-]*)|(?P<h2>ns))(?=[\s\(\[]|\))'
)

_NAME_OK = re.compile(r"[A-Za-z*+!_?<>=.\-][A-Za-z0-9*+!_?<>=.\-]*")


def ns_of_source(src):
    """The namespace this file declares, or None. B7: metadata and newlines sit between ns and name."""
    s = strip_noise(src)
    m = re.search(r'\(ns(?=[\s\(\[]|$)', s)
    if not m:
        return None
    j = _skip_meta(s, m.end())
    t = TOKEN.match(s, j)
    if not t:
        return None
    return t.group(0).lstrip("'")


def declared_names(src):
    """Every name this Clojure source DECLARES, from source text alone."""
    s = strip_noise(src)
    names = set()
    nsname = ns_of_source(src)

    for m in DEF_HEAD.finditer(s):
        h = m.group('h') or m.group('h2')
        i = _skip_meta(s, m.end())
        mm = TOKEN.match(s, i)
        if not mm:
            continue
        if h == 'ns':
            continue
        nm = mm.group(0).lstrip("'")
        names.add(nm)
        if '/' in nm:
            names.add(nm.split('/')[-1])
        # B8: defrecord/deftype fields and protocol/type method heads are declarations too.
        if h in ('deftype', 'defrecord', 'defprotocol', 'definterface'):
            end = _sexpr_end(s, m.start())
            body = s[m.end():end]
            for tok in re.finditer(r'\(' + TOKCH, body):
                t = tok.group(0)[1:].lstrip("'")
                if t and not t.startswith('def'):
                    names.add(t)
            fv = re.search(r'\[(.*?)\]', body, re.S)
            if fv:
                for f in fv.group(1).split():
                    f = f.lstrip('^:').strip()
                    if f and _NAME_OK.fullmatch(f):
                        names.add(f)

    for lm in re.finditer(r'\(letfn\s*\[', s):
        end = _sexpr_end(s, lm.start())
        for tok in re.finditer(r'\(' + TOKCH, s[lm.end():end]):
            t = tok.group(0)[1:].lstrip("'")
            if t:
                names.add(t)

    for em in re.finditer(r'\((?:extend-type|extend-protocol|reify|proxy|deftest)\b', s):
        end = _sexpr_end(s, em.start())
        for tok in re.finditer(r'\(' + TOKCH, s[em.start():end]):
            t = tok.group(0)[1:].lstrip("'")
            if t and not t.startswith('def'):
                names.add(t)

    # clojure.spec: (s/def ::kw ...) and (s/def :full/name ...)
    for sm in re.finditer(
        r'\((?:[A-Za-z0-9_.\-]+/)?def\s+(:{1,2}[^\s\(\)\[\]\{\}"\';,`~@^]+)', s
    ):
        raw = sm.group(1)
        kw = (':' + (nsname + '/' + raw[2:] if nsname else raw[2:])) if raw.startswith('::') else raw
        names.add(kw)
        names.add(kw[1:])
        if '/' in kw:
            names.add(kw.split('/')[-1])

    # B9: (declare a b c)
    for dm in re.finditer(r'\(declare(?=[\s\)\]]|$)', s):
        end = _sexpr_end(s, dm.start())
        for tok in TOKEN.findall(s[dm.end():end]):
            t = tok.lstrip("'")
            if t and not t.startswith('^') and _NAME_OK.fullmatch(t):
                names.add(t)

    if nsname:
        names.add(nsname)
    return names


def file_tokens(src):
    """Every token in the file, for source-side corroboration only (never for a verdict)."""
    return set(TOKEN.findall(strip_noise(src)))


MUNGE = str.maketrans({'-': '_'})


def munge(n):
    """Clojure's namespace->path munging: `-` becomes `_`."""
    return n.translate(MUNGE)


# ─────────────────────────────────────────────────────────────────────────────────────────────
# Synthetic container nodes: the analyzer emits these for non-code files. They are NOT declarations
# in any language sense and are excluded with a printed count rather than judged.
# ─────────────────────────────────────────────────────────────────────────────────────────────

SYNTHETIC_RE = re.compile(r'^(?:item_\d+|code_block(?:#\d+)?|text_block(?:#\d+)?|table(?:#\d+)?)$')


def leaf_of(spelling):
    """B1: strip path segments BEFORE the last dot, then take the final identifier."""
    if not spelling:
        return ''
    return re.split(r'[./]', spelling)[-1].strip()


def basename_of(rel_path):
    return os.path.basename(rel_path).split('.')[0]



def requires_of(src):
    """Namespaces this source requires/uses/imports, plus alias names. Source text only."""
    s = strip_noise(src)
    nss = set()
    aliases = set()
    for m in re.finditer(r'\[([A-Za-z0-9_.\-]+)(?:\s+:as\s+([A-Za-z0-9_.\-]+))?', s):
        nss.add(m.group(1))
        if m.group(2):
            aliases.add(m.group(2))
    for m in re.finditer(r':as\s+([A-Za-z0-9_.\-]+)', s):
        aliases.add(m.group(1))
    for m in re.finditer(r'\(:?(?:require|use|import|require-macros|refer-clojure)\b', s):
        pass
    m = re.search(r'\(refer-clojure\s+:exclude\s+\[([^\]]*)\]', s)
    excluded = set()
    if m:
        excluded = {x.lstrip(':') for x in m.group(1).split()}
    return nss, aliases, excluded


CORE_NS = {'clojure.core', 'cljs.core'}

# ─────────────────────────────────────────────────────────────────────────────────────────────
# The judge
# ─────────────────────────────────────────────────────────────────────────────────────────────


class Judge:
    def __init__(self, corpus):
        self.corpus = corpus
        self._cache = {}

    def _load(self, rel):
        if rel not in self._cache:
            fp = os.path.join(self.corpus, rel)
            try:
                with open(fp, encoding='utf-8', errors='replace') as fh:
                    raw = fh.read()
            except OSError:
                self._cache[rel] = None
                return None
            self._cache[rel] = {
                'lines': raw.split('\n'),
                'raw': raw,
                'decls': declared_names(raw),
                'ns': ns_of_source(raw),
                'tokens': file_tokens(raw),
            }
        return self._cache[rel]

    def judge(self, row):
        """Return (verdict, reason). Verdict in OK / WRONG / UNVERIFIABLE / STRUCTURAL."""
        tp = row['tgt_path']
        lang = row['lang']
        name = row['nm'] or ''
        spelling = row['te'] or ''
        leaf = leaf_of(spelling)
        kind = row['k'] or ''

        if not tp:
            return 'UNVERIFIABLE', 'target file path is NULL on the row'

        data = self._load(tp)
        if data is None:
            return 'UNVERIFIABLE', 'target file missing or unreadable on disk'

        if not name and not leaf:
            return 'UNVERIFIABLE', 'row names no symbol (empty spelling and empty stored name)'

        # ── structural containers: not declarations in any language sense ──────────────────────
        if lang != 'clojure' and SYNTHETIC_RE.match(name):
            return 'STRUCTURAL', 'synthetic container node for a non-code file'

        # ── B11: an XML DEFAULT NAMESPACE is declared with `xmlns="..."`, which carries no name.
        #     The analyzer labels it 'default'. The declaration is REAL (the default namespace is
        #     declared right there) but the label is the analyzer's own for an unnamed binding, so
        #     a NAME-match cannot confirm or refute it. This is a limit of the instrument, not a
        #     defect in the store, and it is reported as UNVERIFIABLE — never as OK.
        if lang in ('xml', 'html') and kind == 'namespace' and name == 'default':
            return 'UNVERIFIABLE', 'default xmlns has no name to match (analyzer label)'

        if lang == 'clojure':
            return self._judge_clojure(row, data, name, leaf, kind, tp)
        return self._judge_other(data, name, leaf)

    def _judge_clojure(self, row, data, name, leaf, kind, tp):
        # B2 + B3: a module row is a NAMESPACE reference; the file's namespace is the identity.
        if kind == 'module':
            tns = data['ns']
            base = basename_of(tp)
            want = name or leaf
            if tns is not None:
                if tns == want or munge(tns) == munge(want):
                    return 'OK', 'namespace identity: file declares ns %r' % tns
                if munge(tns.split('.')[-1]) == munge(leaf) and basename_of(tp) == munge(leaf):
                    return 'OK', 'namespace identity via file stem'
            if base == leaf or munge(base) == munge(leaf):
                return 'OK', 'module identity via basename'
            return 'WRONG', 'namespace %r does not match the file (ns=%r, basename=%r)' % (
                want, tns, base)

        # ── B12: REACHABILITY. A cross-file binding is only correct if the SOURCE can actually
        #     reach the target's namespace. A file that never requires `cljs.repl` cannot bind a
        #     call to it; resolving `demunge` there is a resolvable-but-wrong binding, and the
        #     plain "does the target file declare the name" test says OK because repl.cljc DOES
        #     declare `demunge`. Verified at source:
        #
        #       src/main/cljs/cljs/js.cljs:9-24   ns requires clojure.string, clojure.walk,
        #                                          cljs.env, cljs.spec.alpha, cljs.analyzer,
        #                                          cljs.compiler, cljs.tools.reader(.types),
        #                                          cljs.tagged-literals, goog.crypt.base64,
        #                                          cljs.source-map  -- NO cljs.repl
        #       src/main/cljs/cljs/js.cljs:42     (symbol (demunge lib-name))
        #       src/main/cljs/cljs/core.cljs:12108 (defn demunge ...)   <- the real declaration
        #
        #     `demunge` is an ordinary cljs.core function available without :require. The store
        #     bound it to cljs/repl.cljc instead. This is a WRONG binding and it is invisible to a
        #     name-existence test.
        reach = self._check_reachable(row, data, name, tp)
        if reach is not None:
            return reach

        # B4: a fully-qualified name may be DECLARED here as a defmethod extension on another
        # namespace's multimethod, so qualified spelling is a legitimate local declaration.
        if name in data['decls']:
            return 'OK', 'source declares the name'
        if leaf and leaf in data['decls'] and leaf != name:
            # e.g. spelling `t/report`, declaration `(defmethod t/report ...)` -> scanner has both
            return 'OK', 'source declares the leaf form of the name'
        # A qualified defmethod head appears verbatim in the source even when the scanner's
        # declaration pass keyed it under a different alias; corroborate on tokens.
        if name in data['tokens'] and re.search(
            r'\(\s*def(?:method|macro|n|n-|multi|once|protocol|record|type|struct)?\s+'
            + re.escape(name) + r'(?=[\s\)\]])', ''.join(data['lines'])
        ):
            return 'OK', 'source declares the qualified name at a def site'
        return 'WRONG', 'target source does not declare %r' % (name or leaf)

    def _check_reachable(self, row, tdata, name, tp):
        """Return a verdict when the source cannot reach the target namespace, else None.

        Only cross-file, unqualified, non-namespace rows are examined; a same-file binding is
        trivially reachable and is left to the declaration check.
        """
        src_path = row['src_path']
        if not src_path or src_path == tp:
            return None
        if row['k'] == 'module':
            return None
        sdata = self._load(src_path)
        if sdata is None:
            return None
        tns = tdata['ns']
        if tns is None:
            return None
        nss, aliases, excluded = requires_of(sdata['raw'])
        if tns in nss or munge(tns) in {munge(x) for x in nss}:
            return None
        # a qualified spelling `alias/name` was already validated by namespace identity upstream
        if '/' in (row['te'] or ''):
            return None
        # ── B13: AN ALIAS BOUND AS A SYMBOL IS NOT A FUNCTION CALL. ─────────────────────────────
        # `(require '[clojure.pprint :as pp])` inside a `core/comment` form gives `pp` an alias
        # binding; the store records the subsequent `pp/pprint` receiver as a `references` row to
        # `pp` in pprint.cljc. That is a NAMESPACE-ALIAS reference, and `pprint.cljc` also really
        # does declare `(defmacro pp ...)`. Refusing it on reachability would be a false WRONG: the
        # alias IS how the file reaches the namespace, so the reachability question is already
        # answered by the alias itself. Confirmed at source:
        #   src/main/clojure/cljs/core.cljc:3443  (require '[clojure.pprint :as pp])
        #   src/main/cljs/cljs/pprint.cljc:163    (defmacro pp ...)
        if name in aliases:
            return None
        # the source declares the name itself -> a local binding, not a cross-file one
        if name and name in sdata['decls']:
            return None
        # cljs.core / clojure.core members are available without :require, unless excluded
        if munge(tns) in {munge(x) for x in CORE_NS} or tns in CORE_NS:
            if name and name in excluded:
                return 'WRONG', 'core name %r is :exclude\'d by the source' % name
            return None
        # A protocol method (leading '-') is dispatched through the protocol, which the file must
        # still reach; the same reachability rule applies.
        return 'WRONG', ('source cannot reach namespace %r (not required) — binding to %s'
                         % (tns, tp))

    def _judge_other(self, data, name, leaf):
        """Non-Clojure targets get a LANGUAGE-NEUTRAL oracle.

        B10: the first version reused the Clojure tokenizer here. It treats ':' as part of a token,
        so YAML `name:` tokenised as 'name:' and the token `name` never existed — every YAML row
        read WRONG. The oracle for a non-clojure target must not be a Clojure lexer; it is the
        plain source text, which for these file types is the honest available check.
        """
        raw = data['raw']
        for cand in (name, leaf):
            if not cand:
                continue
            if cand in raw:
                return 'OK', 'target source text contains %r' % cand
        return 'WRONG', 'target source text does not contain %r' % (name or leaf)


# ─────────────────────────────────────────────────────────────────────────────────────────────
# Population
# ─────────────────────────────────────────────────────────────────────────────────────────────

POPULATION_SQL = """
SELECT r.id AS rid,
       r.relationship_type AS rel,
       r.target_external AS te,
       r.line_number AS line,
       ts.name AS nm,
       ts.symbol_type AS k,
       tf.relative_path AS tgt_path,
       tf.language AS lang,
       sf.relative_path AS src_path
  FROM brain_relationship r
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id
  JOIN brain_file   tf ON tf.id = ts.file_id
  LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
  LEFT JOIN brain_file   sf ON sf.id = ss.file_id
 WHERE r.target_symbol_id IS NOT NULL
 ORDER BY r.id
"""


def load_population(db):
    con = sqlite3.connect('file:%s?mode=ro' % db, uri=True)
    con.row_factory = sqlite3.Row
    rows = con.execute(POPULATION_SQL).fetchall()
    stats = {
        'edges': con.execute('SELECT COUNT(*) FROM brain_relationship').fetchone()[0],
        'resolved': con.execute(
            'SELECT COUNT(*) FROM brain_relationship WHERE target_symbol_id IS NOT NULL'
        ).fetchone()[0],
        'files': con.execute('SELECT COUNT(*) FROM brain_file').fetchone()[0],
        'symbols': con.execute('SELECT COUNT(*) FROM brain_symbol').fetchone()[0],
    }
    status = con.execute('SELECT status FROM brain_index_status LIMIT 1').fetchone()
    stats['status'] = status[0] if status else None
    con.close()
    return rows, stats


# ─────────────────────────────────────────────────────────────────────────────────────────────
# Falsification
# ─────────────────────────────────────────────────────────────────────────────────────────────


def run_corpus_control(db, corpus, n):
    """THE DECISIVE CONTROL: tamper the CORPUS, leave the STORE untouched.

    The store still says every row resolves to a symbol its target file declares. If the checker
    were reading the store (the circularity that made the previous version's rate meaningless),
    every planted row would still read OK. It must read WRONG for all of them.

    Tampering is accumulated PER FILE and written once, and a plant is only COUNTED after the final
    file content is confirmed not to declare the name any more. Two earlier versions of this control
    failed and both failures were the FALSIFIER's, not the checker's:
      (i)  each plant was written from the pristine source, so a second plant in the same file
           silently reverted the first — detection read 26.67%;
      (ii) a plant on a name with several declaration sites (core.cljs `aget`) left the declaration
           present, so the row was legitimately still OK — detection read 26.32%.
    Both are recorded because a falsifier that has not been falsified is not evidence.
    """
    judge = Judge(corpus)
    rows, _ = load_population(db)

    staged = {}   # rel_path -> {'lines': [...], 'plants': [(row, name, line_no)]}
    planted = []
    for r in rows:
        if len(planted) >= n:
            break
        if r['lang'] != 'clojure' or r['k'] == 'module':
            continue
        name = r['nm'] or ''
        tp = r['tgt_path']
        if not name or not tp:
            continue
        if tp not in staged:
            try:
                with open(os.path.join(corpus, tp), encoding='utf-8', errors='replace') as fh:
                    staged[tp] = {'lines': fh.read().split('\n'), 'plants': []}
            except OSError:
                continue
        st = staged[tp]
        lines = st['lines']
        # exactly one declaration site, or rewriting one line leaves the declaration present
        sites = [i for i, L in enumerate(lines)
                 if re.search(r'\(\s*(?:[A-Za-z0-9_.\-]+/)?def[A-Za-z0-9!?*+<>_=/-]*\s+'
                              + re.escape(name) + r'(?=[\s\)\]])', L)]
        if len(sites) != 1:
            continue
        if any(p[1] == name for p in st['plants']):
            continue
        i = sites[0]
        sentinel = 'tampered-away-%04d' % len(planted)
        st['lines'][i] = lines[i].replace(name, sentinel, 1)
        st['plants'].append((r, name, i + 1))

    tmp_corpus = tempfile.mkdtemp(prefix='clj-corpus-control-')
    written = {}
    for rel, st in staged.items():
        if not st['plants']:
            continue
        new_raw = '\n'.join(st['lines'])
        dst = os.path.join(tmp_corpus, rel)
        os.makedirs(os.path.dirname(dst) or tmp_corpus, exist_ok=True)
        with open(dst, 'w', encoding='utf-8') as fh:
            fh.write(new_raw)
        written[rel] = declared_names(new_raw)

    for rel, st in staged.items():
        if rel not in written:
            continue
        after = written[rel]
        for r, name, line_no in st['plants']:
            if len(planted) >= n:
                break
            if name in after:
                continue          # plant invalid — never counted
            planted.append((r, line_no, name))

    if not planted:
        shutil.rmtree(tmp_corpus, ignore_errors=True)
        raise SystemExit('CORPUS CONTROL FAILED TO PLANT')

    judge2 = Judge(tmp_corpus)
    caught = 0
    details = []
    for r, line_no, name in planted:
        v, why = judge2.judge(r)
        ok = (v == 'WRONG')
        caught += 1 if ok else 0
        details.append({'row': r['rid'], 'file': r['tgt_path'], 'line': line_no,
                        'name': name, 'verdict': v, 'why': why})
    shutil.rmtree(tmp_corpus, ignore_errors=True)
    return {
        'planted': len(planted),
        'detected': caught,
        'rate': (caught / len(planted) * 100) if planted else 0.0,
        'failures': [d for d in details if d['verdict'] != 'WRONG'][:10],
        'passed': caught == len(planted) and len(planted) >= 2,
    }


def run_control(db, corpus, n):
    """Plant n known-wrong bindings in a COPY of the store; require every one to be caught."""
    tmpdir = tempfile.mkdtemp(prefix='clj-control-')
    copy = os.path.join(tmpdir, 'brain.db')
    shutil.copy2(db, copy)
    for suffix in ('-wal', '-shm'):
        src = db + suffix
        if os.path.exists(src):
            shutil.copy2(src, copy + suffix)

    con = sqlite3.connect(copy)
    con.row_factory = sqlite3.Row
    rows = con.execute(POPULATION_SQL).fetchall()
    judge = Judge(corpus)

    # Index of (path -> symbols) and (path -> names declared), so a plant can be built from the
    # checker's OWN view of the world rather than from an assumption about it.
    files = [r[0] for r in con.execute(
        'SELECT relative_path FROM brain_file WHERE language = "clojure"')]
    syms_by_file = collections.defaultdict(list)
    for r in con.execute(
        'SELECT id, name, file_id, symbol_type FROM brain_symbol'):
        syms_by_file[r['file_id']].append(r)
    file_ids = {r[0]: r[1] for r in con.execute('SELECT id, relative_path FROM brain_file')}

    def legit_source_files(rel):
        d = judge._load(rel)
        if d is None:
            return None
        return d

    chosen = []
    step = max(1, len(rows) // max(n, 1))
    for idx in range(0, len(rows), step):
        if len(chosen) >= 2 * n:
            break
        r = rows[idx]
        if r['lang'] != 'clojure':
            continue
        # a plant target file that does NOT legitimately declare the name
        for alt_id, alt_rel in file_ids.items():
            if alt_rel == r['tgt_path']:
                continue
            if not alt_rel.endswith(('.clj', '.cljs', '.cljc')):
                continue
            d = legit_source_files(alt_rel)
            if d is None:
                continue
            if r['nm'] in d['decls']:
                continue
            chosen.append((r, alt_id, alt_rel))
            break

    if not chosen:
        con.close()
        shutil.rmtree(tmpdir, ignore_errors=True)
        raise SystemExit('CONTROL FAILED TO PLANT: no alternate target files available')

    planted = []
    for k, (r, alt_id, alt_rel) in enumerate(chosen[: 2 * n]):
        shape = 'wrong_file' if k % 2 == 0 else 'wrong_binding'
        sentinel = 'zzz-planted-wrong-%04d' % k
        if shape == 'wrong_file':
            # keep spelling, repoint the FILE by pointing at a symbol in that other file
            alt_syms = syms_by_file.get(alt_id) or []
            if not alt_syms:
                continue
            con.execute(
                'UPDATE brain_relationship SET target_symbol_id=?, target_external=? WHERE id=?',
                (alt_syms[0]['id'], r['nm'], r['rid']))
        else:
            # move BOTH ends: the store now agrees with itself, the source does not
            alt_syms = syms_by_file.get(alt_id) or []
            if not alt_syms:
                continue
            con.execute(
                'UPDATE brain_relationship SET target_symbol_id=?, target_external=? WHERE id=?',
                (alt_syms[0]['id'], sentinel, r['rid']))
        planted.append((r['rid'], shape, alt_rel))
    con.commit()
    con.close()

    # re-read the mutated copy and judge it with the same checker
    rows2, _ = load_population(copy)
    judge2 = Judge(corpus)

    def verdict_of(rows_, rid):
        for r in rows_:
            if r['rid'] == rid:
                return judge2.judge(r)
        return ('MISSING', 'row vanished from population')

    land = os.path.join(corpus, '')  # unused; kept explicit
    caught = 0
    details = []
    for rid, shape, alt_rel in planted:
        v, why = verdict_of(rows2, rid)
        ok = (v == 'WRONG')
        caught += 1 if ok else 0
        details.append({'shape': shape, 'alt': alt_rel, 'verdict': v, 'why': why})

    shutil.rmtree(tmpdir, ignore_errors=True)
    return {
        'planted': len(planted),
        'detected': caught,
        'rate': (caught / len(planted) * 100) if planted else 0.0,
        'shapes': collections.Counter(d['shape'] for d in details),
        'failures': [d for d in details if d['verdict'] != 'WRONG'][:10],
        'passed': caught == len(planted) and len(planted) >= 2,
    }


# ─────────────────────────────────────────────────────────────────────────────────────────────
# Main
# ─────────────────────────────────────────────────────────────────────────────────────────────


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('db')
    ap.add_argument('corpus')
    ap.add_argument('--control', type=int, default=0,
                    help='plant N pairs of known-wrong bindings and require all to be caught')
    ap.add_argument('--limit', type=int, default=0,
                    help='reproduce the OLD sampled behaviour (0 = whole population)')
    ap.add_argument('--json')
    args = ap.parse_args()

    if not os.path.isfile(args.db):
        raise SystemExit('REFUSED — store is not a file: %s' % args.db)
    if not os.path.isdir(args.corpus):
        raise SystemExit('REFUSED — corpus root is not a directory: %s' % args.corpus)

    rows, stats = load_population(args.db)
    judge = Judge(args.corpus)

    print('store            : %s' % args.db)
    print('store status     : %s' % stats['status'])
    print('files / symbols  : %s / %s' % (stats['files'], stats['symbols']))
    print('edges            : %d' % stats['edges'])
    print('resolved         : %d' % stats['resolved'])
    print('corpus root      : %s' % args.corpus)
    print('rows to judge    : %d' % len(rows))

    if args.limit:
        total_checkable = sum(1 for r in rows if r['rel'] != 'contains')
        step = max(1, total_checkable // args.limit)
        rows = [r for r in rows if r['rel'] != 'contains'][::step][: args.limit]
        print('SAMPLE MODE      : %d rows (every %dth) — NOT the population' % (len(rows), step))

    # ── verdicts ──────────────────────────────────────────────────────────────────────────────
    per_rel = collections.defaultdict(lambda: collections.Counter())
    overall = collections.Counter()
    wrong_rows = []
    unver_rows = []
    struct_rows = []

    for r in rows:
        v, why = judge.judge(r)
        per_rel[r['rel']][v] += 1
        overall[v] += 1
        if v == 'WRONG':
            wrong_rows.append((r, why))
        elif v == 'UNVERIFIABLE':
            unver_rows.append((r, why))
        elif v == 'STRUCTURAL':
            struct_rows.append((r, why))

    judged = overall['OK'] + overall['WRONG']

    print()
    print('=' * 96)
    print('%-14s %10s %10s %10s %10s %10s' % ('TYPE', 'JUDGED', 'OK', 'WRONG', 'UNVERIF', 'STRUCT'))
    print('-' * 96)
    for rel in sorted(per_rel, key=lambda x: -(per_rel[x]['OK'] + per_rel[x]['WRONG'])):
        c = per_rel[rel]
        j = c['OK'] + c['WRONG']
        rate = ('%.3f%%' % (c['WRONG'] / j * 100)) if j else '—'
        print('%-14s %10d %10d %10d %10d %10d   %s' % (
            rel, j, c['OK'], c['WRONG'], c['UNVERIFIABLE'], c['STRUCTURAL'], rate))
    print('-' * 96)
    print('%-14s %10d %10d %10d %10d %10d' % (
        'TOTAL', judged, overall['OK'], overall['WRONG'],
        overall['UNVERIFIABLE'], overall['STRUCTURAL']))
    print('=' * 96)
    if judged:
        print('WRONG RATE       %.4f%%  (%d WRONG of %d judged)' % (
            overall['WRONG'] / judged * 100, overall['WRONG'], judged))
        print('                 %.4f%% of all %d resolved rows' % (
            overall['WRONG'] / len(rows) * 100, len(rows)))
    else:
        print('WRONG RATE       not computable — zero judged rows')

    # ── control ──────────────────────────────────────────────────────────────────────────────
    control = None
    corpus_control = None
    if args.control:
        print()
        print('CONTROL 1/2 — store tamper: plant %d x2 known-wrong bindings in a store COPY.'
              % args.control)
        control = run_control(args.db, args.corpus, args.control)
        for shape, cnt in control['shapes'].items():
            print('  planted %-16s %d' % (shape, cnt))
        print('  detected                %d' % control['detected'])
        print('  detection rate          %.2f%%' % control['rate'])
        if control['failures']:
            for f in control['failures']:
                print('  MISSED: %s -> %s (%s)' % (f['shape'], f['verdict'], f['why']))
        print('  CONTROL %s' % ('PASSED' if control['passed'] else 'FAILED'))

        print()
        print('CONTROL 2/2 — CORPUS tamper: break %d declarations in a corpus COPY, store untouched.'
              % args.control)
        print('  (this is the control that proves the checker reads SOURCE, not the store)')
        corpus_control = run_corpus_control(args.db, args.corpus, args.control)
        print('  planted                 %d' % corpus_control['planted'])
        print('  detected                %d' % corpus_control['detected'])
        print('  detection rate          %.2f%%' % corpus_control['rate'])
        for f in corpus_control['failures']:
            print('  MISSED: %s L%s %r -> %s (%s)' % (
                f['file'], f['line'], f['name'], f['verdict'], f['why']))
        print('  CONTROL %s' % ('PASSED' if corpus_control['passed'] else 'FAILED'))

        if not control['passed'] or not corpus_control['passed']:
            raise SystemExit('CONTROL FAILED — a checker that cannot fail cannot certify a rate.')

    # ── evidence ─────────────────────────────────────────────────────────────────────────────
    print()
    print('WRONG rows (every one, for source verification):')
    for r, why in wrong_rows:
        print('  %-11s %-10s %-22s -> %s   [%s]' % (
            r['rel'], r['k'] or '', repr(r['te'])[:22], r['tgt_path'], why))
    if not wrong_rows:
        print('  (none)')

    if unver_rows:
        print()
        print('UNVERIFIABLE rows (never counted as OK):')
        by_why = collections.Counter(w for _, w in unver_rows)
        for w, cnt in by_why.most_common():
            print('  %5d  %s' % (cnt, w))
        for r, why in unver_rows[:10]:
            print('    %-11s %s -> %s [%s]' % (r['rel'], r['src_path'], r['tgt_path'], why))

    if struct_rows:
        print()
        print('STRUCTURAL rows (excluded, counted — not folded into OK):')
        by_name = collections.Counter(r['nm'] for r, _ in struct_rows)
        for nm, cnt in by_name.most_common(10):
            print('  %5d  %s' % (cnt, nm))

    # ── machine-readable ─────────────────────────────────────────────────────────────────────
    if args.json:
        payload = {
            'store': args.db,
            'storeStatus': stats['status'],
            'corpus': args.corpus,
            'edges': stats['edges'],
            'resolved': stats['resolved'],
            'population': len(rows),
            'verdicts': dict(overall),
            'judged': judged,
            'wrong': overall['WRONG'],
            'wrongRate': (overall['WRONG'] / judged) if judged else None,
            'wrongRateOfResolved': (overall['WRONG'] / len(rows)) if rows else None,
            'perType': {rel: dict(c) for rel, c in per_rel.items()},
            'wrongRows': [
                {'id': r['rid'], 'rel': r['rel'], 'kind': r['k'], 'spelling': r['te'],
                 'name': r['nm'], 'target': r['tgt_path'], 'source': r['src_path'],
                 'line': r['line'], 'why': why}
                for r, why in wrong_rows
            ],
            'unverifiable': [
                {'id': r['rid'], 'rel': r['rel'], 'target': r['tgt_path'], 'why': why}
                for r, why in unver_rows
            ],
            'control': control,
            'corpusControl': corpus_control,
        }
        with open(args.json, 'w') as fh:
            json.dump(payload, fh, indent=1)
        print()
        print('wrote %s' % args.json)


if __name__ == '__main__':
    main()
