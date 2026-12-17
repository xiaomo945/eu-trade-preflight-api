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
  assert.equal(listRes.result.tools.length, 3);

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
