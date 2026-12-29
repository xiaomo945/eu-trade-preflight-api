import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import worker from '../src/worker.mjs';
import { lintGs1DppLink, validateEudrGeoJson, validateXrechnungXml } from '../src/validators.mjs';
import { handleMcpJsonRpc } from '../apify/mcpServer.mjs';
import { runTradePreflightActor } from '../apify/main.mjs';

test('XRechnung EN 16931 validates clean UBL invoice & catches invalid IBAN / tax mismatch', () => {
  const cleanXml = `<Invoice>
    <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
    <cbc:ID>INV-2027-001</cbc:ID>
    <cbc:IssueDate>2027-01-15</cbc:IssueDate>
    <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
    <cbc:BuyerReference>991-12345-12</cbc:BuyerReference>
    <cac:PaymentMeans><cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
    <cac:TaxTotal><cbc:TaxAmount>19.00</cbc:TaxAmount></cac:TaxTotal>
    <cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount>100.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount>119.00</cbc:TaxInclusiveAmount></cac:LegalMonetaryTotal>
  </Invoice>`;
  assert.equal(validateXrechnungXml({ invoiceXml: cleanXml }).valid, true);

  const badXml = cleanXml
    .replace('DE89370400440532013000', 'DE00370400440532013000')
    .replace('<cbc:TaxInclusiveAmount>119.00</cbc:TaxInclusiveAmount>', '<cbc:TaxInclusiveAmount>125.00</cbc:TaxInclusiveAmount>');
  const badRes = validateXrechnungXml({ invoiceXml: badXml });
  assert.equal(badRes.valid, false);
  const codes = new Set(badRes.findings.map((f) => f.code));
  assert.ok(codes.has('XR_BT84_INVALID_IBAN_MOD97'));
  assert.ok(codes.has('XR_BR_CO_15_TAX_SUM_MISMATCH'));
});

test('EUDR GeoJSON validator verifies clean polygon & catches bowtie self-intersection + low precision', () => {
  const ccwSquare = {
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [[[10.123456, 51.123456], [10.124456, 51.123456], [10.124456, 51.124456], [10.123456, 51.124456], [10.123456, 51.123456]]],
    },
  };
  assert.equal(validateEudrGeoJson({ geojson: ccwSquare }).valid, true);

  const bowtieLowPrec = {
    type: 'Polygon',
    coordinates: [[[10.12, 51.12], [10.13, 51.13], [10.13, 51.12], [10.12, 51.13], [10.12, 51.12]]],
  };
  const badRes = validateEudrGeoJson({ geojson: bowtieLowPrec });
  assert.equal(badRes.valid, false);
  const codes = new Set(badRes.findings.map((f) => f.code));
  assert.ok(codes.has('EUDR_PRECISION_BELOW_6_DECIMALS'));
  assert.ok(codes.has('EUDR_POLYGON_SELF_INTERSECTION'));
});

test('GS1 Digital Link Battery DPP validator verifies Mod-10 GTIN & flags corrupted check digit', () => {
  assert.equal(lintGs1DppLink({ digitalLinkUrl: 'https://id.gs1.org/01/04012345678901/21/BAT1' }).valid, true);
  const bad = lintGs1DppLink({ digitalLinkUrl: 'http://id.gs1.org/01/04012345678909' });
  const codes = new Set(bad.findings.map((f) => f.code));
  assert.ok(codes.has('DPP_HTTPS_REQUIRED'));
  assert.ok(codes.has('DPP_INVALID_GTIN_CHECKDIGIT'));
  assert.ok(codes.has('DPP_MISSING_SERIAL_OR_BATCH_QUALIFIER'));
});

