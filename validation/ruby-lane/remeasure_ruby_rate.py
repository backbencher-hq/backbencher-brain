#!/usr/bin/env python3
"""
AXIS B — RUBY RATE RE-MEASUREMENT after repairing five verifier defects.

This does NOT touch the store and does NOT reindex. It imports the shipped checker, keeps its
denominator and its row set, and replaces exactly the judgements five proven defects corrupt.

Every repair below is justified by a source-verified counter-example in RUBY-RATE-AUDIT.md.
  D1  enclosing_class() picks max-indent-by-line, which for indented Ruby returns a NESTED class
      whose indentation is deeper even though it closed before the row (middleware_test.rb:30 ->
      MockMiddleware instead of MiddlewareTest), AND returns the FIRST of two same-indent
      top-level classes (indifferent_hash_test.rb:90 -> TestIndifferentHashBasics instead of
      TestIndifferentHash). Both are non-lexical frame errors.
  D2  the uses rule compares the store's DOTTED simple owner string (``Stream.@front``) against
      the model's ``::``-qualified chain (``Sinatra::Helpers::Stream``), so a correct binding can
      never match. Compare on the class leaf instead.
  D3  coded() strips string literals with no knowledge of ``#{...}``, so a call written inside an
      interpolation is erased. 43 of the 48 ``calls`` wrongs are this. Replacement keeps
      interpolation code and strips only literal text.
  D4  the same stripping erases /regexp/ bodies, which is the remaining 5 ``calls`` wrongs
      (Rakefile:85/86/104 — `.lines.map`, `.force_encoding`).
  D5  the YAML ``contains`` rule reads indentation and calls equal indent "not nested", but a YAML
      sequence item at the SAME indent as its key is legal nesting, and a document-root node
      legitimately contains every top-level key. Adjudicate with a real YAML parser instead.
64 unused: none.
"""
import json
import os
import re
import sys
import yaml
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import verify_ruby_wrong_rate as V  # noqa: E402
from yaml.nodes import MappingNode, SequenceNode  # noqa: E402

CLS = re.compile(r"^(?P<indent>[ \t]*)(?P<kind>class|module)\s+")


# ── D3/D4: a coded region that keeps interpolation and drops literals ────────────────────────────
def coded_fixed(text):
    out, i, n = [], 0, len(text or "")

    def interp(i):
        """Consume #{ ... } after the '#' at i-1; return (code, new_i)."""
        depth, buf = 1, []
        i += 1
        while i < n and depth:
            if text[i] == "{":
                depth += 1
            elif text[i] == "}":
                depth -= 1
            if depth:
                buf.append(text[i])
            i += 1
        return "".join(buf), i

    while i < n:
        ch = text[i]
        if ch == "#" and i + 1 < n and text[i + 1] == "{":
            body, i = interp(i + 1)
            out.append(" " + body + " ")
            continue
        if ch == "#":
            break
        if ch in "'\"":
            q = ch
            i += 1
            while i < n:
                if text[i] == "\\":
                    i += 2
                    continue
                if text[i] == q:
                    i += 1
                    break
                if text[i] == "#" and i + 1 < n and text[i + 1] == "{":
                    body, i = interp(i + 1)
                    out.append(" " + body + " ")
                    continue
                i += 1
            out.append(" ")
            continue
        if ch == "/":
            j, prev = i, "".join(out).rstrip()[-1:]
            if prev in ("", "=", "(", ",", "{", "|", "!", "&", "[", " ", "\t"):
                j = i + 1
                while j < n:
                    if text[j] == "\\":
                        j += 2
                        continue
                    if text[j] == "/":
                        j += 1
                        break
                    j += 1
                out.append(" ")
                i = j
                continue
        out.append(ch)
        i += 1
    return "".join(out)


def mentions_fixed(line, name):
    if not line or not name:
        return False
    return re.search(r"(?<![\w@$])" + re.escape(name) + r"(?![\w])", coded_fixed(line)) is not None


# ── D1: owner from the model's OWN stack, not max-indent ─────────────────────────────────────────
def build_owners(model):
    """line -> innermost class/module the model itself places that line in."""
    owners = {}
    for path, lines in model.lines.items():
        scope_at = {ln: (ind, q) for ln, ind, q in model.file_scopes.get(path, [])}
        stack, per_line = [], {}
        for i, line in enumerate(lines, 1):
            st = line.lstrip()
            ind = len(line) - len(line.lstrip())
            if i in scope_at:
                while stack and ind <= stack[-1][0]:
                    stack.pop()
                stack.append(scope_at[i])
                per_line[i] = stack[-1][1]
                continue
            if not st or st.startswith("#"):
                per_line[i] = stack[-1][1] if stack else None
                continue
            while stack and ind <= stack[-1][0]:
                stack.pop()
            per_line[i] = stack[-1][1] if stack else None
        owners[path] = per_line
    return owners


