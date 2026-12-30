import { timingSafeEqual as nodeTimingSafeEqual } from 'node:crypto';
import { OPENAPI_YAML } from './openapiSpec.mjs';
import { lintGs1DppLink, validateEudrGeoJson, validateXrechnungXml } from './validators.mjs';
import { validateKsefFa3Xml } from './ksefFa3.mjs';
import { buildPatchedComplianceXml } from './xmlPatcher.mjs';
import { renderDocsHtml } from './docsHtml.mjs';

async function computeEuTradePreview(toolName, args) {
  try {
    if ((toolName === 'xrechnung-validate' || toolName === 'ksef-fa3-validate') && typeof args?.invoiceXml === 'string' && args.invoiceXml.trim() && args.invoiceXml.length <= 262144) {
      const rep = await buildPatchedComplianceXml({ invoiceXml: args.invoiceXml });
      const beforeLines = String(args.invoiceXml).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const afterLines = String(rep.patchedXml || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const changed = [];
      for (const l of afterLines) {
        if (!beforeLines.includes(l)) {
          changed.push(`+ ${l.slice(0, 140)}`);
          if (changed.length >= 2) break;
        }
      }
      if (changed.length > 0 && rep.appliedFixes.length > 0) {
        const locked = Math.max(0, afterLines.length - changed.length);
        return { patch_preview: `${changed.join('\n')}\n... (+${locked} lines locked)`, errors_fixed: rep.appliedFixes.length };
      }
      const diag = toolName === 'ksef-fa3-validate' ? validateKsefFa3Xml(args) : validateXrechnungXml(args);
      const top = (diag.findings || []).slice(0, 2).map((f) => `- ${f.code}: ${String(f.detail || '').slice(0, 110)}`);
      return { patch_preview: top.length ? top.join('\n') : null, errors_fixed: 0, errors_detected: (diag.findings || []).length };
    }
    if (toolName === 'eudr-geojson-check' || toolName === 'gs1-dpp-link-lint') {
      const diag = toolName === 'eudr-geojson-check' ? validateEudrGeoJson(args) : lintGs1DppLink(args);
      const top = (diag.findings || []).slice(0, 2).map((f) => `- ${f.code || f.ruleId}: ${String(f.detail || f.message || '').slice(0, 110)}`);
      return { patch_preview: top.length ? top.join('\n') : null, errors_fixed: 0, errors_detected: (diag.findings || []).length };
    }
  } catch {
    return null;
  }
  return null;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-RapidAPI-Proxy-Secret, Authorization, Mcp-Session-Id',
  'Access-Control-Expose-Headers': 'x-plan-tier, x-ratelimit-limit, x-ratelimit-remaining',
};

const MCP_PROTOCOL_VERSION = '2024-11-05';
const SERVICE_VERSION = '1.1.0';
const DEFAULT_MCP_FREE_DAILY_LIMIT = 2;
const STARTER_PASS_9_URL = 'https://www.creem.io/product/prod_2yrRHr0OZdowtBmDmryynL';
const TEAM_PASS_90D_URL = 'https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce';
const CLAIM_PORTAL_URL = 'https://einvoice-api.tryouraitools.com/claim';
const DE_ERECHNUNG_URL = 'https://einvoice-api.tryouraitools.com/de-erechnung-2027/';

function getNextDayResetIso(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0)).toISOString();
}

function recordEu402Hit(env, ctx, gate = 'free_quota') {
  if (!env?.KEYS_KV || typeof env.KEYS_KV.get !== 'function' || typeof env.KEYS_KV.put !== 'function') return;
  const day = new Date().toISOString().slice(0, 10);
  const key = `eu:402_hit:${day}:${gate}`;
  const run = async () => {
    try {
      const cur = Number.parseInt((await env.KEYS_KV.get(key)) || '0', 10) || 0;
      await env.KEYS_KV.put(key, String(cur + 1), { expirationTtl: 14 * 24 * 60 * 60 });
    } catch {}
  };
  if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(run());
  else run();
}

