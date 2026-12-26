const UPSTREAM_ORIGIN = 'https://auraalarm.onrender.com';
const TIMEOUT_MS = 60000;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, Accept, Origin, X-Requested-With, X-Device-Id',
  'Access-Control-Expose-Headers': 'Authorization',
  'Access-Control-Max-Age': '86400'
};

function isAllowedPath(pathname, method) {
  if (pathname === '/auraalarm.apk') {
    return method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
  }
  return pathname.startsWith('/api/') || pathname === '/api' || pathname.startsWith('/uploads/');
}

function jsonError(status, message, detail) {
  return new Response(
    JSON.stringify(detail ? { error: message, detail } : { error: message }),
    {
      status,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store'
      }
    }
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (!isAllowedPath(url.pathname, request.method)) {
      return jsonError(404, 'Not found');
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...CORS_HEADERS,
          'Cache-Control': 'no-store'
        }
      });
    }

    const upstreamUrl = `${UPSTREAM_ORIGIN}${url.pathname}${url.search}`;
    const headers = new Headers(request.headers);

    // Strip any client-supplied proxy trust headers so callers cannot spoof country
    headers.delete('x-proxy-secret');
    headers.delete('x-proxy-country');
    headers.delete('host');

    const cfCountry = String(request.cf?.country || '').trim().toUpperCase();
    const proxySecret = typeof env?.PROXY_COUNTRY_SECRET === 'string' ? env.PROXY_COUNTRY_SECRET.trim() : '';
    if (proxySecret && /^[A-Z]{2}$/.test(cfCountry) && cfCountry !== 'XX' && cfCountry !== 'T1') {
      headers.set('x-proxy-secret', proxySecret);
      headers.set('x-proxy-country', cfCountry);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
      const upstreamRes = await fetch(upstreamUrl, {
        method: request.method,
        headers,
        body: hasBody ? request.body : undefined,
        ...(hasBody ? { duplex: 'half' } : {}),
        redirect: 'manual',
        signal: controller.signal,
        cf: {
          cacheTtl: 0,
          cacheEverything: false
        }
      });

      const responseHeaders = new Headers(upstreamRes.headers);
      responseHeaders.set('Access-Control-Allow-Origin', '*');
      responseHeaders.set('Access-Control-Expose-Headers', 'Authorization');

      // Never cache API responses or private receipts
      const isApkDownload = url.pathname === '/auraalarm.apk';
      const isPublicPhoto =
        url.pathname.startsWith('/uploads/') &&
        !url.pathname.startsWith('/uploads/receipts/');

      if (isApkDownload) {
        responseHeaders.set('Content-Type', 'application/vnd.android.package-archive');
        responseHeaders.set('Content-Disposition', 'attachment; filename="auraalarm.apk"');
        responseHeaders.set('Cache-Control', 'no-cache');
      } else if (!isPublicPhoto) {
        responseHeaders.set('Cache-Control', 'no-store, private');
      }

      return new Response(request.method === 'HEAD' ? null : upstreamRes.body, {
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        headers: responseHeaders
      });
    } catch (err) {
      const isTimeout = err?.name === 'AbortError';
      return jsonError(
        isTimeout ? 504 : 502,
        isTimeout ? 'Upstream server timed out after 60 seconds' : 'Failed to reach upstream server',
        err?.message || String(err)
      );
    } finally {
      clearTimeout(timer);
    }
  }
};
