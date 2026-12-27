"""REVIEW 2026-12-26 (round 2): a function's annotated CONTAINER return types the loop target —
`for w in widgets():` where `def widgets() -> list[Widget]:` binds `w` to Widget, the same static
fact `xs: list[Widget]` gives the loop over a parameter. Paired oracle and fixture pin the
`annotation-element` evidence class from the call-return side.
"""


class Widget:
    def render(self):
        return 1


class Other:
    def paint(self):
        return 2


def get_widgets() -> list[Widget]:
    return []


class Holder:
    def get(self) -> list[Other]:
        return []

    def run(self):
        for w in get_widgets():
            w.render()
        for o in self.get():
            o.paint()
