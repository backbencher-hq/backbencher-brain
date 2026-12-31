"""R6-A03: a local alias of a typed variable keeps its receiver type.
`y = x` where `x: Widget` makes `y` a Widget — the RHS names the same object, so
a single-binding alias (and a chain `z = y`) carries the source's type.
A rebinding makes the alias a maybe; an alias of an untyped name stays unowned."""


class Widget:
    def render(self):
        return 1


def chain(x: Widget):
    y = x
    y.render()
    z = y
    z.render()


def untyped(raw):
    y = raw
    y.render()


def rebound(x: Widget, other):
    y = x
    y.render()
    y = other
    y.render()
