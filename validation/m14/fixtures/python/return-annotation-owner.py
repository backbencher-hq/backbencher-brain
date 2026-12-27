"""REVIEW 2026-12-26 (round 2): a function's RETURN ANNOTATION is static evidence for the
type of whatever it returns — `w = make_widget(); w.render()` names Widget. Paired oracle
and fixture pin the evidence class `return-annotation`.
"""


class Widget:
    def render(self):
        return 1


def make_widget() -> Widget:
    return Widget()


def use():
    w = make_widget()
    return w.render()
