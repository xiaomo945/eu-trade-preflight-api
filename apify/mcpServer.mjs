import http from 'node:http';
import readline from 'node:readline';
import { executeTradePreflight } from '../src/validators.mjs';

export const MCP_TOOLS = [
  {
    name: 'xrechnung-validate',
    description: 'Validate German XRechnung / EN 16931 XML (UBL 2.1 or CII) for mandatory BT fields, Leitweg-ID, IBAN Mod-97 & tax math.',
    inputSchema: {
      type: 'object',
      properties: { invoiceXml: { type: 'string' } },
      required: ['invoiceXml'],
    },
  },
  {
    name: 'eudr-geojson-check',
    description: 'Audit EUDR TRACES NT GeoJSON polygons for closure, RFC 7946 right-hand winding rule, 2D self-intersection & >=6 decimal precision.',
    inputSchema: {
      type: 'object',
      properties: { geojson: { type: 'object' } },
      required: ['geojson'],
    },
  },
  {
    name: 'dpp-gs1-link-lint',
    description: 'Validate EU Battery DPP GS1 Digital Link HTTPS URI structure, AI (01) GTIN Mod-10 check digit & (21)/(10) qualifiers.',
    inputSchema: {
      type: 'object',
      properties: { digitalLinkUrl: { type: 'string' } },
      required: ['digitalLinkUrl'],
    },
  },
  {
    name: 'ksef-fa3-validate',
    description: 'Validate Poland KSeF FA(3) XML (namespace 2025/06/25/13775, strict XSD order, NIP Mod-11, buyer NrVatUE routing trap).',
    inputSchema: {
      type: 'object',
      properties: { invoiceXml: { type: 'string' } },
      required: ['invoiceXml'],
    },
  },
  {
    name: 'invoice-patch',
    description: 'Auto-patch XRechnung 3.0 / Poland KSeF FA(3) XML with input/output SHA-256 Technical Schema Conformance Report (not a legal/tax certificate).',
    inputSchema: {
      type: 'object',
      properties: { invoiceXml: { type: 'string' } },
      required: ['invoiceXml'],
    },
  },
];

export async function handleMcpJsonRpc(request, { ppeBilling = null } = {}) {
  if (!request || typeof request !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid JSON-RPC request' } };
  }
  const id = request.id ?? null;
  const method = request.method;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        serverInfo: { name: 'eu-trade-preflight-mcp', version: '1.0.0' },
        capabilities: { tools: {} },
      },
    };
  }
  if (method === 'notifications/initialized') return null;
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };

  if (method === 'tools/call') {
    const toolName = request.params?.name;
    const args = request.params?.arguments || {};
    if (!['xrechnung-validate', 'eudr-geojson-check', 'dpp-gs1-link-lint', 'ksef-fa3-validate', 'invoice-patch'].includes(toolName)) {
      return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown MCP tool: ${toolName}` } };
    }
    const res = await executeTradePreflight(args, { mode: toolName, ppeBilling });
    return {
      jsonrpc: '2.0',
      id,
      result: {
        content: [{ type: 'text', text: JSON.stringify(res, null, 2) }],
        isError: res.verdict === 'HALTED_BY_CHARGE_LIMIT',
      },
    };
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
}

export function startMcpStdioServer({ ppeBilling = null } = {}) {
  const rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const req = JSON.parse(trimmed);
      const res = await handleMcpJsonRpc(req, { ppeBilling });
      if (res) process.stdout.write(JSON.stringify(res) + '\n');
    } catch (err) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } }) + '\n');
    }
  });
  return rl;
}

export function createMcpHttpServer({ ppeBilling = null } = {}) {
  return http.createServer(async (req, res) => {
    if (req.method === 'GET' && (req.url === '/' || req.url === '/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, actor: 'eu-trade-preflight-mcp', mcpReady: true, tools: MCP_TOOLS.map((t) => t.name) }));
      return;
    }
    if (req.method === 'POST' && req.url?.startsWith('/mcp')) {
      const chunks = [];
      for await (const ch of req) chunks.push(ch);
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const rpcRes = await handleMcpJsonRpc(body, { ppeBilling });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(rpcRes ? JSON.stringify(rpcRes) : '');
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: err.message } }));
      }
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });
}
