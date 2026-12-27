export async function loadOrder(id: string) {
  const r = await fetch(`/api/orders/${id}`)
  return r.json()
}
