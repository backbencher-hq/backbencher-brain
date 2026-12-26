// DEFAULT-PARAMETER RECEIVER TYPING (JA-031, 2026-12-26).
//
// `function make(svc = new Service()) { svc.run() }` states the parameter's type exactly as
// `const svc = new Service()` does, but only variable_declarator / assignment_expression /
// field_definition receivers were recorded. The LEFT of an assignment_pattern (and of an
// object_assignment_pattern in a destructured default) is now typed with ownerEvidence "new".
// Negative control: a default that is NOT a direct `new` states no type and stays withdrawn.

class Service {
  run() { return 1; }
}

function make(svc = new Service()) {
  return svc.run();
}

function makeDestructured({ svc = new Service() } = {}) {
  return svc.run();
}

function makeIndirect(svc = createService()) {
  return svc.run();
}

function createService() {
  return new Service();
}

export { make, makeDestructured, makeIndirect };
