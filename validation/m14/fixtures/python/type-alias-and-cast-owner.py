"""R4-01: a module-level type ALIAS and `typing.cast` type receivers the same way an
annotation does. `OrderList = list[Order]` makes `for o in orders: o.ship()` a proven
Order receiver (annotation-element); `w = cast(Widget, raw)` makes `w.render()` a
Widget receiver (annotation). A project function named `cast` proves nothing."""

from typing import cast


class Widget:
    def render(self):
        return 1


OrderList = list[Widget]


def loop_alias(items: OrderList):
    for w in items:
        w.render()


def scalar_alias(v: Widget):
    v.render()


def use_cast(raw):
    w = cast(Widget, raw)
    w.render()
    z = cast("Widget", raw)
    z.render()
    bad = not_typing_cast(Widget, raw)
    bad.render()


def not_typing_cast(a, b):
    return a
