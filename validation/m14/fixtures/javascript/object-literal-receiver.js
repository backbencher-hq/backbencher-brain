// OBJECT-LITERAL RECEIVER TYPING (JA-030, 2026-12-26).
//
// `const api = { fetchUser(){}, save(){ return this.fetchUser() } }; api.save()` — the analyzer
// now types an identifier bound to an object literal with ownerEvidence "object-literal"
// (members carry ownerName = api). The store's owner channel resolves `api.save()` to the
// member because the owner owns members. Negative: the same name declared twice is ambiguous
// and must stay NULL.

const api = {
  fetchUser() { return 1; },
  save() { return this.fetchUser(); },
};

api.save();
const x = api.fetchUser();
export { api };
