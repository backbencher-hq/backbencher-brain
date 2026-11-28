// METHOD-PARAMETER RECEIVERS — the receiver's type is written in the method SIGNATURE.
//
// `void run(Api api) { api.load(); }` inside a CLASS publishes `calls Api.load`. The
// parameter type was read for top-level functions and NOT for methods, because a method's
// body follows a `method_signature` wrapper and the type reader was handed the wrapper
// instead of the `function_signature` inside it. Every method parameter in the language was
// therefore untyped: `api.load()` published a bare `load` with `receiverCause:
// receiverTypeUnknown` although `Api` is written four tokens away.
//
// The same signature is also where a GENERIC BOUND types a receiver: `run<T extends Api>(T t)`
// records `t`'s type as the parameter name `T`, and `T` is not a declaration — the bound is
// the type variable's static upper bound, so `t.load()` is `Api.load`.
class Api {
  int? size;
  void load() {}
}

class Other {
  void send(int x) {}
}

class Service {
  void run(Api api, Other other) {
    api.load();
    print(api.size);
    other.send(1);
  }

  void nullable(Api? api) {
    api?.load();
  }

  void genericBound<T extends Api>(T t) {
    t.load();
  }
}
