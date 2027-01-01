"""R6-A02: a class that ANNOTATES a name in its body and ALSO lists it in `__slots__`
declares that member at TWO sites — the class-member contract publishes per-site (by name
and line), so the slot string gets its own `property` member and the oracle derives
`contains` for it too. The earlier name-dedupe suppressed the slot row, leaving 20
`contains` rows MISSING on sqlalchemy (`ColumnProperty -> _mapped_by_synonym @L141`)."""


class AttrImpl:
    key: str
    __slots__ = ("key", "callable_", "dispatch")

    def __init__(self):
        self.dispatch = None