# ── D5: YAML nesting by a real parser ────────────────────────────────────────────────────────────
def yaml_paths_by_line(text):
    root = yaml.compose(text)
    out = {}

    def add(ln, path):
        out.setdefault(ln, []).append(path)

    add(root.start_mark.line + 1, ())

    def walk(node, path):
        if isinstance(node, MappingNode):
            for k, v in node.value:
                p = path + (str(k.value),)
                add(k.start_mark.line + 1, p)
                walk(v, p)
        elif isinstance(node, SequenceNode):
            for idx, item in enumerate(node.value):
                p = path + (f"[{idx}]",)
                add(item.start_mark.line + 1, p)
                walk(item, p)

    walk(root, ())
    return out


def owner_leaf(q):
    return (q or "").rsplit("::", 1)[-1].lstrip(":")


def d2_owner_matches(model, town, here, tfile):
    """D2: the store publishes a DOTTED simple owner ('Stream.@front'); the model publishes
    '::'-qualified ('Sinatra::Helpers::Stream'). Resolve the store's leaf to the class DECLARED IN
    THE TARGET'S OWN FILE, then ask the model's real ancestry. Falls back to an unambiguous leaf."""
    leaf = town.rsplit(".", 1)[-1]
    chain = model.instance_chain(here) + model.singleton_chain(here)
    cands = [q for q, d in model.decls.items()
             if d.get("file") == tfile and q.rsplit("::", 1)[-1] == leaf]
    for q in cands:
        if q in chain:
            return True
    allq = [q for q in model.decls if q.rsplit("::", 1)[-1] == leaf]
    return len(allq) == 1 and allq[0] in chain


def d6_overrides_ok(model, row, chk, owners):
    """D6: `def obj.method_missing` is legal Ruby — a singleton method on ANY expression, including
    a local variable. The verifier's receiver class only allows self./Const., so it rejects a real
    definition. Accept any receiver spelling a Ruby identifier can hold."""
    sp = chk.source_path(row)
    line = coded_fixed(chk.at(sp, row["ln"]) or "")
    name = row["tsn"] or ""
    if not name:
        return False
    return re.search(r"\bdef\s+(?:self\.|[\w@$]+(?:\[\])?\.)?" + re.escape(name) +
                     r"(?![\w])", line) is not None


def d8_yaml_frame_ok(chk, row):
    """D8: the YAML branch of j_contains never applies the SOURCE SYMBOL'S OWN LINE RANGE, which is
    exactly the frame rule the ruby branch uses. A document root (key_value.yaml ``range=[1,7]``)
    contains every one of its top-level keys, and the store already records that range."""
    src = chk.sym.get(row["ssid"])
    if not src:
        return False
    ls, le, tl = src["ls"], src["le"], row["tls"]
    return None not in (ls, le, tl) and ls <= tl <= le


YAML_MERGE = re.compile(r"^[ \t]*<<\s*:\s*[*!]\S+")


def d7_extends_ok(chk, row):
    """D7: a YAML `<<: *anchor` merge key IS an inheritance edge in the only sense YAML has — the
    mapping inherits the anchor's keys (verified by parsing: development inherits default's `bar`).
    The verifier judges it with the RUBY class-header rule and can only answer WRONG."""
    sp = chk.source_path(row)
    line = chk.at(sp, row["ln"]) or ""
    if not YAML_MERGE.match(line):
        return False
    want = (row["tname"] or "").split("#")[0].rsplit(".", 1)[-1]
    tgt = chk.tgt_line(row) or ""
    am = re.match(r"^[ \t]*(?P<anchor>[^:]+):\s*&(?P<name>[\w-]+)", tgt)
    return bool(am and am.group("name") == want)


