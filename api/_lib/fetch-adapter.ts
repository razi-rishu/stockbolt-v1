/**
 * Runs a Vercel-style handler `(req, res)` on Cloudflare Pages Functions,
 * which speak the web Fetch API (Request in, Response out). 2026-12-22.
 *
 * The handlers in api/ stay exactly as they are, so the same code serves
 * Vercel and Cloudflare during the move and either can be switched back to.
 * Only what our handlers use is provided: req.method / headers / query /
 * body / raw-body iteration, and res.status / setHeader / json / send / end.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NodeHandler = (req: any, res: any) => unknown;
export interface HandlerModule {
  default: NodeHandler;
  /** `bodyParser: false` = the handler reads the raw bytes (webhook signatures). */
  config?: { api?: { bodyParser?: boolean } };
}

/** Vercel parses JSON and form bodies; anything else stays text. */
function parseBody(text: string, type: string): unknown {
  if (!text) return undefined;
  if (type.includes('application/json')) {
    try { return JSON.parse(text); } catch { return text; }
  }
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(text));
  return text;
}

export async function runNodeHandler(mod: HandlerModule, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const bytes = new Uint8Array(await request.arrayBuffer());
  const text = new TextDecoder().decode(bytes);
  const headers: Record<string, string> = {};
  request.headers.forEach((v, k) => { headers[k.toLowerCase()] = v; });

  const req = {
    method: request.method,
    url: url.pathname + url.search,
    headers,
    query: Object.fromEntries(url.searchParams),
    body: mod.config?.api?.bodyParser === false ? undefined : parseBody(text, headers['content-type'] ?? ''),
    // `for await (const chunk of req)` gives the raw body, as on Node.
    async *[Symbol.asyncIterator]() { if (bytes.length) yield Buffer.from(bytes); },
  };

  let status = 200;
  let body: BodyInit | null = null;
  let done = false;
  const out = new Headers();
  interface Res {
    status(code: number): Res;
    setHeader(name: string, value: string | string[]): Res;
    getHeader(name: string): string | undefined;
    json(value: unknown): Res;
    send(value?: unknown): Res;
    end(value?: unknown): Res;
  }
  // Like Node, only the first answer counts: later status/headers/body are ignored.
  const res: Res = {
    status(code) { if (!done) status = code; return res; },
    setHeader(name, value) {
      if (done) return res;
      out.delete(name);
      for (const v of Array.isArray(value) ? value : [value]) out.append(name, String(v));
      return res;
    },
    getHeader(name) { return out.get(name) ?? undefined; },
    json(value) {
      if (done) return res;
      if (!out.has('content-type')) out.set('content-type', 'application/json; charset=utf-8');
      return res.send(JSON.stringify(value));
    },
    send(value) {
      if (done) return res;
      if (value !== undefined && value !== null && typeof value !== 'string' && !(value instanceof Uint8Array)) return res.json(value);
      done = true;
      body = value === undefined || value === null ? null : (value as BodyInit);
      return res;
    },
    end(value) { return res.send(value); },
  };

  await mod.default(req, res);
  // 204 and 304 must not carry a body.
  return new Response(status === 204 || status === 304 ? null : body, { status, headers: out });
}
