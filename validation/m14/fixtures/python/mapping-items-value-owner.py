"""R7-A03: `for k, v in d.items():` where `d: dict[str, Widget]` binds `v` to the mapping's
VALUE type (Widget) — python's own typing rule is that `.items()` yields (key, value)
pairs. The value target is the LATER of the two identifiers in source order. The KEY
target is not typed (its type is the annotation's first argument, usually `str`), and an
unannotated mapping stays unowned."""


class Widget:
    def render(self):
        return 1


class Holder:
    def __init__(self, d: dict[str, Widget]):
        self.cache: dict[str, Widget] = d

    def go(self, d: dict[str, Widget]):
        for k, v in d.items():
            v.render()
        for k2, v2 in self.cache.items():
            v2.render()
        for k3, v3 in {}.items():
            v3.render()
        for k4 in d:
            k4.render()
