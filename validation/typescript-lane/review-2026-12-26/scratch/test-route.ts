import { normalizeRoutePath } from "../../../../src/ast/cross-language-bridges"
console.log(JSON.stringify([normalizeRoutePath("/api/users/5"), normalizeRoutePath("/api/users/{}"), normalizeRoutePath("/api/users/:id")]))