test('Cloudflare Worker enforces fail-closed 401 auth and serves /health + /openapi.yaml + /v1/* endpoints', async () => {
  const health = await worker.fetch(new Request('https://api.example.com/health'), {});
  assert.equal(health.status, 200);

  const spec = await worker.fetch(new Request('https://api.example.com/openapi.yaml'), {});
  assert.equal(spec.status, 200);
  assert.ok((await spec.text()).includes('/v1/xrechnung/validate'));

  const noSecret = await worker.fetch(
    new Request('https://api.example.com/v1/dpp/gs1-link-lint', {
      method: 'POST',
      body: JSON.stringify({ digitalLinkUrl: 'https://id.gs1.org/01/04012345678901/21/B1' }),
    }),
    { RAPIDAPI_PROXY_SECRET: 'secret-123' }
  );
  assert.equal(noSecret.status, 401);

  const defaultClosed = await worker.fetch(
    new Request('https://api.example.com/v1/dpp/gs1-link-lint', {
      method: 'POST',
      body: JSON.stringify({ digitalLinkUrl: 'https://id.gs1.org/01/04012345678901/21/B1' }),
    }),
    {}
  );
  assert.equal(defaultClosed.status, 401);

  const authed = await worker.fetch(
    new Request('https://api.example.com/v1/dpp/gs1-link-lint', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-RapidAPI-Proxy-Secret': 'secret-123' },
      body: JSON.stringify({ digitalLinkUrl: 'https://id.gs1.org/01/04012345678901/21/B1' }),
    }),
    { RAPIDAPI_PROXY_SECRET: 'secret-123' }
  );
  assert.equal(authed.status, 200);
  assert.equal((await authed.json()).valid, true);
});

test('Apify MCP Actor #12 JSON-RPC & PPE charge limit halt operate accurately', async () => {
  const listRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, 5);
  const patchRes = await handleMcpJsonRpc({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: {
      name: 'invoice-patch',
      arguments: {
        invoiceXml: '<Faktura xmlns="http://crd.gov.pl/wzor/2023/06/29/12648/"><Naglowek><KodFormularza kodSystemowy="FA (2)" wersjaSchemy="1-0E">FA</KodFormularza><WariantFormularza>2</WariantFormularza><DataWytworzeniaFa>2026-04-15T10:30:00Z</DataWytworzeniaFa></Naglowek><Podmiot1><DaneIdentyfikacyjne><NIP>PL5260001246</NIP></DaneIdentyfikacyjne></Podmiot1><Podmiot2><DaneIdentyfikacyjne><NrVatUE>PL1234563218</NrVatUE></DaneIdentyfikacyjne></Podmiot2><Fa><KodWaluty>PLN</KodWaluty><P_1>2026-04-15</P_1><P_2>FV/1</P_2><P_15>100.00</P_15><Adnotacje/><RodzajFaktury>VAT</RodzajFaktury></Fa></Faktura>',
      },
    },
  });
  const patchPayload = JSON.parse(patchRes.result.content[0].text);
  assert.equal(patchPayload.verdict, 'PASS');
  assert.ok(patchPayload.summary['invoice-patch'].patchedXml.includes('2025/06/25/13775'));
  assert.ok(patchPayload.summary['invoice-patch'].technicalConformanceReport.disclaimer.includes('not a legal/tax certificate'));

  const tmpStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'trade-mcp-'));
  try {
    const mockSdk = {
      async init() {},
      async charge({ eventName }) {
        return { eventChargeLimitReached: eventName === 'xrechnung-validate' };
      },
      async pushData() {},
      async setValue() {},
      async exit() {},
    };
    const out = await runTradePreflightActor({
      input: { mode: 'batch_all', invoiceXml: '<Invoice></Invoice>', digitalLinkUrl: 'https://id.gs1.org/01/04012345678901/21/B1' },
      storageDir: tmpStorage,
      actorSdk: mockSdk,
    });
    assert.equal(out.ppeSummary.haltedByChargeLimit, true);
    assert.equal(out.results[0].verdict, 'HALTED_BY_CHARGE_LIMIT');
  } finally {
    fs.rmSync(tmpStorage, { recursive: true, force: true });
  }
});