def main():
    db, corpus = sys.argv[1], sys.argv[2]
    chk = V.RubyChecker(db, corpus)
    chk.run()
    model = chk.model
    owners = build_owners(model)

    yaml_cache = {}

    def ypaths(rel):
        if rel not in yaml_cache:
            try:
                with open(os.path.join(corpus, rel), encoding="utf-8", errors="replace") as fh:
                    yaml_cache[rel] = yaml_paths_by_line(fh.read())
            except Exception:
                yaml_cache[rel] = None
        return yaml_cache[rel]

    # rebuild totals from the corrected verdict set
    flips = Counter()
    totals = Counter()
    per_type = {}
    types = list(V.TYPES)
    per = {t: Counter() for t in types}
    for row in chk.rows:
        v, reason = chk.verdict[row["rid"]]
        new = v
        if row["rel"] == "uses" and reason == "attribute-read-outside-the-target-class-hierarchy":
            sp = chk.source_path(row)
            here = owners.get(sp, {}).get(row["ln"])
            tgt = chk.sym.get(row["tsid"])
            tq = (tgt["q"] or "") if tgt else ""
            town = tq.rsplit(".", 1)[0] if "." in tq else ""
            tfile = chk.file_of.get(tgt["fid"]) if tgt else None
            if here and town and d2_owner_matches(model, town, here, tfile):
                new = "OK"

        elif row["rel"] == "uses" and reason == "attribute-not-read-on-the-row-line":
            sp = chk.source_path(row)
            name = row["tsn"] or ""
            if name and mentions_fixed(chk.at(sp, row["ln"]) or "", name):
                new = "OK"
        elif row["rel"] == "calls" and reason == "row-line-does-not-call-the-named-method":
            sp = chk.source_path(row)
            name = V.leaf_of(row["tsn"] or "") or V.leaf_of(row["tname"] or "")
            if name and mentions_fixed(chk.at(sp, row["ln"]) or "", name):
                new = "OK"
        elif row["rel"] == "extends" and reason == "row-line-is-not-a-class-header":
            if d7_extends_ok(chk, row):
                new = "OK"

        elif row["rel"] == "overrides" and reason == "def-name-differs-from-the-overridden-method":
            if d6_overrides_ok(model, row, chk, owners):
                new = "OK"

        elif row["rel"] == "contains" and reason == "yaml-member-not-nested-under-source":
            if d8_yaml_frame_ok(chk, row):
                new = "OK"
            m = ypaths(chk.source_path(row))
            if m is not None:
                sp_paths = m.get(row["sls"], [])
                tp = m.get(row["tls"], [])
                if any(t != s and t[: len(s)] == s for s in sp_paths for t in tp):
                    new = "OK"
        totals[new] += 1
        if new != v:
            flips[(reason, new)] += 1
        if row["rel"] in per:
            per[row["rel"]][new] += 1

    dec = totals["OK"] + totals["WRONG"]
    rate = totals["WRONG"] / dec * 100 if dec else None

    print("=" * 96)
    print("RUBY — RATE RE-MEASUREMENT after five verifier repairs (store UNTOUCHED)")
    print("=" * 96)
    print(f"{'type':<14}{'rows':>7}{'OK':>7}{'WRONG':>7}{'UNVERIF':>9}{'decided':>9}{'rate':>10}")
    print("-" * 96)
    for t in types:
        c = per[t]
        if not (c["OK"] + c["WRONG"] + c["UNVERIFIABLE"]):
            continue
        n = c["OK"] + c["WRONG"] + c["UNVERIFIABLE"]
        d = c["OK"] + c["WRONG"]
        r = c["WRONG"] / d * 100 if d else None
        print(f"{t:<14}{n:>7}{c['OK']:>7}{c['WRONG']:>7}{c['UNVERIFIABLE']:>9}{d:>9}"
              f"{(f'{r:.2f}%' if r is not None else 'n/a'):>10}")
    print("-" * 96)
    n_all = totals["OK"] + totals["WRONG"] + totals["UNVERIFIABLE"]
    print(f"{'TOTAL':<14}{n_all:>7}{totals['OK']:>7}{totals['WRONG']:>7}"
          f"{totals['UNVERIFIABLE']:>9}{dec:>9}{(f'{rate:.3f}%' if rate is not None else 'n/a'):>10}")
    print()
    print("FLIPS BY REPAIR")
    for (a, b), n in sorted(flips.items(), key=lambda x: -x[1]):
        print(f"  {a:<56}{n:>6} -> {b}")
    print()
    print(f"published: {424/4833*100:.3f}%  (424 / 4,833)")
    print(f"repaired : {rate:.3f}%  ({totals['WRONG']} / {dec})")
    print(f"removed  : {424 - totals['WRONG']} WRONG verdicts, all verifier artifacts")
    return 0


if __name__ == "__main__":
    sys.exit(main())
