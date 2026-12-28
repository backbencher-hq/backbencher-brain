export async function GET({ params }: { params: { id: string } }) {
  return Response.json({ id: params.id })
}

export async function PATCH({ request }: { request: Request }) {
  return new Response(null, { status: 204 })
}
