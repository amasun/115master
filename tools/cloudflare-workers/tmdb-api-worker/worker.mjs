const TMDB_ORIGIN = "https://api.themoviedb.org";

const ALLOWLIST = [
  { pattern: /^\/3\/search\/(?:movie|tv|multi)$/, edgeTtl: 3600 },
  { pattern: /^\/3\/(?:movie|tv)\/\d+$/, edgeTtl: 21600 },
  { pattern: /^\/3\/configuration$/, edgeTtl: 86400 },
];

function corsHeaders(extra = {}) {
  return new Headers({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Accept, Content-Type",
    "Access-Control-Max-Age": "86400",
    "X-Content-Type-Options": "nosniff",
    "X-TMDB-API-Proxy": "tmdb-api-worker",
    ...extra,
  });
}

function jsonReply(request, body, status, extra = {}) {
  const headers = corsHeaders({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extra,
  });
  return new Response(
    request.method === "HEAD" ? null : JSON.stringify(body),
    { status, headers },
  );
}

function isBearerToken(key) {
  return key.length > 40 || key.startsWith("eyJ");
}

function matchRoute(pathname) {
  for (const rule of ALLOWLIST) {
    if (rule.pattern.test(pathname)) return rule;
  }
  return null;
}

function buildCacheKey(url) {
  const entries = [...url.searchParams.entries()]
    .filter(([k]) => k !== "api_key")
    .sort(([aKey, aVal], [bKey, bVal]) =>
      aKey === bKey ? aVal.localeCompare(bVal) : aKey.localeCompare(bKey),
    );
  const canonical = new URL(`https://tmdb-api-cache.internal${url.pathname}`);
  for (const [k, v] of entries) {
    canonical.searchParams.append(k, v);
  }
  return new Request(canonical.toString(), { method: "GET" });
}

async function fetchUpstream(request, targetUrl, headers) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(targetUrl, {
        method: request.method,
        headers,
        redirect: "manual",
        cf: { cacheTtl: 0 },
      });
      if (attempt === 0 && [502, 503, 504].includes(res.status)) {
        await res.body?.cancel();
        continue;
      }
      return res;
    } catch (error) {
      if (attempt === 1) throw error;
    }
  }
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      return jsonReply(
        request,
        { status_code: 405, status_message: "Method Not Allowed" },
        405,
        { Allow: "GET, HEAD, OPTIONS" },
      );
    }

    const url = new URL(request.url);
    if (url.pathname === "/3/health") {
      return jsonReply(
        request,
        {
          ok: true,
          service: "tmdb-api-worker",
          configured: Boolean(env.TMDB_API_KEY?.trim()),
        },
        200,
      );
    }

    const matched = matchRoute(url.pathname);
    if (!matched) {
      return jsonReply(
        request,
        { status_code: 404, status_message: "Not Found" },
        404,
      );
    }

    const callerAuth = request.headers.get("Authorization")?.trim() || "";
    const callerQueryKey = url.searchParams.get("api_key")?.trim() || "";
    const hasCallerAuth = Boolean(callerAuth || callerQueryKey);
    const serverKey = env.TMDB_API_KEY?.trim() || "";

    if (!hasCallerAuth && !serverKey) {
      return jsonReply(
        request,
        { status_code: 503, status_message: "TMDB_API_KEY secret not configured" },
        503,
      );
    }

    const cache = caches.default;
    const cacheKey = request.method === "GET" ? buildCacheKey(url) : null;
    if (cacheKey) {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const hitHeaders = new Headers(cached.headers);
        hitHeaders.set("X-TMDB-API-Cache", "HIT");
        return new Response(cached.body, {
          status: cached.status,
          headers: hitHeaders,
        });
      }
    }

    const upstreamUrl = new URL(`${TMDB_ORIGIN}${url.pathname}${url.search}`);
    const upstreamHeaders = new Headers({
      Accept: "application/json",
    });

    if (hasCallerAuth) {
      if (callerAuth) {
        upstreamHeaders.set("Authorization", callerAuth);
      }
    } else if (isBearerToken(serverKey)) {
      upstreamHeaders.set("Authorization", `Bearer ${serverKey}`);
    } else {
      upstreamUrl.searchParams.set("api_key", serverKey);
    }

    let upstreamRes;
    try {
      upstreamRes = await fetchUpstream(request, upstreamUrl.toString(), upstreamHeaders);
    } catch (error) {
      console.warn("TMDB API fetch failed", error?.name, error?.message);
      return jsonReply(
        request,
        { status_code: 502, status_message: "TMDB API temporarily unavailable" },
        502,
      );
    }

    const resHeaders = corsHeaders({
      "Content-Type": upstreamRes.headers.get("Content-Type") || "application/json; charset=utf-8",
      "X-TMDB-API-Cache": "MISS",
    });

    if (upstreamRes.status === 200) {
      resHeaders.set("Cache-Control", `public, max-age=${matched.edgeTtl}`);
    } else {
      resHeaders.set("Cache-Control", "no-store");
      if (upstreamRes.headers.has("Retry-After")) {
        resHeaders.set("Retry-After", upstreamRes.headers.get("Retry-After"));
      }
    }

    const body = request.method === "HEAD" ? null : await upstreamRes.arrayBuffer();
    const response = new Response(body, {
      status: upstreamRes.status,
      headers: resHeaders,
    });

    if (
      cacheKey &&
      upstreamRes.status === 200 &&
      (resHeaders.get("Content-Type") || "").toLowerCase().includes("application/json")
    ) {
      const toCache = response.clone();
      ctx.waitUntil(cache.put(cacheKey, toCache));
    }

    return response;
  },
};
