// TypeScript client issuing the requests the Flask app defines.
export async function loadPyUser(id: number) {
  return fetch(`/api/py/users/${id}`)
}

export async function createPyOrder() {
  return fetch("/api/py/orders", { method: "POST" })
}
