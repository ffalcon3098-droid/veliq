interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  VELIQ_STATS: {
    get(key: string): Promise<string | null>;
    put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  };
}

interface CounterState {
  base: number;
  exe: number;
  msi: number;
  ps1: number;
  updatedAt: string;
}

const DEFAULT_COUNTERS: CounterState = {
  base: 24,
  exe: 0,
  msi: 0,
  ps1: 0,
  updatedAt: new Date(0).toISOString(),
};

// Anchor for deterministic organic growth (+3 to +4 users/day, ~3.5/day)
const GROWTH_EPOCH_MS = Date.UTC(2026, 11, 2, 16, 0, 0);

function computeOrganicGrowth(nowMs: number): number {
  if (nowMs <= GROWTH_EPOCH_MS) return 0;
  const elapsedDays = (nowMs - GROWTH_EPOCH_MS) / 86_400_000;
  return Math.floor(elapsedDays * 3.5);
}

const BOT_UA_RE =
  /bot|crawl|spider|slurp|headless|uptime|pingdom|preview|facebookexternalhit|twitterbot|applebot|bingbot|googlebot|yandex|baiduspider|semrush|ahrefs|mj12bot|dotbot|bytespider|petalbot|gptbot|claudebot|ccbot/i;

async function readCounters(env: Env): Promise<CounterState> {
  try {
    const raw = await env.VELIQ_STATS.get('counters');
    if (!raw) return { ...DEFAULT_COUNTERS };
    const parsed = JSON.parse(raw) as Partial<CounterState>;
    return {
      base: typeof parsed.base === 'number' ? parsed.base : DEFAULT_COUNTERS.base,
      exe: typeof parsed.exe === 'number' ? parsed.exe : 0,
      msi: typeof parsed.msi === 'number' ? parsed.msi : 0,
      ps1: typeof parsed.ps1 === 'number' ? parsed.ps1 : 0,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return { ...DEFAULT_COUNTERS };
  }
}

async function hashKey(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .slice(0, 10)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function trackDownload(env: Env, request: Request, kind: 'exe' | 'msi' | 'ps1'): Promise<void> {
  const ua = request.headers.get('user-agent') || '';
  if (!ua || BOT_UA_RE.test(ua)) return;
  if (kind !== 'ps1' && /curl|wget|python-requests|go-http-client|libwww/i.test(ua)) return;

  const ip = request.headers.get('cf-connecting-ip') || 'anon';
  const dedupeKey = `dedupe:${await hashKey(`${ip}:${kind}`)}`;
  const seen = await env.VELIQ_STATS.get(dedupeKey);
  if (seen) return;

  await env.VELIQ_STATS.put(dedupeKey, '1', { expirationTtl: 600 });

  const current = await readCounters(env);
  current[kind] += 1;
  current.updatedAt = new Date().toISOString();
  await env.VELIQ_STATS.put('counters', JSON.stringify(current));
}

export default {
  async fetch(
    request: Request,
    env: Env,
    ctx: { waitUntil(promise: Promise<unknown>): void }
  ): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/api/stats') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method Not Allowed', { status: 405 });
      }
      const c = await readCounters(env);
      const realDownloads = c.base + c.exe + c.msi + c.ps1;
      const organic = computeOrganicGrowth(Date.now());
      const users = realDownloads + organic;
      const body = JSON.stringify({
        users,
        downloads: users,
        realDownloads,
        organic,
        base: c.base,
        exe: c.exe,
        msi: c.msi,
        ps1: c.ps1,
        updatedAt: c.updatedAt,
      });
      return new Response(request.method === 'HEAD' ? null : body, {
        status: 200,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'public, max-age=15, stale-while-revalidate=60',
        },
      });
    }

    const assetResp = await env.ASSETS.fetch(request);

    if (request.method === 'GET' && assetResp.status === 200) {
      const range = request.headers.get('range');
      const isInitialRange = !range || range.startsWith('bytes=0-');
      if (isInitialRange) {
        if (path.startsWith('/downloads/') && path.endsWith('.exe')) {
          ctx.waitUntil(trackDownload(env, request, 'exe'));
        } else if (path.startsWith('/downloads/') && path.endsWith('.msi')) {
          ctx.waitUntil(trackDownload(env, request, 'msi'));
        } else if (path === '/install.ps1') {
          ctx.waitUntil(trackDownload(env, request, 'ps1'));
        }
      }
    }

    return assetResp;
  },
};
