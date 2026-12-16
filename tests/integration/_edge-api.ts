/**
 * Runs the public API (supabase/functions/api, a Deno file) inside the test
 * process, against the local test database. The file itself is used unchanged:
 * only its npm: import and the two Deno calls it makes are supplied from here.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import ts from 'typescript';

export type EdgeApi = (path: string, init?: { key?: string; method?: string; body?: unknown; raw?: string }) =>
  Promise<{ status: number; headers: Headers; json: any }>;   // eslint-disable-line @typescript-eslint/no-explicit-any

export function loadEdgeApi(url: string, serviceKey: string): EdgeApi {
  const source = readFileSync(resolve(__dirname, '../../supabase/functions/api/index.ts'), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } })
    .outputText.replace(/^import .*npm:@supabase\/supabase-js@[^\n]*$/m, '').replace(/^export \{\};?$/m, '');
  let handler: ((req: Request) => Promise<Response>) | null = null;
  const env: Record<string, string> = { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: serviceKey };
  const deno = { env: { get: (k: string) => env[k] }, serve: (h: (req: Request) => Promise<Response>) => { handler = h; } };
  new Function('createClient', 'Deno', js)(createClient, deno);
  if (!handler) throw new Error('The API file did not call Deno.serve');
  const serve = handler as (req: Request) => Promise<Response>;

  return async (path, init = {}) => {
    const body = init.raw ?? (init.body === undefined ? undefined : JSON.stringify(init.body));
    const res = await serve(new Request(`http://edge.test/api${path}`, {
      method: init.method ?? (body === undefined ? 'GET' : 'POST'),
      headers: { ...(init.key ? { Authorization: `Bearer ${init.key}` } : {}), 'Content-Type': 'application/json' },
      body,
    }));
    const text = await res.text();
    return { status: res.status, headers: res.headers, json: text ? JSON.parse(text) : null };
  };
}
