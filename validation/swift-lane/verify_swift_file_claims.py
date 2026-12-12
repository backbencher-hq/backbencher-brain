#!/usr/bin/env python3
"""
INDEPENDENT VERIFIER — swift `uses` file-claim bindings, decided from the CORPUS TEXT.

The store makes a CLAIM: "this `uses` edge's target is the file the analyzer statted at
`metadata.importProjectFile[0]`". This checker does not read the store for its verdict. It
opens the SOURCE file, finds the line the edge names, extracts the URL/attribute value
written there, and re-derives the project-relative path itself — then asks whether the
store's bound target is that file.

Anything decided from `brain_symbol` would be unfalsifiable: every resolved row's target IS a
symbol row in its own file, so a tree built from the store's symbol table would be true
unconditionally (the campaign has found that tautology on four lanes now: elixir 2,907/2,907,
swift 13,133/13,133, clojure 12,874 of 16,586, markdown). The corpus is the only oracle.

Usage:
  python3 validation/swift-lane/verify_swift_file_claims.py [--store PATH] [--corpus PATH]
"""
from __future__ import annotations

import argparse
import html as html_mod
import os
import re
import sqlite3
import sys
from collections import Counter

DEFAULT_STORE = ".tmp-un8/swift/projects/89ff532a1af9dc06b45ce3a65de978b2530cc3b1/brain.db"
DEFAULT_CORPUS = ".corpus3/swift-alamofire"

# Any attribute that can carry a fetchable/linkable URL in an HTML document.
URL_ATTR = re.compile(
    r"""\b(?:href|src|srcset|action|formaction|poster|data|manifest|cite|background|longdesc|ping|xlink:href)\s*=\s*(?:"([^"]*)"|'([^']*)')""",
    re.IGNORECASE,
)


def project_relative(document_rel: str, written: str) -> str | None:
    """Resolve a document-relative URL against the document's own directory.

    Mirrors what a browser does and what the analyzer's `rebaseToProject` does: strip the
    query and fragment, then `normpath` against the document's directory. An absolute URL or
    a scheme-bearing target is not a project path and returns None (this arm only binds
    project-local claims).
    """
    raw = html_mod.unescape(written).strip()
    if not raw:
        return None
    # A scheme (http:, mailto:, data:, javascript:) is not a project-relative path.
    if re.match(r"^[a-zA-Z][a-zA-Z0-9+.\-]*:", raw):
        return None
    # Protocol-relative //host/path is a network URL.
    if raw.startswith("//"):
        return None
    clean = raw.split("#", 1)[0].split("?", 1)[0]
    if not clean:
        return None
    doc_dir = os.path.dirname(document_rel)
    joined = os.path.normpath(os.path.join(doc_dir, clean)).replace(os.sep, "/")
    if joined.startswith("../") or joined == "..":
        return None
    return joined


def line_urls(path: str, line_number: int) -> list[str]:
    """Every URL attribute value appearing on a source line (1-based)."""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            lines = fh.readlines()
    except OSError:
        return []
    if line_number < 1 or line_number > len(lines):
        return []
    text = lines[line_number - 1]
    out: list[str] = []
    for m in URL_ATTR.finditer(text):
        out.append(m.group(1) if m.group(1) is not None else m.group(2))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--store", default=DEFAULT_STORE)
    ap.add_argument("--corpus", default=DEFAULT_CORPUS)
    ap.add_argument("--limit", type=int, default=0, help="0 = whole population")
    args = ap.parse_args()

    if not os.path.exists(args.store):
        print(f"FATAL: store absent: {args.store}", file=sys.stderr)
        return 2
    if not os.path.isdir(args.corpus):
        print(f"FATAL: corpus absent: {args.corpus}", file=sys.stderr)
        return 2

    db = sqlite3.connect(f"file:{args.store}?mode=ro", uri=True)
    db.row_factory = sqlite3.Row

    rows = db.execute(
        """
        SELECT r.id AS rid,
               sf.relative_path AS src_rel,
               r.line_number AS line,
               json_extract(r.metadata, '$.importProjectFile[0]') AS claimed,
               tf.relative_path AS bound_rel,
               ts.name AS bound_name,
               ts.symbol_type AS bound_kind
          FROM brain_relationship r
          JOIN brain_symbol ss ON ss.id = r.source_symbol_id
          JOIN brain_file   sf ON sf.id = ss.file_id
          JOIN brain_symbol ts ON ts.id = r.target_symbol_id
          LEFT JOIN brain_file tf ON tf.id = ts.file_id
         WHERE r.relationship_type = 'uses'
           AND json_extract(r.metadata, '$.bindingPolicy') = 'bound-file-claim'
        """
    ).fetchall()

    total = len(rows)
    if args.limit and args.limit < total:
        rows = rows[: args.limit]

    counters: Counter[str] = Counter()
    samples: dict[str, list[str]] = {}

    def note(bucket: str, detail: str) -> None:
        counters[bucket] += 1
        samples.setdefault(bucket, [])
        if len(samples[bucket]) < 6:
            samples[bucket].append(detail)

    for row in rows:
        src_abs = os.path.join(args.corpus, row["src_rel"])
        urls = line_urls(src_abs, int(row["line"] or 0))
        if not urls:
            note(
                "UNVERIFIABLE_no_url_on_line",
                f'{row["src_rel"]}:{row["line"]}',
            )
            continue
        derived = {project_relative(row["src_rel"], u) for u in urls}
        derived.discard(None)
        if not derived:
            note("UNVERIFIABLE_no_project_relative_url", f'{row["src_rel"]}:{row["line"]} urls={urls[:3]}')
            continue
        if row["bound_rel"] in derived:
            note("OK", "")
        else:
            note(
                "WRONG",
                f'{row["src_rel"]}:{row["line"]} bound={row["bound_rel"]} derived={sorted(derived)[:3]}',
            )

    decided = counters["OK"] + counters["WRONG"]
    wrong = counters["WRONG"]
    unver = sum(v for k, v in counters.items() if k.startswith("UNVERIFIABLE"))

    print("SWIFT `uses` FILE-CLAIM BINDINGS — verified against the CORPUS TEXT")
    print(f"  store  : {args.store}")
    print(f"  corpus : {args.corpus}")
    print("")
    print(f"  examined        {len(rows):>8,}")
    print(f"  decided         {decided:>8,}")
    print(f"  OK              {counters['OK']:>8,}")
    print(f"  WRONG           {wrong:>8,}")
    print(f"  UNVERIFIABLE    {unver:>8,}")
    if decided:
        print(f"  wrong rate      {100.0 * wrong / decided:.4f}%  ({wrong:,} of {decided:,} decided)")
    print("")
    for bucket in sorted(counters):
        if bucket == "OK":
            continue
        print(f"  {bucket}: {counters[bucket]:,}")
        for s in samples.get(bucket, []):
            print(f"      {s}")
    db.close()
    return 0 if wrong == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
