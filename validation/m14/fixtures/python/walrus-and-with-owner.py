"""REVIEW 2026-12-26 (round 2): owner evidence for the two remaining binding shapes that
carry a written type — a walrus `(w := get_widget())` and a `with ... as` whose context
manager has an annotated __enter__ return (`with use_ctx() as c` where
`def __enter__(self) -> Widget`). Both reuse the round-2 return-annotation map; the
evidence class for these is `return-annotation` (or `assignment` when the value is a bare
constructor and the target is the constructor's own class).
"""


class Widget:
    def render(self):
        return 1


class Ctx:
    def __enter__(self) -> Widget:
        return Widget()

    def __exit__(self, *exc):
        return None


def get_widget() -> Widget:
    return Widget()


def use_ctx() -> Ctx:
    return Ctx()


def walrus():
    if (w := get_widget()):
        w.render()


def with_stmt():
    with use_ctx() as c:
        c.render()
