"""Two shapes the ORACLE has to derive independently of the analyzer.

1. `cast(Payload, v)` and `TypeVar("T", bound=Payload)` name a type as an ARGUMENT — not an annotation,
   so the annotation walk cannot see them (PY-D44).
2. `active_history = property(lambda self: 1)` in an ORDINARY class is a member: the descriptor
   exclusion belongs to enum classes, where `_EnumDict` routes a descriptor to the method surface, and
   applying it everywhere turned sqlalchemy's two correct `contains` edges into unexplained rows.

Both were added because a mutant of the ORACLE survived without them: the fixture corpus had no shape
that could tell a working mirror from a disabled one.
"""
from typing import TypeVar, cast


class Payload:
    pass


class Plain:
    active_history = property(lambda self: 1)


def use_cast(v):
    return cast(Payload, v)


T = TypeVar("T", bound=Payload)