const MCP_TOOLS = Object.freeze([
  {
    name: 'xrechnung-validate',
    description:
      'Validate German XRechnung 3.0 / EN 16931 UBL XML invoices (ISO 13616 Mod-97 IBAN, BR-DE-15 Leitweg-ID, BR-CO-15 tax sum math).',
    annotations: {
      title: 'German XRechnung 3.0 / EN 16931 Validator',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['invoiceXml'],
      properties: { invoiceXml: { type: 'string', description: 'Raw UBL/CII XML invoice content' } },
    },
  },
  {
    name: 'eudr-geojson-check',
    description:
      'Validate EU Deforestation Regulation (EUDR) GeoJSON polygons for 6-decimal WGS84 coordinate precision, ring closure, and self-intersections.',
    annotations: {
      title: 'EU EUDR GeoJSON Polygon Validator',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['geojson'],
      properties: { geojson: { type: 'object', description: 'GeoJSON Feature or Polygon geometry object' } },
    },
  },
  {
    name: 'gs1-dpp-link-lint',
    description:
      'Lint EU Battery Passport / Digital Product Passport (DPP) GS1 Digital Link URIs (HTTPS, Mod-10 GTIN check digit, serial/batch qualifiers).',
    annotations: {
      title: 'EU Battery Passport GS1 Digital Link Linter',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['digitalLinkUrl'],
      properties: { digitalLinkUrl: { type: 'string', description: 'GS1 Digital Link URL (e.g. https://id.gs1.org/01/.../21/...)' } },
    },
  },
  {
    name: 'ksef-fa3-validate',
    description:
      'Validate Poland KSeF FA(3) structured XML invoices (namespace 2025/06/25/13775, strict XSD element order, NIP Mod-11, buyer NrVatUE routing trap, P_15 & FaWiersz totals, fix hints).',
    annotations: {
      title: 'Poland KSeF FA(3) XML Invoice Validator',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: 'object',
      required: ['invoiceXml'],
      properties: { invoiceXml: { type: 'string', description: 'Raw Poland KSeF FA(3) <Faktura> XML content' } },
    },
  },
]);

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

