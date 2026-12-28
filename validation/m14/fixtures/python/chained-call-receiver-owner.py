"""R4-03: a CHAINED call receiver is typed by the callee's written return annotation.
`Svc.create().send()` names `send` on the Payload that `create()` returns, and
`make_payload().send()` the same way from a module function. A chain whose callee has
no return annotation (`x.foo().send()`, `unknown_factory().send()`) stays unowned."""


class Payload:
    def send(self):
        return 1


def make_payload() -> Payload:
    return Payload()


class Svc:
    @classmethod
    def create(cls) -> Payload:
        return Payload()

    def run(self):
        return make_payload().send()


def run2():
    return Svc.create().send()


def run3(x):
    return x.foo().send()


def run4():
    return unknown_factory().send()
