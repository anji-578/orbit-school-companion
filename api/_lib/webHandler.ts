/**
 * Vercel Node functions expect the Web Standard `default: { fetch }` export.
 * Default `async function` exports are treated as legacy (req, res) and crash
 * when the body uses `Request#headers.get` / returns a Web `Response`.
 */
export function asWebHandler(
  handle: (request: Request) => Promise<Response> | Response,
): { fetch: (request: Request) => Promise<Response> | Response } {
  return { fetch: handle }
}
