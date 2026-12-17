import { timingSafeEqual as nodeTimingSafeEqual } from 'node:crypto';
import { OPENAPI_YAML } from './openapiSpec.mjs';
import { lintGs1DppLink, validateEudrGeoJson, validateXrechnungXml } from './validators.mjs';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-RapidAPI-Proxy-Secret, Authorization',
};

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
    },
  });
}

async function verifySecretTimingSafe(provided, expected) {
  const cleanProvided = String(provided || '').trim();
  const cleanExpected = String(expected || '').trim();
  if (!cleanProvided || !cleanExpected) {
    return false;
  }
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(cleanProvided)),
    crypto.subtle.digest('SHA-256', encoder.encode(cleanExpected)),
  ]);
  if (typeof crypto.subtle.timingSafeEqual === 'function') {
    return crypto.subtle.timingSafeEqual(providedHash, expectedHash);
  }
  return nodeTimingSafeEqual(new Uint8Array(providedHash), new Uint8Array(expectedHash));
}

async function isAuthorized(request, env) {
  const configuredSecret = String(env?.RAPIDAPI_PROXY_SECRET || '').trim();
  if (configuredSecret) {
    const provided = request.headers.get('X-RapidAPI-Proxy-Secret') || '';
    return verifySecretTimingSafe(provided, configuredSecret);
  }
  return String(env?.ALLOW_UNAUTHENTICATED_DEMO || 'false').trim().toLowerCase() === 'true';
}

async function readBoundedJsonBody(request, maxBytes = 262144) {
  const lenHeader = Number(request.headers.get('Content-Length') || 0);
  if (lenHeader > maxBytes) {
    throw new Error(`Request JSON body exceeds ${maxBytes} byte limit.`);
  }
  const raw = await request.text();
  if (raw.length > maxBytes) {
    throw new Error(`Request JSON body exceeds ${maxBytes} byte limit.`);
  }
  if (!raw.trim()) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object.');
  }
  return parsed;
}

export function createHandler() {
  return {
    async fetch(request, env = {}, _ctx = undefined) {
      const url = new URL(request.url);
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      console.log(JSON.stringify({ message: 'eu_trade_preflight_request', method: request.method, path: url.pathname }));

      try {
        if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
          return jsonResponse({
            ok: true,
            service: 'eu-trade-preflight-api',
            version: '1.0.0',
            endpoints: [
              'GET /health',
              'GET /openapi.yaml',
              'POST /v1/xrechnung/validate',
              'POST /v1/eudr/geojson-check',
              'POST /v1/dpp/gs1-link-lint',
            ],
          });
        }

        if (request.method === 'GET' && url.pathname === '/openapi.yaml') {
          return new Response(OPENAPI_YAML, {
            status: 200,
            headers: {
              'Content-Type': 'application/yaml; charset=utf-8',
              ...CORS_HEADERS,
            },
          });
        }

        if (!(await isAuthorized(request, env))) {
          return jsonResponse(
            {
              error: 'Unauthorized',
              detail: 'Missing or invalid X-RapidAPI-Proxy-Secret header.',
            },
            401
          );
        }

        if (request.method !== 'POST') {
          return jsonResponse({ error: 'Method Not Allowed' }, 405);
        }

        const body = await readBoundedJsonBody(request);
        if (url.pathname === '/v1/xrechnung/validate') {
          return jsonResponse(validateXrechnungXml(body));
        }
        if (url.pathname === '/v1/eudr/geojson-check') {
          return jsonResponse(validateEudrGeoJson(body));
        }
        if (url.pathname === '/v1/dpp/gs1-link-lint') {
          return jsonResponse(lintGs1DppLink(body));
        }

        return jsonResponse({ error: 'Not Found' }, 404);
      } catch (err) {
        return jsonResponse(
          {
            error: 'Bad Request',
            detail: err instanceof Error ? err.message : 'Request processing failed.',
          },
          400
        );
      }
    },
  };
}

export default createHandler();
