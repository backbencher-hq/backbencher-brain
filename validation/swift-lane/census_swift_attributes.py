#!/usr/bin/env python3
"""FIVE-REPOSITORY ATTRIBUTE CENSUS — source level, no store read.

For each attribute name the Swift lane leaves in the GAP, count DECLARATIONS of that
name in each of the five admitted repositories. The rule: a name declared in ANY
repository stays unclaimed, because a project that ships its own `main` must still bind
to its own declaration (strict-absent).

A DECLARATION is the name in a declaration position (func/var/let/class/struct/enum/
protocol/actor/typealias/associatedtype NAME, or a `case NAME` list entry). An
ATTRIBUTE OCCURRENCE (@NAME) is not a declaration and neither is a bare use.

Usage:  python3 validation/swift-lane/census_swift_attributes.py
Exit 0 always (a census reports; it does not fail).
"""
import os, re, json, collections, sys

REPOS = [
    ("swift-alamofire",  ".corpus3/swift-alamofire"),
    ("swift-nio",        "<corpus-root>/bb_tests/repositories/swift-nio"),
    ("flutter-packages", "<corpus-root>/bb_tests/repositories/flutter-packages"),
    ("duckdb",           "<corpus-root>/bb_tests/repositories/duckdb"),
    ("ghostty",          "<corpus-root>/bb_tests/repositories/ghostty"),
]
NAMES = ["unchecked", "TaskLocal", "main", "dynamicMemberLookup"]


def decl_rx(n: str) -> re.Pattern:
    e = re.escape(n)
    return re.compile(
        r'(?:^|[\s;{}(])'
        r'(?:func|var|let|class|struct|enum|protocol|actor|typealias|associatedtype)\s+' + e + r'\b'
        r'|^\s*case\s+.*\b' + e + r'\b',
        re.M,
    )


def main() -> int:
    out = {n: {} for n in NAMES}
    for repo, root in REPOS:
        root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", root) \
            if not root.startswith("/") else root
        if not os.path.isdir(root):
            for n in NAMES:
                out[n][repo] = None      # unreadable — never guessed at
            continue
        cnt, files, ex = collections.Counter(), collections.defaultdict(int), collections.defaultdict(list)
        nf = 0
        for dp, dn, fn in os.walk(root):
            dn[:] = [d for d in dn if d not in (".git", "node_modules", ".build", "DerivedData")]
            for f in fn:
                if not f.endswith(".swift"):
                    continue
                nf += 1
                p = os.path.join(dp, f)
                try:
                    t = open(p, encoding="utf-8", errors="replace").read()
                except OSError:
                    continue
                for n in NAMES:
                    h = len(decl_rx(n).findall(t))
                    if h:
                        cnt[n] += h
                        files[n] += 1
                        if len(ex[n]) < 3:
                            ex[n].append(os.path.relpath(p, root))
        for n in NAMES:
            out[n][repo] = {"decls": cnt[n], "files": files[n], "swift_files": nf, "examples": ex[n]}

    repos = [r for r, _ in REPOS]
    print(f"{'attribute':22s} " + " ".join(f"{r:>17s}" for r in repos) + "   VERDICT")
    print("-" * 108)
    claimable = []
    for n in NAMES:
        cells, anydecl = [], False
        for r in repos:
            x = out[n][r]
            if x is None:
                cells.append(f"{'UNREADABLE':>17s}")
                continue
            cells.append(f"{x['decls']:>10d} ({x['files']}f)")
            anydecl = anydecl or x["decls"] > 0
        print(f"{n:22s} " + " ".join(cells) + f"   {'KEEP UNCLAIMED' if anydecl else 'CLAIMABLE'}")
        if not anydecl:
            claimable.append(n)
    print()
    for n in NAMES:
        for r in repos:
            x = out[n][r]
            if x and x["decls"] > 0:
                print(f"  {n} declared in {r}: {x['decls']} decl(s) in {x['files']} file(s) -> {x['examples']}")
    print(f"\nsurvive: {claimable or 'none'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
