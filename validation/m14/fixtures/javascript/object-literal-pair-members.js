// OBJECT-LITERAL FUNCTION-PROPERTY MEMBERS (JA-042, 2026-12-27).
//
// `const api = { fetchUser: async () => 1, save: function() {} }` writes an object-literal member in
// the PROPERTY form. The shorthand form (`{ run() {} }`) is a `method_definition` and was already
// published with ownerName = the literal's binding; the `pair` form was published as NOTHING, so
// `api.fetchUser()` / `api.save()` carried `owner: "api"` (JA-030) and then dead-ended because no
// symbol named `fetchUser`/`save` existed for the owner channel to bind to.
//
// Measured on the lodash corpus: 1,244 function-valued `pair` members; on a 3-call probe the two
// pair members stayed NULL while the shorthand member resolved. The pair member is now published as
// a Method owned by the literal's binding — the same identity the shorthand spelling uses — with
// `metadata.isObjectLiteralPair` to tell the form apart. A key that is not name-shaped (`'x-y'`) or a
// non-function value (`value: 42`) publishes nothing, and the computed-key rule is the same one the
// shorthand form uses.

const api = {
  fetchUser: async () => 1,
  save: function () { return 2; },
  run() { return 3; },
  value: 42,
  'x-y': () => 4,
};

api.fetchUser();
api.save();
api.run();
api.value;
