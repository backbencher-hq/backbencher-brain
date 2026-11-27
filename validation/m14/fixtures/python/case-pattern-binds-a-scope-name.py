"""A `case` PATTERN BINDS NAMES — at module scope, and as class members (PY-D37).

WHAT WAS MISSING. A `match` statement written directly in a module or class body binds its
pattern's capture names in THAT namespace, exactly as a `for` target does. Round 12 priced
`for` / `with` / `except` binders and stopped there, so every `case` capture published nothing:
a read of `direction` below had no declaration anywhere to resolve against, and `C.px` did not
exist in the graph although it exists in the class.

THE POPULATION, PRICED BEFORE THE RULE WAS WRITTEN: over the whole admitted corpus (11,312 `.py`
files, `ast.parse` per file, walking only MODULE and CLASS bodies — a function body is another
scope) there are **0 sites**. Python 3.10's `match` appears 464 times in the corpus and every one
of them is inside a function, where its captures are locals this lane never publishes. So this
fixture is the entire observed population and the blast radius is declared rather than assumed:
the rule exists because the language makes the binding, not because a corpus row demands it.

EVERY SUBJECT BELOW MATCHES, so the ground truth is READABLE FROM THE INTERPRETER rather than
asserted (the same rule `lambda-scope-is-not-class-scope` states):

    module -> ['direction', 'value', 'rest', 'everything']
    C      -> ['pair', 'px', 'py', 's']
    D      -> ['meth']                    # the method-local capture is NOT a member

THE SHAPES, each a refusal as much as a binding — the pinned wasm's own nodes:

  * `case ["go", direction]:`      `dotted_name` with ONE identifier   -> binds
  * `case {"key": value, **rest}:` `dict_pattern` + `splat_pattern`    -> binds both
  * `case [*everything]:`          `splat_pattern`                     -> binds
  * `case Point(px, y=py):`        `class_pattern`: `Point` is the class being matched and `y` is
                                   a keyword LABEL -> binds `px`, `py` ONLY
  * `case str() | bytes() as s:`   `as_pattern`                        -> binds `s`
  * `case (1 | 2) as pair:`        `as_pattern` over a literal union   -> binds `pair`
  * `case _:`                      wildcard                            -> binds NOTHING
  * `case Color.RED:`             `dotted_name` with TWO identifiers  -> binds NOTHING (an
                                   attribute pattern names a value; treating it as a capture is the
                                   fabrication a blanket identifier walk would make)
"""


class Color:
    RED = "red"


# THE SUBJECT IS A NAME, NOT A LIST DISPLAY — and that is a MEASURED choice, not a style one.
# `match ["go", "north"]:` followed by a case body that starts with a CALL mis-parses on the
# pinned grammar: `match[...]` is read as a SUBSCRIPT and the whole statement becomes an
# annotated assignment, so no `match_statement` node exists and every case body inside it is
# invisible. The corpus never trips it (81 `match` nodes, 81 `match_statement` nodes, subject
# kinds Name/Attribute/Call/Dict/Subscript/ListComp/NamedExpr and NO list or tuple display), and
# it is declared as a grammar boundary in the spec (PY-D38) rather than pinned here as correct.
COMMAND = ["go", "north"]
match COMMAND:
    case ["go", direction]:
        print(direction)

PAYLOAD = {"key": 1, "other": 2}
match PAYLOAD:
    case {"key": value, **rest}:
        print(value, rest)

SEQUENCE = [1, 2, 3]
match SEQUENCE:
    case [*everything]:
        print(everything)

match Color.RED:
    case Color.RED:
        print("attribute pattern: no binding")


class Point:
    __match_args__ = ("px", "py")

    def __init__(self, px, py):
        self.px = px
        self.py = py


class C:
    match Point(1, 2):
        case Point(px, y=py):
            pass

    match "text":
        case str() | bytes() as s:
            pass

    match 1:
        case (1 | 2) as pair:
            pass

    match object():
        case _:
            pass

    # THE ATTRIBUTE PATTERN AT CLASS SCOPE, so its refusal is a RELATIONSHIP the fixture can pin
    # (`contains C -> Color` / `-> RED`). At MODULE scope the same refusal is only visible in the
    # symbol list, which the fixture runner does not compare — a mutant that captured the attribute
    # names there survived the first version of this file, and that is why this clause is here.
    match Color.RED:
        case Color.RED:
            pass


class D:
    def meth(self, subject):
        match subject:
            case {"k": inside_method}:
                return inside_method
        return None
