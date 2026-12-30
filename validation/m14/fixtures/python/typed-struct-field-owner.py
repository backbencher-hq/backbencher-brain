"""R5-A02: a `NamedTuple` / `TypedDict` field carries its declared type through the member.
`nt.w.render()` where `class NT(NamedTuple): w: Widget` and `td["w"].render()` where
`class TD(TypedDict): w: Widget` both bind the receiver to Widget (`field` evidence).
A PLAIN class's class-body annotation stays refused — the pinned negative (PY-R2-10):
a bare class-body annotation is only a type-checker hint at runtime."""

from typing import NamedTuple, TypedDict


class Widget:
    def render(self):
        return 1


class NT(NamedTuple):
    w: Widget


class TD(TypedDict):
    w: Widget


class Plain:
    w: Widget

    def go(self):
        return self.w.render()


def use(nt: NT, td: TD, plain: Plain):
    nt.w.render()
    td["w"].render()
    plain.w.render()
