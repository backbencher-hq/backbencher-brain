"""R5-A05: `typing.cast(Widget, raw).render()` types the member chain — the cast's first
argument is the value's type. Both the bare `cast` (from `typing`) and the qualified
`typing.cast` spelling, plus the forward-ref string form, carry the owner; a project
function named `cast` (not imported from typing) proves nothing."""

from typing import cast
import typing


class Widget:
    def render(self):
        return 1


class Other:
    def paint(self):
        return 2


def f(raw):
    cast(Widget, raw).render()
    cast("Widget", raw).render()
    typing.cast(Widget, raw).render()
    cast(Other, raw).paint()


def g(raw):
    not_cast(Widget, raw).render()


def not_cast(a, b):
    return a