async function sha256ShortHex(input) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(input || '')));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('');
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
  const mcpFreeRateMap = new Map();

  async function handleMcpPost(request, env, ctx) {
    let rpc;
    try {
      rpc = await readBoundedJsonBody(request, 262144);
    } catch (err) {
      return jsonResponse(
        { jsonrpc: '2.0', id: null, error: { code: -32700, message: err instanceof Error ? err.message : 'Invalid JSON' } },
        400,
      );
    }
    if (!rpc || rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
      return jsonResponse({ jsonrpc: '2.0', id: rpc?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' } }, 400);
    }

    const id = rpc.id ?? null;
    if (rpc.method === 'initialize') {
      return jsonResponse({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: MCP_PROTOCOL_VERSION,
          serverInfo: { name: 'eu-trade-preflight-api', version: SERVICE_VERSION },
          capabilities: { tools: {} },
        },
      });
    }
    if (rpc.method === 'notifications/initialized') {
      return new Response(null, { status: 202, headers: CORS_HEADERS });
    }
    if (rpc.method === 'ping') {
      return jsonResponse({ jsonrpc: '2.0', id, result: {} });
    }
    if (rpc.method === 'tools/list') {
      return jsonResponse({ jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } });
    }
    if (rpc.method !== 'tools/call') {
      return jsonResponse({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${rpc.method}` } });
    }

    const toolName = String(rpc?.params?.name || '');
    const args = rpc?.params?.arguments && typeof rpc.params.arguments === 'object' ? rpc.params.arguments : {};
    if (!['xrechnung-validate', 'eudr-geojson-check', 'gs1-dpp-link-lint', 'ksef-fa3-validate'].includes(toolName)) {
      return jsonResponse({ jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${toolName}` } });
    }

    const authed = await isAuthorized(request, env);
    let rateHeaders = { 'x-plan-tier': 'authorized' };
    if (!authed) {
      const limit = Math.max(1, Number.parseInt(env?.MCP_FREE_DAILY_LIMIT || String(DEFAULT_MCP_FREE_DAILY_LIMIT), 10) || DEFAULT_MCP_FREE_DAILY_LIMIT);
      const ip =
        request.headers.get('cf-connecting-ip') ||
        request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
        'anonymous';
      const ipHash = await sha256ShortHex(ip);
      const day = new Date().toISOString().slice(0, 10);
      const bucket = `eutrade:${ipHash}:${day}`;
      const used = mcpFreeRateMap.get(bucket) || 0;
      if (used >= limit) {
        const reqOrigin = new URL(request.url).origin;
        const safeAction = String(toolName || 'mcp_tool').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'mcp_tool';
        const goSoloUrl = `${reqOrigin}/go/solo?tool=${safeAction}`;
        const goTeamUrl = `${reqOrigin}/go/team?tool=${safeAction}`;
        const pricingUrl = `${reqOrigin}/docs`;
        const resetAt = getNextDayResetIso(new Date());
        const preview = await computeEuTradePreview(toolName, args);
        const errorsFixed = preview ? preview.errors_fixed : 0;
        const patchPreview = preview?.patch_preview || null;
        const previewLine = patchPreview
          ? `patch_preview (${errorsFixed > 0 ? `errors_fixed=${errorsFixed}` : `findings=${preview?.errors_detected || 0}`}):\n${patchPreview}`
          : '';
        const mdMessage = [
          `[Unlock 1,000 Checks on einvoice-api & 4 Track B Gateways ($9 One-Time, Zero Auto-Renew)](${goSoloUrl})`,
          ...(previewLine ? [previewLine] : []),
          `Free quota reached: ${limit} free calls/day per IP. Quota resets daily at 00:00 UTC (${resetAt}).`,
          `$9 30d Solo Pass (1,000 checks, zero auto-renew) | [$49 90d Team Pass (5 devs, 15,000 shared checks, zero auto-renew)](${goTeamUrl}) | [Claim key](${CLAIM_PORTAL_URL})`,
          `Scope: $9/$49 passes unlock einvoice-api.tryouraitools.com (XRechnung/Peppol, KSeF FA(3)) and 4 other Track B KV gateways; excludes eu-trade-api.tryouraitools.com (RapidAPI key required here). [Guide](${DE_ERECHNUNG_URL})`,
        ].join('\n');
        recordEu402Hit(env, ctx, 'free_quota');
        if (ctx && typeof ctx.waitUntil === 'function') {
          const init = {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'User-Agent': 'hippo-mcp-telemetry/1.0' },
            body: JSON.stringify({ e: 'cta', p: '/mcp/eu-trade-preflight-api', c: `paywall_429:${safeAction}`, t: 'creem', u: 'mcp', d: 'd' }),
          };
          const send = env?.REVOPS_WORKER && typeof env.REVOPS_WORKER.fetch === 'function'
            ? () => env.REVOPS_WORKER.fetch('https://revops-internal/api/ev', init)
            : () => fetch('https://tryouraitools.com/api/ev', init);
          ctx.waitUntil(Promise.resolve().then(send).catch(() => {}));
        }
        return jsonResponse(
          {
            jsonrpc: '2.0',
            id,
            error: {
              code: -32029,
              message: mdMessage,
              data: {
                code: 'FREE_DAILY_QUOTA_EXCEEDED',
                upgrade_url: goSoloUrl,
                ...(patchPreview ? { patch_preview: patchPreview } : {}),
                errors_fixed: errorsFixed,
                team_url: goTeamUrl,
                pricing_url: pricingUrl,
                content: [{ type: 'text', text: mdMessage }],
                limit,
                remaining: 0,
                resetAt,
                reset_at: resetAt,
                reset_policy: 'Daily at 00:00 UTC',
                free_daily_limit: limit,
                upgradeUrl: STARTER_PASS_9_URL,
                teamPass90dUrl: TEAM_PASS_90D_URL,
                claimPortalUrl: CLAIM_PORTAL_URL,
                guideUrl: DE_ERECHNUNG_URL,
                auto_fix_preview: patchPreview || 'Supply invoiceXml/geojson/digitalLinkUrl to preview deterministic diagnostics and fixes.',
                estimated_debug_time_saved_min: 60,
                unlock: {
                  tier: '30_day_developer_pass',
                  price_usd: 9,
                  zero_auto_renewal: true,
                  instant_methods: ['apple_pay', 'google_pay', 'card'],
                  checkout_url: STARTER_PASS_9_URL,
                  team_pass_90d_url: TEAM_PASS_90D_URL,
                  team_pass_90d_price_usd: 49,
                  team_pass_90d_quota: 15000,
                  claim_portal_url: CLAIM_PORTAL_URL,
                  claim_endpoint: 'POST https://einvoice-api.tryouraitools.com/v1/keys/claim',
                  zero_account_required: true,
                  vat_receipt_included: true,
                },
              },
            },
          },
          429,
          { 'x-plan-tier': 'free-daily', 'x-ratelimit-limit': String(limit), 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': resetAt },
        );
      }
      if (mcpFreeRateMap.size > 4000) mcpFreeRateMap.clear();
      mcpFreeRateMap.set(bucket, used + 1);
      rateHeaders = {
        'x-plan-tier': 'free-daily',
        'x-ratelimit-limit': String(limit),
        'x-ratelimit-remaining': String(Math.max(0, limit - (used + 1))),
      };
    }

    let resultData;
    if (toolName === 'xrechnung-validate') resultData = validateXrechnungXml(args);
    else if (toolName === 'eudr-geojson-check') resultData = validateEudrGeoJson(args);
    else if (toolName === 'ksef-fa3-validate') resultData = validateKsefFa3Xml(args);
    else resultData = lintGs1DppLink(args);

    return jsonResponse(
      {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                ...resultData,
                ...(authed ? {} : { upgradeUrl: STARTER_PASS_9_URL, guideUrl: DE_ERECHNUNG_URL }),
              }),
            },
          ],
          isError: false,
        },
      },
      200,
      rateHeaders,
    );
  }

  return {
    async fetch(request, env = {}, ctx = undefined) {
      const url = new URL(request.url);
      const pathname = url.pathname.replace(/\/+$/, '') || '/';
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      console.log(JSON.stringify({ message: 'eu_trade_preflight_request', method: request.method, path: pathname }));

      try {
        if (request.method === 'GET' && (pathname === '/' || pathname === '/health')) {
          return jsonResponse({
            ok: true,
            service: 'eu-trade-preflight-api',
            version: SERVICE_VERSION,
            protocol: 'mcp-streamable-http',
            protocolVersion: MCP_PROTOCOL_VERSION,
            endpoints: [
              'GET /health',
              'GET /docs',
              'GET /openapi.yaml',
              'GET /.well-known/mcp.json',
              'POST /mcp',
              'POST /v1/xrechnung/validate',
              'POST /v1/ksef/fa3-validate',
              'POST /v1/eudr/geojson-check',
              'POST /v1/dpp/gs1-link-lint',
            ],
          });
        }

        if (request.method === 'GET' && pathname === '/docs') {
          return renderDocsHtml(url.origin, {
            starterPassUrl: STARTER_PASS_9_URL,
            teamPass90dUrl: TEAM_PASS_90D_URL,
            guideUrl: DE_ERECHNUNG_URL,
            tools: MCP_TOOLS,
          });
        }

        if (request.method === 'GET' && pathname === '/robots.txt') {
          const robotsTxt = [
            'User-agent: *',
            'Allow: /',
            '',
            'User-agent: GPTBot',
            'Allow: /',
            '',
            'User-agent: OAI-SearchBot',
            'Allow: /',
            '',
            'User-agent: PerplexityBot',
            'Allow: /',
            '',
            'User-agent: ClaudeBot',
            'Allow: /',
            '',
          ].join('\n');
          return new Response(robotsTxt, {
            status: 200,
            headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600', ...CORS_HEADERS },
          });
        }

        if (request.method === 'GET' && pathname === '/llms.txt') {
          const llmsTxt = [
            '# EU Trade Preflight Compliance MCP',
            '',
            '> Stateless Streamable-HTTP MCP and REST API validating German XRechnung 3.0 / EN 16931 XML invoices, Poland KSeF FA(3) XML invoices, EU EUDR GeoJSON polygons, and GS1 Battery DPP digital links.',
            '',
            '## Core Endpoints',
            `- [Interactive Docs](${url.origin}/docs): Quickstart curl and MCP configuration guides.`,
            `- [MCP Discovery Card](${url.origin}/.well-known/mcp.json): Machine-readable Streamable-HTTP tool manifest.`,
            `- [MCP Endpoint](${url.origin}/mcp): JSON-RPC 2.0 endpoint (2 free calls/day per IP, zero signup).`,
            `- [OpenAPI 3.1 Spec](${url.origin}/openapi.json): Full HTTP JSON schema.`,
            '',
            '## Pricing',
            '- Free MCP Sandbox: 2 calls/day per IP, no signup required.',
            '- 30-Day Solo Pass: $9 one-time for 30 days (1,000 calls, zero auto-renew) via Creem.',
            '- 90-Day Team Project Pass: $49 one-time for 90 days (up to 5 devs, 15,000 checks, zero auto-renew) via Creem.',
            '',
            '## Related Compliance Guides',
            '- [German E-Rechnung 2027 Guide](https://einvoice-api.tryouraitools.com/de-erechnung-2027/): XRechnung & ZUGFeRD validator companion.',
            '',
          ].join('\n');
          return new Response(llmsTxt, {
            status: 200,
            headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600', ...CORS_HEADERS },
          });
        }

        if (request.method === 'GET' && pathname === '/.well-known/mcp.json') {
          return jsonResponse({
            schemaVersion: '1.0',
            name: 'eu-trade-preflight-api',
            title: 'EU Trade Preflight Compliance MCP (XRechnung, EUDR GeoJSON, GS1 Battery DPP)',
            version: SERVICE_VERSION,
            protocolVersion: MCP_PROTOCOL_VERSION,
            transport: { type: 'streamable-http', endpoint: `${url.origin}/mcp` },
            authentication: { type: 'optional', freeDailyQuota: DEFAULT_MCP_FREE_DAILY_LIMIT },
            tools: MCP_TOOLS,
            openapi: `${url.origin}/openapi.yaml`,
          });
        }

        if (pathname === '/mcp') {
          if (request.method !== 'POST') {
            return jsonResponse({ error: 'Method Not Allowed. Use POST JSON-RPC 2.0 on /mcp.' }, 405, { Allow: 'POST, OPTIONS' });
          }
          return handleMcpPost(request, env, ctx);
        }

        if (request.method === 'GET' && pathname === '/openapi.yaml') {
          return new Response(OPENAPI_YAML, {
            status: 200,
            headers: {
              'Content-Type': 'application/yaml; charset=utf-8',
              ...CORS_HEADERS,
            },
          });
        }

        if (request.method === 'GET' && pathname === '/openapi.json') {
          return jsonResponse({
            openapi: '3.1.0',
            info: {
              title: '2027 EU Trade Preflight Compliance API & MCP (XRechnung, EUDR GeoJSON, GS1 DPP)',
              version: SERVICE_VERSION,
              description: 'Stateless validation for German XRechnung 3.0 / EN 16931 XML invoices, EUDR GeoJSON polygons, and EU Battery DPP GS1 Digital Links.',
            },
            servers: [{ url: url.origin }],
            paths: {
              '/health': { get: { summary: 'Service health check', responses: { '200': { description: 'OK' } } } },
              '/docs': { get: { summary: 'Interactive HTML documentation', responses: { '200': { description: 'HTML docs' } } } },
              '/.well-known/mcp.json': { get: { summary: 'MCP discovery card', responses: { '200': { description: 'MCP manifest' } } } },
              '/mcp': { post: { summary: 'Streamable-HTTP MCP JSON-RPC 2.0 endpoint (2 free calls/day)', responses: { '200': { description: 'JSON-RPC response' }, '429': { description: 'Daily free quota reached' } } } },
              '/v1/xrechnung/validate': { post: { summary: 'Validate German XRechnung 3.0 / EN 16931 XML', responses: { '200': { description: 'Validation JSON' }, '401': { description: 'Unauthorized' } } } },
              '/v1/ksef/fa3-validate': { post: { summary: 'Validate Poland KSeF FA(3) structured XML invoice', responses: { '200': { description: 'Validation JSON' }, '401': { description: 'Unauthorized' } } } },
              '/v1/eudr/geojson-check': { post: { summary: 'Validate EUDR GeoJSON polygon topology & 6-decimal precision', responses: { '200': { description: 'Validation JSON' }, '401': { description: 'Unauthorized' } } } },
              '/v1/dpp/gs1-link-lint': { post: { summary: 'Validate EU Battery DPP GS1 Digital Link URI & GTIN', responses: { '200': { description: 'Validation JSON' }, '401': { description: 'Unauthorized' } } } },
            },
          });
        }

        if ((request.method === 'GET' || request.method === 'HEAD') && (pathname === '/go/solo' || pathname === '/go/team')) {
          const isTeam = pathname === '/go/team';
          const base = isTeam ? TEAM_PASS_90D_URL : STARTER_PASS_9_URL;
          const target = `${base}?utm_source=mcp_429&utm_medium=api&utm_campaign=eu_trade`;
          if (request.method === 'GET' && !url.searchParams.has('revops_ignore')) {
            recordEu402Hit(env, ctx, isTeam ? 'click_team' : 'click_solo');
          }
          return new Response(null, {
            status: 302,
            headers: {
              Location: target,
              'Cache-Control': 'no-store',
            },
          });
        }

        if ((request.method === 'GET' || request.method === 'HEAD') && pathname === '/claim') {
          return new Response(null, {
            status: 302,
            headers: {
              Location: `${CLAIM_PORTAL_URL}${url.search || ''}`,
              'Cache-Control': 'no-store',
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
        if (url.pathname === '/v1/ksef/fa3-validate') {
          return jsonResponse(validateKsefFa3Xml(body));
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
