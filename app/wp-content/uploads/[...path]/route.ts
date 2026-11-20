export async function GET(_request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const target = `https://aaronwai.com/wp-content/uploads/${path.map(encodeURIComponent).join("/")}`;
  return Response.redirect(target, 302);
}
