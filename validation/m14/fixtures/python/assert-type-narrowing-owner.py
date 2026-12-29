"""R5-A07: `assert_type(x, Widget)` is a written type assertion (a typing runtime no-op),
so the rest of the body after it has `x: Widget`. The callee must be typing's own
`assert_type` (a project function of that name proves nothing), the second argument one
in-file class-like name, and the asserted name bound/not-rebound in the body."""

from typing import assert_type


class Widget:
    def render(self):
        return 1


def f(raw):
    assert_type(raw, Widget)
    raw.render()


def rebound(x):
    assert_type(x, Widget)
    x = make_other()
    x.render()


def make_other():
    return object()


def not_typing(raw):
    not_assert_type(raw, Widget)
    raw.render()


def not_assert_type(a, b):
    return a
