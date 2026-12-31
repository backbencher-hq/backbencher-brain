"""R5-A01: an INDEXED receiver is typed by the container's annotation — `d["k"].render()`
where `d: dict[str, Widget]` takes the mapping VALUE type, `xs[0].render()` where
`xs: list[Widget]` the sequence ELEMENT type, and `self.cache["a"]` / `self.items[0]` from
an annotated self attribute (any method or class body). A nested subscript or an
unannotated container stays unowned; the container's own member access keeps no owner."""


class Widget:
    def render(self):
        return 1


class Holder:
    cache: dict[str, Widget]
    items: list[Widget]

    def __init__(self, d: dict[str, Widget]):
        self.store: dict[str, Widget] = {}
        self.d = d

    def go(self, d: dict[str, Widget], xs: list[Widget], plain):
        d["k"].render()
        xs[0].render()
        self.store["a"].render()
        self.cache["b"].render()
        self.items[0].render()
        plain["x"].render()
        label = d["k"].label
        return label