test('POST /mcp supports anonymous initialize & tools/list (200) and 2/day in-memory free tools/call + 429 upgrade', async () => {
  const wk = await worker.fetch(new Request('https://eu-trade.example.com/.well-known/mcp.json'), {});
  assert.equal(wk.status, 200);
  const wkJson = await wk.json();
  assert.equal(wkJson.transport.endpoint, 'https://eu-trade.example.com/mcp');

  const initRes = await worker.fetch(
    new Request('https://eu-trade.example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }),
    }),
    { RAPIDAPI_PROXY_SECRET: 'strict-secret' },
  );
  assert.equal(initRes.status, 200);
  assert.equal((await initRes.json()).result.protocolVersion, '2024-11-05');

  const listRes = await worker.fetch(
    new Request('https://eu-trade.example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
    }),
    { RAPIDAPI_PROXY_SECRET: 'strict-secret' },
  );
  assert.equal(listRes.status, 200);
  assert.equal((await listRes.json()).result.tools.length, 4);

  const getMcp = await worker.fetch(new Request('https://eu-trade.example.com/mcp'), {});
  assert.equal(getMcp.status, 405);
  assert.equal(getMcp.headers.get('allow'), 'POST, OPTIONS');

  const validFa3 = `<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Naglowek><KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</KodFormularza><WariantFormularza>3</WariantFormularza><DataWytworzeniaFa>2026-04-15T10:30:00Z</DataWytworzeniaFa></Naglowek><Podmiot1><DaneIdentyfikacyjne><NIP>5260001246</NIP></DaneIdentyfikacyjne></Podmiot1><Podmiot2><DaneIdentyfikacyjne><NIP>1234563218</NIP></DaneIdentyfikacyjne></Podmiot2><Fa><KodWaluty>PLN</KodWaluty><P_1>2026-04-15</P_1><P_2>FV/1</P_2><P_13_1>100.00</P_13_1><P_14_1>23.00</P_14_1><P_15>123.00</P_15><Adnotacje/><RodzajFaktury>VAT</RodzajFaktury><FaWiersz><P_11>100.00</P_11></FaWiersz></Fa></Faktura>`;
  const ksefRes = await worker.fetch(
    new Request('https://eu-trade.example.com/v1/ksef/fa3-validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-RapidAPI-Proxy-Secret': 'strict-secret' },
      body: JSON.stringify({ invoiceXml: validFa3 }),
    }),
    { RAPIDAPI_PROXY_SECRET: 'strict-secret' },
  );
  assert.equal(ksefRes.status, 200);
  assert.equal((await ksefRes.json()).valid, true);

  // Free anonymous tool call succeeds up to MCP_FREE_DAILY_LIMIT (1), then 429 pointing to $9 Starter Pass
  const call1 = await worker.fetch(
    new Request('https://eu-trade.example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.44' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'gs1-dpp-link-lint', arguments: { digitalLinkUrl: 'https://id.gs1.org/01/04012345678901/21/B1' } },
      }),
    }),
    { RAPIDAPI_PROXY_SECRET: 'strict-secret', MCP_FREE_DAILY_LIMIT: '1' },
  );
  assert.equal(call1.status, 200);
  assert.equal(call1.headers.get('x-ratelimit-remaining'), '0');

  const call2 = await worker.fetch(
    new Request('https://eu-trade.example.com/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.44' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'gs1-dpp-link-lint', arguments: { digitalLinkUrl: 'https://id.gs1.org/01/04012345678901/21/B1' } },
      }),
    }),
    { RAPIDAPI_PROXY_SECRET: 'strict-secret', MCP_FREE_DAILY_LIMIT: '1' },
  );
  assert.equal(call2.status, 429);
  const c2Json = await call2.json();
  assert.ok(String(c2Json.error.data.upgradeUrl).includes('prod_2yrRHr0OZdowtBmDmryynL'));

  const claimRes = await worker.fetch(
    new Request('https://eu-trade.example.com/claim?checkout_id=ch_test123', { method: 'GET' }),
    { RAPIDAPI_PROXY_SECRET: 'strict-secret' },
  );
  assert.equal(claimRes.status, 302);
  assert.equal(claimRes.headers.get('location'), 'https://einvoice-api.tryouraitools.com/claim?checkout_id=ch_test123');
});
