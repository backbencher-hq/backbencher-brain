export async function GET(req: Request) {
  return Response.json({ users: [] })
}

export async function POST(req: Request) {
  return Response.json({ ok: true })
}
