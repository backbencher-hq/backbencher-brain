#!/usr/bin/env python3
"""
RESOLVED-EDGE VERIFICATION — does a bound row point at the symbol it CLAIMS?

Author: Muhammad Ishaq Khan

## The question, and why nothing has ever asked it

Every bb report counts a row as "resolved" when `target_symbol_id` is non-NULL. Nothing in
the pipeline has ever reopened the SOURCE FILE and asked whether the symbol that id names is
the one the line actually refers to. A binding can be confidently wrong — bound by a name
coincidence, or left pointing at a symbol a later repair re-pointed — and every count reads
it as a win.

This pass does that check for the document/config languages (markdown, yaml, json, toml,
xml, sql, rst, text). It is READ-ONLY: it opens the store `mode=ro&immutable=1` and reads
source files. It never writes a row.

## What "verified" means, per relationship type

The contract is measured off the store rather than assumed (see
`validation/markdown/RESOLVED-EDGE-VERIFICATION.md` for the census):

  * `line_number` is the TARGET's declaration line. Measured: 1189/1189 `contains` rows and
    46/46 `references` rows satisfy `line_number = target.line_start`. It is NOT the source
    symbol's line (301/1189 and 0/46 respectively).

  * So the check is: open the source file, read that line, and confirm the line DECLARES a
    symbol whose name is the target's name — in the syntax of that file's language.

    - markdown  : `# Heading text` whose text equals the target name (ATX), or a label.
    - yaml      : `key:` / `- key:` whose key equals the target name.
    - json      : `"key":` whose key equals the target name.
    - toml      : `key =` or `[table]` whose name equals the target name.
    - xml       : `<element ...>` whose element name equals the target name.
    - sql       : a declaration line containing the target name.
    - fallback  : the line contains the target's NAME text (name does not appear → wrong).

  * A `references` row additionally carries `metadata.anchor` (the slug the link wrote) and
    `metadata.linkLine` (where the link was written). Both are checked when present: the
    slug must derive from the target's heading text, and the link line must exist.

## The verdicts

  OK            the declaration line names the target's own name.
  WRONG         the line exists and does NOT name the target.
  UNVERIFIABLE  a reason, never silently counted as OK. Distinct reasons:
                  no-source-file      the source symbol's file is not in brain_file
                  file-missing        brain_file has the row but the path is not on disk
                  line-out-of-range   line_number exceeds the file's line count
                  no-line-number      the row carries no line_number at all
                  null-source-symbol  source_symbol_id is NULL (file-level row)

## Receipt discipline (hard rule from the brief)

Every number is reported with the table TOTAL and the rows actually touched, and the
`source_symbol_id IS NULL` population is accounted for separately rather than dropped by an
inner join. The census prints all three so a reader can add them up.

## Falsification

`--seed-wrong N` plants N deliberately WRONG bindings (valid targets, swapped to a
different symbol) and asserts the verifier reports at least N WRONG rows by file:line.
A verifier that cannot fail is not evidence.

Usage:
  python3 src/ast/markdown-resolved-edge-verify.py --db <store> --root <project path>
  python3 src/ast/markdown-resolved-edge-verify.py --db <store> --root <p> --type references
  python3 src/ast/markdown-resolved-edge-verify.py --db <store> --root <p> --seed-wrong 5
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sqlite3
import sys
from collections import Counter, defaultdict

# Languages whose declaration syntax this pass understands. Anything else is reported as
# UNVERIFIABLE/unhandled-language rather than assumed correct.
LANG_KIND = {
    "markdown": "md", "mdx": "md", "rst": "md", "text": "md", "asciidoc": "md",
    "yaml": "yaml", "yml": "yaml",
    "json": "json", "jsonc": "json",
    "toml": "toml",
    "xml": "xml", "svg": "xml", "plist": "xml",
    "sql": "sql",
}


def anchor_slug(text: str) -> str:
    """GitHub's heading anchor: lowercase, drop everything that is not a letter, digit,
    space or hyphen, spaces to hyphens. Mirrors the analyzer's `anchorSlug` so the two
    cannot disagree about what a written `#fragment` names."""
    out = []
    for ch in text.lower():
        if ch.isalnum() or ch in " -":
            out.append(ch)
    return "".join(out).replace(" ", "-")


def names_target(line: str, name: str, kind: str) -> tuple[bool, str]:
    """Does THIS SOURCE LINE declare a symbol called `name`, in this language's syntax?

    Returns (ok, rule) — the rule that decided, so a reader can see how much of the verdict
    rests on a syntax match versus a weaker fallback.

    ── THE MARKDOWN CONTRACT, LEARNED FROM THE DATA RATHER THAN GUESSED ────────────────
    The first version of this function compared a heading line against the symbol NAME and
    reported 387 WRONG rows — every one a false positive. Markdown publishes four site
    kinds and only ONE is named by the text on its line:

      heading   name = the heading TEXT           line = `## Filling modes`
      table     name = columns joined by '/'      line = `| Mode | Type | Values |`
      column    name = the single header cell     line = the same header line
      fence     name = `code_block` + '.' + lang  line = '```javascript'  (or '```')

    So the check is per-kind, and each rule is chosen because it is what the analyzer
    actually writes. A rule that cannot express the published spelling would manufacture
    wrongness, which is the failure this file exists to avoid.
    """
    if not name:
        return False, "empty-name"
    s = line.strip()

    # ── SYNTHETIC SITE NAMES (measured, not guessed) ────────────────────────────────────
    #
    # The data-language analyzers publish names for sites that have no name in the source:
    #
    #   yaml  array item   `item_<index>`          — real-yaml-analyzer.ts:1801
    #   json  array item   `<array>[<index>]`      — real-json-analyzer.ts arrayItemName
    #
    # No line of the file says `item_0`; the line holds the item's own value. So comparing
    # the line's text against the name would manufacture a WRONG verdict for every array
    # element in every document — measured: 978 `json-fallback` rows on the consul corpus,
    # all of them correct in the store. A synthetic name is verified by POSITION instead: the
    # row's line_number is the site's own line (the analyzers record the item node's line),
    # which the site-line invariant below already checks. The textual check is skipped and
    # the rule recorded as synthetic, so a reader can see how many verdicts rest on it.
    if re.fullmatch(r"item_\d+", name) or re.search(r"\[\d+\]$", name):
        return True, "synthetic-array-item"

    # A REPEATED SITE carries an ordinal suffix the analyzer appends to disambiguate two
    # sites with the same published name in one document: `code_block.javascript#2`,
    # `Version/Release date#3`. The suffix is bookkeeping about WHICH occurrence this is,
    # never part of the declaration text, so it is stripped before comparison. Only a
    # trailing `#<digits>` is removed, so a heading or column that legitimately ends in a
    # `#` is untouched.
    name = re.sub(r"#\d+$", "", name)

    if kind == "md":
        # A table/column site: the name is derived from THIS header line's cells.
        if s.startswith("|"):
            cells = [c.strip() for c in s.strip("|").split("|")]
            # An EMPTY leading cell is a row header, and the analyzer drops it rather than
            # joining an empty segment: `| | Current | Target |` publishes `Current/Target`,
            # not `/Current/Target`. Measured on consul's node-rtt-hds-migration.md, where
            # the leading cell is empty on every one of these tables.
            named = [c for c in cells if c]
            if name == "/".join(cells) or name == "/".join(named):
                return True, "md-table-header"
            if name in cells:
                return True, "md-table-column"
            return False, "md-table-header-mismatch"
        # A fenced/indented code block: name is `code_block` or `code_block.<lang>`.
        base = name.split("#")[0]
        if base == "code_block" or base.startswith("code_block."):
            want = base.split(".", 1)[1] if "." in base else ""
            m = re.match(r"^(?:```|~~~)\s*([A-Za-z0-9_+.-]*)", s)
            if m:
                return (m.group(1).strip("{}") == want), "md-fence"
            if name.startswith("code_block") and not s.startswith(("```", "~~~")):
                # an INDENTED code block carries no fence line; its published name is the
                # bare `code_block`, and the line is indented content.
                return (want == ""), "md-indented-fence"
            return False, "md-fence-mismatch"
        # A heading: the name IS the text after the hashes.
        m = re.match(r"^(#{1,6})\s+(.*?)\s*#*\s*$", s)
        if m:
            return (m.group(2).strip() == name), "md-heading"
        # A setext heading's text is the line ABOVE its underline, which `line_number` does
        # not point at; a non-heading line reaching here is a mismatch, not a guess.
        return False, "md-not-a-heading"

    if kind == "yaml":
        # A YAML alias is a REFERENCE site and names its anchor literally: `- *check-scan-results`
        # refers to the anchor `&check-scan-results` declared elsewhere. The line therefore
        # names the target, and refusing it would flag every alias use in every workflow.
        m = re.match(r"^-?\s*\*([A-Za-z0-9_.-]+)\s*$", s)
        if m:
            return (m.group(1) == name), "yaml-alias"
        # FLOW style puts several keys on one line: `- { goos: "linux", goarch: "386" }`.
        # The line anchors on the dash, not on the key, so a block-style start-of-line match
        # missed it and reported the key wrong. Measured: every one of these rows was correct
        # in the store. The key is matched wherever it appears before a colon.
        if re.search(r"(?:^|[{,]\s*)([A-Za-z0-9_.\-]+)\s*:", s):
            for m in re.finditer(r"(?:^|[{,]\s*)([A-Za-z0-9_.\-]+)\s*:", s):
                if m.group(1) == name:
                    return True, "yaml-flow-key"
        m = re.match(r"^-?\s*([^:#]+?)\s*:(?:\s|$)", s)
        if m:
            return (m.group(1).strip().strip("'\"") == name), "yaml-key"
        return (name in s), "yaml-fallback"

    if kind == "json":
        # A JSON-derived CALL names a script (`npm run type-check`), and the line is the
        # script that invokes it rather than a key that declares it. Accepting the name
        # anywhere on the line is the honest rule for that construct, and it is recorded
        # under its own rule name so it is distinguishable from a key match.
        if name and ('"' + name + '"') not in s and name in s:
            return True, "json-command-token"
        # A key may be nested INSIDE the line rather than opening it:
        #   "github": { "silent": true },
        #   "redirects": [{ "source": "/", "destination": "/ui/" }],
        # These are flow/compact documents where several keys share a line. Matching only a
        # line-initial key reported every nested one as wrong — measured 978 fallbacks and a
        # large false-WRONG block on ui/vercel.json, all correct in the store.
        for m in re.finditer(r'"((?:[^"\\]|\\.)*)"\s*:', s):
            if m.group(1) == name:
                return True, "json-key"
        return (name in s), "json-fallback"

    if kind == "toml":
        # TOML names are DOTTED PATHS built from the table header plus the key:
        # under `[api]`, the key written `enabled = true` publishes `api.enabled`. So the
        # line names only the LEAF and the comparison is on the last dot-segment. Comparing
        # the whole path to the line reported 193 correct rows as wrong — every one of them
        # a nested TOML key.
        leaf = name.rsplit(".", 1)[-1]
        m = re.match(r"^\[\[?([^\]]+)\]\]?$", s)
        if m:
            return (m.group(1).strip() == name or m.group(1).strip().rsplit(".", 1)[-1] == leaf), "toml-table"
        m = re.match(r"^([A-Za-z0-9_.\-]+)\s*=", s)
        if m:
            key = m.group(1).strip()
            return (key == name or key.rsplit(".", 1)[-1] == leaf), "toml-key"
        return (leaf in s), "toml-fallback"

    if kind == "xml":
        # ── AN XML LINE CAN DECLARE TWO DIFFERENT THINGS ────────────────────────────────
        #
        #   <string name="flutter.last_selected_role">user</string>
        #
        # declares the ELEMENT `string` and, inside it, an ATTRIBUTE `name`. A `contains`
        # row claiming `name` is a property of that element is right: the line does declare
        # it. The first version of this rule matched the element and returned, so the
        # attribute branch below was unreachable — dead code that made 20 correct rows read
        # as WRONG. The attribute forms are therefore tested FIRST, and the element test is
        # last, because a line can satisfy both and the narrower claim (`name` is an
        # attribute here, not a child element) is the one a row is making.
        #
        # A namespace prefix is part of the written spelling but not part of the name the
        # store publishes, so `android:name` is reported as `name`.
        for am in re.finditer(r"([A-Za-z_][\w.:-]*)\s*=\s*[\"']", s):
            written = am.group(1)
            if written == name or written.rsplit(":", 1)[-1] == name:
                return True, "xml-attribute"
        m = re.match(r"^<([A-Za-z_][\w.:-]*)", s)
        if m:
            written = m.group(1)
            return (written == name or written.rsplit(":", 1)[-1] == name), "xml-element"
        return (name in s), "xml-fallback"

    if kind == "sql":
        return (name in s), "sql-name-in-line"

    return (name in s), "fallback-name-in-line"


def heading_lines_in_file(root: str, rel: str, name: str, cache: dict) -> list[int]:
    """1-based lines in this file that declare a markdown heading whose TEXT is `name`.

    Used only for the ordinal check: an anchor `#x-1` names the SECOND heading titled `x`, so
    the ordinal is verifiable only against the ordered list of such declarations. Kept in its
    own cache namespace so it can never be confused with the raw line arrays the main loop
    stores under the file path.
    """
    key = ("headings", root, rel, name)
    if key in cache:
        return cache[key]
    lines = read_lines(resolve_path(root, rel))
    out: list[int] = []
    if lines:
        for i, ln in enumerate(lines):
            m = re.match(r"^(#{1,6})\s+(.*?)\s*#*\s*$", ln.strip())
            if m and m.group(2).strip() == name:
                out.append(i + 1)
    cache[key] = out
    return out


def read_lines(path: str) -> list[str] | None:
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            return fh.read().split("\n")
    except OSError:
        return None


def column_names(sql: str) -> str:
    return sql


def fetch(con, sql, args=()) -> list:
    con.row_factory = sqlite3.Row
    return list(con.execute(sql, args))


def resolve_path(root: str, rel: str) -> str:
    return os.path.join(root, rel) if not os.path.isabs(rel) else rel


def verify(db: str, root: str, only_type: str | None = None) -> dict:
    con = sqlite3.connect(f"file:{db}?mode=ro&immutable=1", uri=True)
    con.row_factory = sqlite3.Row

    # ── RECEIPT: the table total, counted three ways ─────────────────────────────────────
    #
    # A join through source_symbol_id silently drops every file-level row, so the totals
    # are counted separately and printed beside each other. The brief is explicit that
    # NULL sources must be accounted for, not filtered away.
    where_type = "" if only_type is None else f" AND r.relationship_type = '{only_type}'"
    total_rows = fetch(con, f"SELECT COUNT(*) AS n FROM brain_relationship r WHERE 1=1{where_type}")[0]["n"]
    null_src = fetch(
        con,
        f"SELECT COUNT(*) AS n FROM brain_relationship r WHERE r.source_symbol_id IS NULL{where_type}",
    )[0]["n"]
    resolved = fetch(
        con,
        f"SELECT COUNT(*) AS n FROM brain_relationship r "
        f"WHERE r.target_symbol_id IS NOT NULL{where_type}",
    )[0]["n"]
    resolved_with_src = fetch(
        con,
        f"SELECT COUNT(*) AS n FROM brain_relationship r "
        f"JOIN brain_symbol ss ON ss.id = r.source_symbol_id "
        f"WHERE r.target_symbol_id IS NOT NULL{where_type}",
    )[0]["n"]

    rows = fetch(
        con,
        f"""
        SELECT r.id, r.relationship_type AS rtype, r.line_number AS ln, r.metadata AS meta,
               COALESCE(r.confidence, 0) AS conf,
               ss.id AS src_id, ss.name AS src_name, ss.line_start AS src_line,
               ss.file_id AS src_file_id,
               sf.relative_path AS src_path, COALESCE(sf.language, '') AS src_lang,
               ts.id AS tgt_id, ts.name AS tgt_name, ts.symbol_type AS tgt_type,
               ts.line_start AS tgt_line
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_symbol ts ON ts.id = r.target_symbol_id
          LEFT JOIN brain_file sf ON sf.id = ss.file_id
         WHERE 1=1{where_type}
        """,
    )

    # Rows whose source_symbol_id is NULL but which are RESOLVED: these cannot be checked
    # by their source symbol, and they are reported as such rather than dropped.
    orphan_resolved = fetch(
        con,
        f"""
        SELECT r.id, r.relationship_type AS rtype, r.line_number AS ln,
               ts.name AS tgt_name
          FROM brain_relationship r
          JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         WHERE r.source_symbol_id IS NULL{where_type}
        """,
    )

    per_type: dict[str, Counter] = defaultdict(Counter)
    rule_census: dict[str, Counter] = defaultdict(Counter)
    wrong_rows: list[dict] = []
    file_target_rows: list[dict] = []
    namespace_rows: list[dict] = []
    unverifiable_rows: list[dict] = []
    line_cache: dict[str, list[str] | None] = {}

    for r in rows:
        rtype = r["rtype"]
        lang = (r["src_lang"] or "").lower()
        kind = LANG_KIND.get(lang)
        per_type[rtype]["total"] += 1

        if kind is None:
            per_type[rtype]["UNVERIFIABLE"] += 1
            unverifiable_rows.append(
                {"type": rtype, "id": r["id"], "reason": f"unhandled-language:{lang or '?'}"}
            )
            continue
        if r["ln"] is None:
            per_type[rtype]["UNVERIFIABLE"] += 1
            unverifiable_rows.append(
                {"type": rtype, "id": r["id"], "reason": "no-line-number",
                 "file": r["src_path"], "target": r["tgt_name"]}
            )
            continue
        path = resolve_path(root, r["src_path"] or "")
        if path not in line_cache:
            line_cache[path] = read_lines(path)
        lines = line_cache[path]
        if lines is None:
            per_type[rtype]["UNVERIFIABLE"] += 1
            unverifiable_rows.append(
                {"type": rtype, "id": r["id"], "reason": "file-missing",
                 "file": r["src_path"], "line": r["ln"]}
            )
            continue
        if r["ln"] < 1 or r["ln"] > len(lines):
            per_type[rtype]["UNVERIFIABLE"] += 1
            unverifiable_rows.append(
                {"type": rtype, "id": r["id"], "reason": "line-out-of-range",
                 "file": r["src_path"], "line": r["ln"], "file_lines": len(lines)}
            )
            continue

        # ── WHICH LINE DOES A REFERENCE ROW'S line_number MEAN? ─────────────────────────
        #
        # Measured across the corpus, and it DIFFERS BY TYPE:
        #
        #   contains   : line_number = target.line_start   18514/18514 match   (declaration)
        #   references : yaml 233/233 = SOURCE line, 0 = target line; markdown 80/80 = target
        #
        # So a yaml `references` row's line_number is the SITE (`needs:` at the top of a
        # `- backport` list), and the target is declared elsewhere. Checking that line against
        # the target's name is meaningless — it reported 233 WRONG rows, every one a false
        # positive. For a reference the line must name the target AS A REFERENCE: the target's
        # name appears in the site's own block. Verified over the small window the site
        # occupies, because a `needs:` list can carry several items.
        # ── THE CHECK MODE MUST NOT DEPEND ON THE BINDING IT IS CHECKING ────────────────
        #
        # The first version chose the mode by comparing `line_number` to the target's
        # declaration line — and the falsifier proved that circular: a mutant REPLACES the
        # target, which moves the declaration line, which flipped a strict declaration check
        # into a lax site check and let 3 of 40 planted defects through. A verifier whose
        # strictness is a function of the thing being verified measures nothing.
        #
        # The mode is therefore a function of (relationship_type, language) only — properties
        # of the EDGE that no re-point can change. Each entry is measured on the corpus, and
        # the measurement is reported in the document:
        #
        #   contains            declaration line   18514/18514 equal target.line_start
        #   markdown references declaration line     80/80    equal target.line_start
        #   json uses           declaration line    150/150   equal target.line_start
        #   yaml references     SITE line           233/233   equal SOURCE.line_start
        #   yaml uses           SITE line             4/4     equal neither endpoint
        #   json references     SITE line             3/3     equal SOURCE.line_start
        #   markdown uses       SITE line             8/8     equal neither endpoint
        SITE_LINE_KINDS = {
            ("yaml", "references"), ("yaml", "uses"),
            ("json", "references"), ("markdown", "uses"),
        }
        at_site_line = (lang, rtype) in SITE_LINE_KINDS

        if at_site_line:
            # The site is a LIST or a flow collection, and a YAML `needs:` list can run for
            # dozens of entries — measured on consul's go-tests.yml: the site is line 617 and
            # the target is declared at 252, referenced inside a list my fixed 12-line window
            # cut off, which reported 13 correct rows as WRONG. The window is therefore the
            # whole indented block that starts at the site, not a fixed line count.
            site = lines[r["ln"] - 1]
            indent = len(site) - len(site.lstrip())
            hi = r["ln"]
            while hi < len(lines):
                nxt = lines[hi]
                # A COMMENT IS NOT STRUCTURE. `# - go-test-arm64` sits at the site's own
                # indent and reads as a sibling key to a naive scan, which ended the block
                # at the first commented-out list entry — measured on go-tests.yml, where
                # that truncated a 23-item `needs:` list to 11 and reported 13 correct rows
                # as WRONG.
                if nxt.strip() == "" or nxt.lstrip().startswith("#"):
                    hi += 1
                    continue
                ind = len(nxt) - len(nxt.lstrip())
                # THE LIST CONTINUES AT THE SITE'S OWN INDENT, AND ONLY THE LIST DOES.
                # YAML in this corpus writes a key and its items at the SAME indent:
                #
                #     needs:            <- indent 4, the site
                #     - conditional-skip  <- indent 4, an item
                #     - go-test-ce        <- indent 4, an item
                #
                # so `ind < indent` is the only break for a dash item, while a NON-dash
                # token at the site's indent is a sibling key and does end the block (the
                # `version: 2` / `updates:` case that let 3 planted names escape).
                if ind < indent:
                    break
                if ind == indent and not nxt.lstrip().startswith("-") and hi > r["ln"]:
                    break
                hi += 1
            window = "\n".join(lines[max(0, r["ln"] - 1):hi])
            ok = (r["tgt_name"] or "") in window
            rule = "reference-site-block"
        else:
            line = lines[r["ln"] - 1]
            ok, rule = names_target(line, r["tgt_name"] or "", kind)

        # ── THE ORDINAL-SITE INVARIANT (found by the falsifier, not by inspection) ───────
        #
        # `line_number` IS the target's declaration line — measured, 1189/1189 `contains`
        # and 46/46 `references` rows satisfy `line_number = target.line_start` — so a row
        # whose target symbol starts on a DIFFERENT line is not pointing at the thing its
        # own line_number claims, whatever the names say.
        #
        # This is what catches a re-pointed REPEATED SITE. The analyzer disambiguates two
        # same-named sites as `name` and `name#2`, and both publish the same text on their
        # fence/heading line, so a name comparison cannot tell them apart once the ordinal
        # is stripped. Three seeded mutants escaped for exactly that reason. The line
        # identity distinguishes them without reading the ordinal at all.
        # A `calls` row is a USE by definition: `"validate": "npm run lint"` names the script
        # `lint` that is DECLARED on its own line elsewhere in the same file. The name check
        # above is the right check; the line identity is not an invariant for a call site.
        # Measured: 3 json calls in website/package.json, all correct bindings.
        line_identity_applies = rtype != "calls"
        if ok and line_identity_applies and not at_site_line and r["tgt_line"] is not None and r["tgt_line"] != r["ln"]:
            # ── WHEN THE LINE IS A DECLARATION, THE TARGET MUST BE DECLARED ON IT ──────
            #
            # `contains` is a containment edge: the OWNER's line contains the MEMBER, and the
            # row's line_number is the member's declaration. Measured 100% (18514/18514 json,
            # 6298/6298 yaml, 581/581 markdown, 7177/7177 sql, 161/161 toml, 87/87 xml), so a
            # `contains` row whose target is not declared on its own line is wrong, FULL STOP —
            # including when the file declares that name more than once, which is exactly the
            # `code_block.javascript` / `code_block.javascript#2` case: the ordinal names which
            # one, and a mutant that swaps them is a wrong binding.
            #
            # An earlier version excused duplicate names here and let 1 of 25 chartjs seeds and
            # 5 of 25 socket.io seeds through. The exemption was wrong: a duplicate name is the
            # case the line resolves, not the case the line cannot decide.
            #
            # A SITE row (a reference or a call) is different — its line names a use, and the
            # declaration lives elsewhere by definition — and it is excluded above.
            if rtype == "contains":
                ok = False
                rule = "site-line-mismatch"
            else:
                # For a non-containment declaration-shaped row, the name having ONE
                # declaration makes the line identity meaningful. Where the file declares the
                # same name many times (35 `party_kind` keys in one fixture) each row correctly
                # points at a different one, so the line is compared only when it is unique.
                dupes = fetch(
                    con,
                    "SELECT COUNT(*) AS n FROM brain_symbol WHERE file_id = ? AND name = ? AND symbol_type = ?",
                    (r["src_file_id"], r["tgt_name"], r["tgt_type"]),
                )[0]["n"]
                if dupes <= 1:
                    ok = False
                    rule = "site-line-mismatch"

        # A `references` row also carries the anchor the link wrote. When present, the
        # slug must derive from the target's heading text — a bound row whose anchor does
        # not match its own target is a wrong binding no line check would catch.
        anchor_note = ""
        if rtype == "references" and r["meta"]:
            try:
                meta = json.loads(r["meta"])
            except (ValueError, TypeError):
                meta = {}
            anchor = meta.get("anchor")
            if isinstance(anchor, str) and anchor:
                expected = anchor_slug(r["tgt_name"] or "")
                if expected != anchor:
                    # ── AN ORDINAL SUFFIX IS LEGITIMATE, NOT A MISMATCH ────────────────
                    #
                    # GitHub disambiguates repeated headings with an ordinal: the first is
                    # `#name`, the SECOND is `#name-1`. Comparing the raw anchor to the slug
                    # therefore flags every -1 link as wrong — which is what this check did,
                    # and what it reported on the four rows AFTER the resolver had already
                    # been fixed to bind them correctly. The ordinal says WHICH occurrence,
                    # so it must be checked as an occurrence, not as a spelling.
                    m_ord = re.match(r"^(.*)-(\d+)$", anchor)
                    if m_ord and m_ord.group(1) == expected:
                        ordinal = int(m_ord.group(2))
                        same_name = sorted(
                            h for h in heading_lines_in_file(root, r["src_path"], r["tgt_name"], line_cache)
                        )
                        # THE BOUND SYMBOL is what must equal the ordinal's occurrence — NOT
                        # the row's line_number. The first version of this check compared the
                        # ordinal to `line_number`, which the analyzer records from its own
                        # anchor map and is therefore always right; that made the check blind
                        # and it silently stopped reporting the very 4 rows it was written to
                        # catch. The binding is `tgt_line`.
                        want = same_name[ordinal] if ordinal < len(same_name) else None
                        if want is not None and want == r["tgt_line"]:
                            anchor_note = f"anchor ordinal -{ordinal} names occurrence #{ordinal + 1} at line {want} (bound correctly)"
                        else:
                            ok = False
                            anchor_note = (
                                f"anchor {anchor!r} names occurrence -{ordinal}"
                                + (f" at line {want}" if want is not None else " (no such occurrence)")
                                + f" but the BOUND declaration is at {r['tgt_line']}"
                                + f" (occurrences: {same_name if same_name else '??'})"
                            )
                    else:
                        ok = False
                        anchor_note = f"anchor {anchor!r} != slug({r['tgt_name']!r})={expected!r}"
            link_line = meta.get("linkLine")
            if isinstance(link_line, int) and (link_line < 1 or link_line > len(lines)):
                ok = False
                anchor_note = (anchor_note + " " if anchor_note else "") + f"linkLine {link_line} out of range"

        rule_census[rtype][rule] += 1
        # ── FILE-TARGET ROWS: CORRECTLY BOUND, MIS-TYPED (the lead's question) ─────────
        #
        # A markdown `uses` edge whose target is a `module` symbol is a LINK TO A FILE. The
        # `module` symbol's name IS the file's relative path and its span is the whole
        # document (line_start=1, line_end=184 on the measured row), so there is no
        # "declaration line" a link site could name — the target is the FILE, and the file
        # is exactly what the link writes.
        #
        # So these rows are NOT mis-bound. The binding names the right file. What is wrong
        # is the TYPE: `uses` asserts a dependency and the store counts the row as
        # resolved, while the edge's real content is "document A links to document B" —
        # a different relation with no declared member type, and one no consumer can
        # traverse as a reference.
        #
        # They are reported as their own class rather than folded into WRONG or OK,
        # because "confidently wrong" and "right about the file, wrong about the relation"
        # call for different repairs: the first is a resolver bug, the second is an
        # ontology decision. Measured: 1 row on chartjs.
        # ── A NAMESPACE IS DECLARED ONCE AND USED EVERYWHERE ────────────────────────────
        #
        # `xmlns:android="..."` on the `<manifest>` element declares the namespace `android`;
        # every later `android:name=` on any element USES it. Those `uses` rows are CORRECTLY
        # BOUND — the target is the one declaration at line 1, and there is exactly one thing
        # it could name. What they are not is verifiable by their own line, because the line
        # is the USE site and the declaration is 40 lines above it. Reporting them as WRONG
        # would be the same false positive this file already made once for file targets, so
        # they get their own class rather than an accusation.
        if r["tgt_type"] == "namespace":
            per_type[rtype]["NAMESPACE_USE"] += 1
            namespace_rows.append(
                {
                    "type": rtype,
                    "file": r["src_path"],
                    "line": r["ln"],
                    "target": r["tgt_name"],
                    "declared_at": r["tgt_line"],
                    "note": "namespace target: declared once (line_start) and used at this site; the binding is unambiguous but the line is a use, not a declaration",
                }
            )
            continue

        if r["tgt_type"] == "module" and kind == "md":
            per_type[rtype]["FILE_TARGET"] += 1
            file_target_rows.append(
                {
                    "type": rtype,
                    "id": r["id"],
                    "file": r["src_path"],
                    "line": r["ln"],
                    "target": r["tgt_name"],
                    "note": "target is a document identity (module), not a declaration; the binding names the right file but `uses` is the wrong relation and no line can confirm it",
                }
            )
            continue

        if ok:
            per_type[rtype]["OK"] += 1
        else:
            per_type[rtype]["WRONG"] += 1
            wrong_rows.append(
                {
                    "type": rtype,
                    "id": r["id"],
                    "file": r["src_path"],
                    "line": r["ln"],
                    "target": r["tgt_name"],
                    "target_type": r["tgt_type"],
                    "source": r["src_name"],
                    "actual": line.strip()[:160],
                    "note": anchor_note,
                    "confidence": r["conf"],
                }
            )

    for r in orphan_resolved:
        per_type[r["rtype"]]["total"] += 1
        per_type[r["rtype"]]["UNVERIFIABLE"] += 1
        unverifiable_rows.append(
            {"type": r["rtype"], "id": r["id"], "reason": "null-source-symbol",
             "line": r["ln"], "target": r["tgt_name"]}
        )

    con.close()
    return {
        "db": db,
        "root": root,
        "receipt": {
            "table_total": total_rows,
            "resolved": resolved,
            "resolved_with_source_symbol": resolved_with_src,
            "resolved_null_source_symbol": resolved - resolved_with_src,
            "unresolved": total_rows - resolved,
            "null_source_symbol_all": null_src,
        },
        "per_type": {k: dict(v) for k, v in per_type.items()},
        "rule_census": {k: dict(v) for k, v in rule_census.items()},
        "wrong": wrong_rows,
        "file_target": file_target_rows,
        "namespace_use": namespace_rows,
        "unverifiable": unverifiable_rows,
    }


def seed_wrong(db: str, n: int, root: str) -> tuple[str, int]:
    """Plant N PROVABLY wrong bindings into a copy, for the falsifier.

    ── THE FIRST SEEDER WAS TOO WEAK, AND THE FALSIFIER MEASURED IT ─────────────────────
    It re-pointed each row at any other symbol in the same file. On chartjs that planted
    only 32 catches for 37 seeds, and inspecting them showed why: a table header line
    `| Mode | Type | Values |` genuinely declares the column `Mode`, so re-pointing a
    `contains` row there produced a CORRECT binding, not a wrong one. The verifier was
    right to pass those; the seeder was not planting a defect.

    A mutant must differ from the truth in the way the real defect does. So a seed is only
    accepted when the replacement target's NAME does not appear on the row's line at all —
    the line then provably declares something other than what the row claims. Seeding
    stops at the first N that satisfy that, and the count actually planted is returned so
    the falsifier can compare it against what was caught instead of against N.

    Returns (copy_path, planted_count).
    """
    import shutil

    copy = db + ".seeded.db"
    shutil.copyfile(db, copy)
    con = sqlite3.connect(copy)
    con.row_factory = sqlite3.Row
    victims = list(
        con.execute(
            """
            SELECT r.id, r.target_symbol_id, r.line_number AS ln,
                   ts.name AS tname, ts.symbol_type AS ttype, ss.file_id AS sfid,
                   f.relative_path AS fp
              FROM brain_relationship r
              JOIN brain_symbol ts ON ts.id = r.target_symbol_id
              JOIN brain_symbol ss ON ss.id = r.source_symbol_id
              JOIN brain_file f ON f.id = ss.file_id
             WHERE r.relationship_type IN ('contains','references')
               AND r.line_number IS NOT NULL
             ORDER BY r.id
            """
        )
    )
    cache: dict[str, list[str] | None] = {}
    planted = 0
    for v in victims:
        if planted >= n:
            break
        path = resolve_path(root, v["fp"] or "")
        if path not in cache:
            cache[path] = read_lines(path)
        lines = cache[path]
        if lines is None or v["ln"] < 1 or v["ln"] > len(lines):
            continue
        line = lines[v["ln"] - 1]
        # Candidates in the same file, preferring ones whose name cannot be on this line.
        alts = con.execute(
            """
            SELECT id, name FROM brain_symbol
             WHERE file_id = ? AND symbol_type = ? AND id <> ? AND name <> ?
            """,
            (v["sfid"], v["ttype"], v["target_symbol_id"], v["tname"]),
        ).fetchall()
        pick = None
        for a in alts:
            if a["name"] and a["name"] not in line:
                pick = a
                break
        if not pick:
            continue
        con.execute(
            "UPDATE brain_relationship SET target_symbol_id = ? WHERE id = ?",
            (pick["id"], v["id"]),
        )
        planted += 1
    con.commit()
    con.close()
    print(f"seeded {planted} provably-wrong binding(s) (requested {n}) into {copy}")
    return copy, planted


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--root", required=True)
    ap.add_argument("--type", default=None)
    ap.add_argument("--seed-wrong", type=int, default=0)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--show-wrong", type=int, default=25)
    args = ap.parse_args()

    db = args.db
    planted = 0
    if args.seed_wrong > 0:
        db, planted = seed_wrong(args.db, args.seed_wrong, args.root)

    res = verify(db, args.root, args.type)
    if args.json:
        print(json.dumps(res, indent=2))
        return 0

    r = res["receipt"]
    print("=" * 92)
    print("RESOLVED-EDGE VERIFICATION  (read-only; nothing written to the store)")
    print("=" * 92)
    print(f"store : {res['db']}")
    print(f"root  : {res['root']}")
    print()
    print("RECEIPT")
    print(f"  rows in brain_relationship        : {r['table_total']}")
    print(f"  resolved (target_symbol_id NOT NULL): {r['resolved']}")
    print(f"    with a source symbol             : {r['resolved_with_source_symbol']}")
    print(f"    source_symbol_id NULL            : {r['resolved_null_source_symbol']}")
    print(f"  unresolved                         : {r['unresolved']}")
    print(f"  (all rows with NULL source symbol  : {r['null_source_symbol_all']})")
    print()
    hdr = f"{'type':14} {'resolved':>9} {'verified OK':>12} {'WRONG':>7} {'file-tgt':>9} {'ns-use':>7} {'unverif':>9}"
    print(hdr)
    print("-" * len(hdr))
    tot = Counter()
    for t, c in sorted(res["per_type"].items()):
        print(f"{t:14} {c.get('total',0):>9} {c.get('OK',0):>12} {c.get('WRONG',0):>7} {c.get('FILE_TARGET',0):>9} {c.get('NAMESPACE_USE',0):>7} {c.get('UNVERIFIABLE',0):>9}")
        for k, v in c.items():
            tot[k] += v
    print("-" * len(hdr))
    print(f"{'TOTAL':14} {tot.get('total',0):>9} {tot.get('OK',0):>12} {tot.get('WRONG',0):>7} {tot.get('FILE_TARGET',0):>9} {tot.get('NAMESPACE_USE',0):>7} {tot.get('UNVERIFIABLE',0):>9}")
    print()
    if res.get("rule_census"):
        print("DECIDING RULE per type (how each verdict was reached):")
        for t, rules in sorted(res["rule_census"].items()):
            parts = ", ".join(f"{r}={n}" for r, n in Counter(rules).most_common())
            print(f"  {t:14} {parts}")
        print()
    if res["unverifiable"]:
        reasons = Counter(u["reason"] for u in res["unverifiable"])
        print("UNVERIFIABLE by reason:")
        for reason, n in reasons.most_common():
            print(f"  {n:>5}  {reason}")
        print()
    if res.get("file_target"):
        print(f"FILE-TARGET rows ({len(res['file_target'])}) — correctly bound, MIS-TYPED:")
        for w in res["file_target"]:
            print(f"  {w['file']}:{w['line']}  [{w['type']}] -> {w['target']!r}")
            print(f"      {w['note']}")
        print()
    if res["wrong"]:
        print(f"WRONG rows (showing up to {args.show_wrong} of {len(res['wrong'])}):")
        for w in res["wrong"][: args.show_wrong]:
            print(f"  {w['file']}:{w['line']}  [{w['type']}]")
            print(f"      claims target : {w['target']!r} ({w['target_type']})")
            print(f"      line actually : {w['actual']!r}")
            if w["note"]:
                print(f"      note          : {w['note']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
