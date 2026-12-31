"""R5-A03: `isinstance` narrowing proves a receiver's type for the region it governs:
  - positive branch `if isinstance(x, Widget): x.render()`;
  - negative guard `if not isinstance(x, Widget): raise ...` — the rest of the body;
  - `assert isinstance(x, Widget)` — the rest of the body.
Refused: a tuple of classes (`isinstance(x, (Widget, Other))` proves no single owner), a
name rebound in the body, and an unguarded read."""


class Widget:
    def render(self):
        return 1


class Other:
    def paint(self):
        return 2


def positive_branch(x):
    if isinstance(x, Widget):
        x.render()


def negative_guard(x):
    if not isinstance(x, Widget):
        raise TypeError("x")
    x.render()


def assert_form(x):
    assert isinstance(x, Widget)
    x.render()


def tuple_form(x):
    if isinstance(x, (Widget, Other)):
        x.render()


def rebound(x):
    if isinstance(x, Widget):
        x = make_other()
        x.render()


def make_other():
    return Other()


def outside(x):
    x.render()
