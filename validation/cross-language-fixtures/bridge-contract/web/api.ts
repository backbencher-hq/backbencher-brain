export async function loadUser(id: string) {
  const r = await fetch(`/api/users/${id}`)
  return r.json()
}

export const handler = (app: any) => {
  app.get('/api/users/:id', (req: any, res: any) => { res.json({}) })
}
