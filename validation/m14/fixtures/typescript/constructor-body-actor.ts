// Round-3 fixture (TS-A3-011) — a constructor body is the CONSTRUCTOR's, not the class's.
//
// `class A { constructor(){ this.init() } init(){} }` published `calls A -> init` (attributed to
// the CLASS) while `extractConstructor` publishes a `constructor` symbol and the JavaScript twin
// attributes the same body to `constructor` (`calls:constructor->init`, probe r3-js-ctor.ts). The
// relationship resolver had no arm for a `method_definition` named `constructor`, looked for a
// METHOD symbol of that name (none exists — the kind is Constructor), and fell back to the class.
//
// Contract: calls and references inside a constructor body are sourced from `constructor`, never
// from the class; method bodies keep their method source (the control).

class Service {
  init(): void {
    void 0;
  }
}

class Host {
  constructor(svc: Service) {
    this.setup();
    svc.init();
  }

  setup(): void {
    void 0;
  }

  run(): void {
    this.setup();
  }
}
