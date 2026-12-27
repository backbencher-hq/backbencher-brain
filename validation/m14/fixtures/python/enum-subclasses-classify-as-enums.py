# fixture: python/enum-subclasses-classify-as-enums
# `IntEnum`/`StrEnum`/`Flag`/`IntFlag` bases are enum declarations, not plain classes:
# the class kind is `enum` and its constant assignments are `enum_member`, exactly as
# for the bare `Enum` base. Before this rule only the exact leaf `Enum` set `isEnum`.
from enum import Enum, IntEnum, StrEnum, Flag, IntFlag


class Plain(Enum):
    A = 1


class Status(IntEnum):
    OK = 200
    FAIL = 500


class Mode(StrEnum):
    FAST = "fast"


class Perm(Flag):
    R = 1
    W = 2
    RW = R | W


class Bits(IntFlag):
    X = 1
