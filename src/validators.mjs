/**
 * Deterministic Stateless Validators for 2027 EU Trade Preflight API & MCP:
 *   1. German XRechnung / EN 16931 XML (partial UBL 2.1)
 *   2. EUDR TRACES NT GeoJSON Polygons (closure, right-hand winding, self-intersection, >=6 decimal precision)
 *   3. EU Battery DPP GS1 Digital Link + GTIN Mod-10 check digit
 */

function firstTagText(xml, tagNames) {
  for (const name of tagNames) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${escaped}\\b[^>]*>([^<]+)</(?:[A-Za-z0-9_-]+:)?${escaped}>`, 'i');
    const m = rx.exec(xml);
    if (m && m[1].trim()) return m[1].trim();
  }
  return null;
}

import { validateKsefFa3Xml } from './ksefFa3.mjs';
import { buildPatchedComplianceXml } from './xmlPatcher.mjs';

export function isValidIbanMod97(rawIban) {
  const s = String(rawIban || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  let digits = '';
  for (let i = 0; i < rearranged.length; i += 1) {
    const code = rearranged.charCodeAt(i);
    digits += code >= 65 && code <= 90 ? String(code - 55) : rearranged[i];
  }
  let rem = 0;
  for (let i = 0; i < digits.length; i += 1) {
    rem = (rem * 10 + Number(digits[i])) % 97;
  }
  return rem === 1;
}

// Only inspect the document element, never a nested Invoice.
function invoiceSyntax(xml) {
  const prolog = /^(?:\s|<\?[\s\S]*?\?>|<!--[\s\S]*?-->)+/;
  const root = /^<(?:[\w.-]+:)?([\w.-]+)(?=[\s/>])/.exec(xml.replace(prolog, ''))?.[1];
  if (root === 'Invoice') return 'UBL_2_1';
  return root === 'CrossIndustryInvoice' ? 'UN_CEFACT_CII' : 'UNKNOWN';
}

export function validateXrechnungXml({ invoiceXml = '' } = {}) {
  const xml = typeof invoiceXml === 'string' ? invoiceXml.trim() : '';
  const findings = [];

  if (!xml || xml.length > 262144) {
    return {
      valid: false,
      standard: 'EN 16931 / XRechnung 3.0',
      findings: [{ code: 'XR_EMPTY_OR_OVERSIZED_XML', severity: 'CRITICAL', detail: 'Provide non-empty invoiceXml under 256 KB.' }],
    };
  }

  const syntax = invoiceSyntax(xml);
  if (syntax !== 'UBL_2_1') {
    const cii = syntax === 'UN_CEFACT_CII';
    return {
      valid: false, evaluated: false, syntax,
      standard: 'EN 16931 / German XRechnung 3.0',
      findings: [{
        code: cii ? 'XR_CII_UNSUPPORTED' : 'XR_UNRECOGNIZED_ROOT_SCHEMA',
        severity: 'HIGH',
        detail: cii
          ? 'CII detected. No fields were checked. Use a CII-capable validator or export UBL 2.1 from the source system.'
          : 'Expected a UBL Invoice root. No fields were checked.',
      }],
    };
  }

  const customizationId = firstTagText(xml, ['CustomizationID']);
  const invoiceId = firstTagText(xml, ['ID']);
  const issueDate = firstTagText(xml, ['IssueDate', 'IssueDateTime']);
  const currency = firstTagText(xml, ['DocumentCurrencyCode', 'InvoiceCurrencyCode']);
  const buyerRef = firstTagText(xml, ['BuyerReference']);
  const taxExclRaw = firstTagText(xml, ['TaxExclusiveAmount', 'TaxBasisTotalAmount']);
  const taxAmtRaw = firstTagText(xml, ['TaxAmount', 'TaxTotalAmount']);
  const taxInclRaw = firstTagText(xml, ['TaxInclusiveAmount', 'GrandTotalAmount']);

  if (!customizationId || (!customizationId.toLowerCase().includes('en16931') && !customizationId.toLowerCase().includes('xrechnung'))) {
    findings.push({
      code: 'XR_BT24_MISSING_EN16931_PROFILE',
      severity: 'CRITICAL',
      detail: 'Missing or non-compliant BT-24 CustomizationID referencing urn:cen.eu:en16931 / xrechnung.',
    });
  }
  if (!invoiceId) {
    findings.push({ code: 'XR_BT1_MISSING_INVOICE_ID', severity: 'CRITICAL', detail: 'Missing BT-1 invoice identifier (<cbc:ID>).' });
  }
  if (!issueDate || !/^\d{4}-\d{2}-\d{2}/.test(issueDate)) {
    findings.push({ code: 'XR_BT2_INVALID_ISSUE_DATE', severity: 'HIGH', detail: 'Missing or non-ISO YYYY-MM-DD BT-2 IssueDate.' });
  }
  if (!currency || !/^[A-Z]{3}$/.test(currency)) {
    findings.push({ code: 'XR_BT5_INVALID_CURRENCY', severity: 'HIGH', detail: 'Missing 3-letter ISO-4217 BT-5 currency code (e.g. EUR).' });
  }
  if (!buyerRef) {
    findings.push({ code: 'XR_BT10_MISSING_BUYER_REFERENCE', severity: 'CRITICAL', detail: 'Missing BT-10 BuyerReference / Leitweg-ID required by XRechnung.' });
  }

  // IBAN extraction inside PayeeFinancialAccount / CreditorIBAN
  const ibanMatch = /<(?:[A-Za-z0-9_-]+:)?(?:PayeeFinancialAccount|PayeePartyCreditorFinancialAccount)[\s\S]*?<(?:[A-Za-z0-9_-]+:)?(?:ID|IBANID)[^>]*>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?(?:ID|IBANID)>/i.exec(xml);
  const iban = ibanMatch ? ibanMatch[1].trim() : null;
  if (iban && !isValidIbanMod97(iban)) {
    findings.push({
      code: 'XR_BT84_INVALID_IBAN_MOD97',
      severity: 'CRITICAL',
      detail: `Payee IBAN "${iban}" failed ISO 13616 Mod-97 checksum.`,
    });
  }

  const net = Number(taxExclRaw);
  const vat = Number(taxAmtRaw || 0);
  const gross = Number(taxInclRaw);
  // Number(null) is zero. Absent totals must not pass as a zero invoice.
  if ([taxExclRaw, taxAmtRaw, taxInclRaw].every(v =>
    v !== null && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(v) && Number.isFinite(Number(v)))) {
    if (Math.abs((net + vat) - gross) > 0.011) {
      findings.push({
        code: 'XR_BR_CO_15_TAX_SUM_MISMATCH',
        severity: 'CRITICAL',
        detail: `BT-109 (${net}) + BT-110 (${vat}) = ${(net + vat).toFixed(2)} does not match BT-112 (${gross}) within 0.01 tolerance.`,
      });
    }
  } else {
    findings.push({
      code: 'XR_MISSING_MONETARY_TOTALS',
      severity: 'HIGH',
      detail: 'Cannot check the sum. Supply numeric TaxExclusiveAmount, TaxAmount and TaxInclusiveAmount.',
    });
  }

  return {
    valid: findings.length === 0,
    standard: 'EN 16931 / German XRechnung 3.0',
    syntax, evaluated: true,
    extracted: { invoiceId, issueDate, currency, buyerRef, customizationId, ibanChecked: iban || null },
    findings,
  };
}

function countDecimals(num) {
  const s = String(num);
  const dotIdx = s.indexOf('.');
  if (dotIdx === -1) return 0;
  return s.slice(dotIdx + 1).replace(/e.*$/i, '').length;
}

function signedArea(ring) {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    area += x1 * y2 - x2 * y1;
  }
  return area / 2;
}

function orient(ax, ay, bx, by, cx, cy) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSeg(ax, ay, bx, by, px, py) {
  return (
    Math.min(ax, bx) - 1e-12 <= px &&
    px <= Math.max(ax, bx) + 1e-12 &&
    Math.min(ay, by) - 1e-12 <= py &&
    py <= Math.max(ay, by) + 1e-12
  );
}

function segmentsIntersect(a1, a2, b1, b2) {
  const [x1, y1] = a1;
  const [x2, y2] = a2;
  const [x3, y3] = b1;
  const [x4, y4] = b2;
  const o1 = orient(x1, y1, x2, y2, x3, y3);
  const o2 = orient(x1, y1, x2, y2, x4, y4);
  const o3 = orient(x3, y3, x4, y4, x1, y1);
  const o4 = orient(x3, y3, x4, y4, x2, y2);

  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    return true;
  }
  if (o1 === 0 && onSeg(x1, y1, x2, y2, x3, y3)) return true;
  if (o2 === 0 && onSeg(x1, y1, x2, y2, x4, y4)) return true;
  if (o3 === 0 && onSeg(x3, y3, x4, y4, x1, y1)) return true;
  if (o4 === 0 && onSeg(x3, y3, x4, y4, x2, y2)) return true;
  return false;
}

function ringHasSelfIntersection(ring) {
  const segCount = ring.length - 1;
  for (let i = 0; i < segCount; i += 1) {
    for (let j = i + 2; j < segCount; j += 1) {
      if (i === 0 && j === segCount - 1) continue; // adjacent across closing vertex
      if (segmentsIntersect(ring[i], ring[i + 1], ring[j], ring[j + 1])) return true;
    }
  }
  return false;
}

export function validateEudrGeoJson({ geojson = null } = {}) {
  const findings = [];
  if (!geojson || typeof geojson !== 'object') {
    return {
      valid: false,
      standard: 'EU EUDR TRACES NT WGS84 GeoJSON',
      polygonsChecked: 0,
      findings: [{ code: 'EUDR_INVALID_GEOJSON', severity: 'CRITICAL', detail: 'Provide a valid GeoJSON FeatureCollection, Feature, or Polygon.' }],
    };
  }

  const polygons = [];
  function collectGeom(geom) {
    if (!geom || typeof geom !== 'object') return;
    if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) polygons.push(geom.coordinates);
    else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      for (const poly of geom.coordinates) polygons.push(poly);
    }
  }

  if (geojson.type === 'FeatureCollection' && Array.isArray(geojson.features)) {
    for (const f of geojson.features) collectGeom(f?.geometry);
  } else if (geojson.type === 'Feature') {
    collectGeom(geojson.geometry);
  } else {
    collectGeom(geojson);
  }

  if (polygons.length === 0) {
    findings.push({
      code: 'EUDR_MISSING_POLYGON_GEOMETRY',
      severity: 'CRITICAL',
      detail: 'No Polygon or MultiPolygon coordinates found in GeoJSON payload.',
    });
  }

  polygons.forEach((rings, pIdx) => {
    rings.forEach((ring, rIdx) => {
      if (!Array.isArray(ring) || ring.length < 4) {
        findings.push({
          code: 'EUDR_INSUFFICIENT_VERTICES',
          severity: 'CRITICAL',
          detail: `Polygon #${pIdx + 1} ring #${rIdx + 1} must contain at least 4 coordinates.`,
        });
        return;
      }

      const first = ring[0];
      const last = ring[ring.length - 1];
      if (!Array.isArray(first) || !Array.isArray(last) || Math.abs(first[0] - last[0]) > 1e-9 || Math.abs(first[1] - last[1]) > 1e-9) {
        findings.push({
          code: 'EUDR_POLYGON_RING_NOT_CLOSED',
          severity: 'CRITICAL',
          detail: `Polygon #${pIdx + 1} ring #${rIdx + 1} first coordinate must equal last coordinate.`,
        });
      }

      let lowPrecisionReported = false;
      for (let vIdx = 0; vIdx < ring.length; vIdx += 1) {
        const pt = ring[vIdx];
        if (!Array.isArray(pt) || pt.length < 2 || !Number.isFinite(pt[0]) || !Number.isFinite(pt[1])) {
          findings.push({ code: 'EUDR_INVALID_COORDINATE', severity: 'CRITICAL', detail: `Invalid vertex at polygon #${pIdx + 1}.` });
          return;
        }
        const [lon, lat] = pt;
        if (lon < -180 || lon > 180 || lat < -90 || lat > 90) {
          findings.push({
            code: 'EUDR_OUT_OF_WGS84_BOUNDS',
            severity: 'CRITICAL',
            detail: `Coordinate [${lon}, ${lat}] violates WGS84 (-180..180, -90..90); check [lon, lat] order.`,
          });
          return;
        }
        if (!lowPrecisionReported && (countDecimals(lon) < 6 || countDecimals(lat) < 6)) {
          lowPrecisionReported = true;
          findings.push({
            code: 'EUDR_PRECISION_BELOW_6_DECIMALS',
            severity: 'CRITICAL',
            detail: `Polygon #${pIdx + 1} contains coordinate [${lon}, ${lat}] with < 6 decimal places (EU EUDR mandates >= 6 decimals).`,
          });
        }
      }

      const area = signedArea(ring);
      if (Math.abs(area) < 1e-16) {
        findings.push({
          code: 'EUDR_DEGENERATE_ZERO_AREA_POLYGON',
          severity: 'CRITICAL',
          detail: `Polygon #${pIdx + 1} has zero enclosed area.`,
        });
      } else if (rIdx === 0 && area < 0) {
        findings.push({
          code: 'EUDR_RIGHT_HAND_RULE_VIOLATION',
          severity: 'HIGH',
          detail: `Polygon #${pIdx + 1} exterior ring uses clockwise winding (RFC 7946 requires counter-clockwise positive signed area).`,
        });
      } else if (rIdx > 0 && area > 0) {
        findings.push({
          code: 'EUDR_HOLE_WINDING_VIOLATION',
          severity: 'HIGH',
          detail: `Polygon #${pIdx + 1} interior hole ring #${rIdx + 1} must use clockwise negative signed area.`,
        });
      }

      if (ringHasSelfIntersection(ring)) {
        findings.push({
          code: 'EUDR_POLYGON_SELF_INTERSECTION',
          severity: 'CRITICAL',
          detail: `Polygon #${pIdx + 1} ring #${rIdx + 1} contains crossing/self-intersecting segments rejected by TRACES NT.`,
        });
      }
    });
  });

  return {
    valid: findings.length === 0,
    standard: 'EU EUDR (Regulation (EU) 2023/1115) TRACES NT GeoJSON',
    polygonsChecked: polygons.length,
    findings,
  };
}

export function isValidGtinMod10(rawGtin) {
  const s = String(rawGtin || '').trim();
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(s)) return false;
  const digits = s.split('').map(Number);
  const check = digits.pop();
  let sum = 0;
  for (let idx = digits.length - 1, pos = 0; idx >= 0; idx -= 1, pos += 1) {
    sum += digits[idx] * (pos % 2 === 0 ? 3 : 1);
  }
  const expected = (10 - (sum % 10)) % 10;
  return check === expected;
}

export function lintGs1DppLink({ digitalLinkUrl = '' } = {}) {
  const raw = String(digitalLinkUrl || '').trim();
  const findings = [];
  if (!raw) {
    return {
      valid: false,
      standard: 'EU Battery Regulation DPP / GS1 Digital Link',
      findings: [{ code: 'DPP_EMPTY_URL', severity: 'CRITICAL', detail: 'Provide non-empty digitalLinkUrl.' }],
    };
  }

  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return {
      valid: false,
      standard: 'EU Battery Regulation DPP / GS1 Digital Link',
      findings: [{ code: 'DPP_MALFORMED_URI', severity: 'CRITICAL', detail: `Invalid URI syntax: "${raw}".` }],
    };
  }

  if (parsed.protocol !== 'https:') {
    findings.push({ code: 'DPP_HTTPS_REQUIRED', severity: 'CRITICAL', detail: 'GS1 Digital Link URI for Battery DPP must use HTTPS.' });
  }

  const segs = parsed.pathname.split('/').filter(Boolean);
  const aiMap = {};
  for (let i = 0; i + 1 < segs.length; i += 2) {
    aiMap[segs[i]] = decodeURIComponent(segs[i + 1]);
  }

  const gtin = aiMap['01'] || null;
  if (!gtin) {
    findings.push({ code: 'DPP_MISSING_AI01_GTIN', severity: 'CRITICAL', detail: 'URI path missing GS1 Application Identifier /01/<GTIN>.' });
  } else if (!isValidGtinMod10(gtin)) {
    findings.push({ code: 'DPP_INVALID_GTIN_CHECKDIGIT', severity: 'CRITICAL', detail: `GTIN "${gtin}" failed GS1 Mod-10 check digit.` });
  }

  if (!aiMap['21'] && !aiMap['10']) {
    findings.push({
      code: 'DPP_MISSING_SERIAL_OR_BATCH_QUALIFIER',
      severity: 'HIGH',
      detail: 'EU Battery DPP URIs should include /21/<serial> or /10/<batch> qualifier after /01/<gtin>.',
    });
  }

  return {
    valid: findings.length === 0,
    standard: 'EU Battery DPP GS1 Digital Link 1.x',
    parsedAis: aiMap,
    gtinValid: Boolean(gtin && isValidGtinMod10(gtin)),
    findings,
  };
}

export async function executeTradePreflight(payload = {}, { mode = 'batch_all', ppeBilling = null } = {}) {
  const findings = [];
  const summary = {};
  let errorCount = 0;
  let passedCount = 0;

  const checks = [];
  if ((mode === 'batch_all' || mode === 'xrechnung-validate') && payload.invoiceXml !== undefined) {
    checks.push(['xrechnung-validate', () => validateXrechnungXml({ invoiceXml: payload.invoiceXml })]);
  }
  if ((mode === 'batch_all' || mode === 'eudr-geojson-check') && payload.geojson !== undefined) {
    checks.push(['eudr-geojson-check', () => validateEudrGeoJson({ geojson: payload.geojson })]);
  }
  if ((mode === 'batch_all' || mode === 'dpp-gs1-link-lint') && payload.digitalLinkUrl !== undefined) {
    checks.push(['dpp-gs1-link-lint', async () => lintGs1DppLink({ digitalLinkUrl: payload.digitalLinkUrl })]);
  }
  if (mode === 'ksef-fa3-validate' && payload.invoiceXml !== undefined) {
    checks.push(['ksef-fa3-validate', async () => validateKsefFa3Xml({ invoiceXml: payload.invoiceXml })]);
  }
  if (mode === 'invoice-patch' && payload.invoiceXml !== undefined) {
    checks.push(['invoice-patch', async () => buildPatchedComplianceXml({ invoiceXml: payload.invoiceXml })]);
  }

  for (const [evName, fn] of checks) {
    const skipInvoiceCharge = evName === 'xrechnung-validate' &&
      (typeof payload.invoiceXml !== 'string' || payload.invoiceXml.trim().length > 262144 ||
       invoiceSyntax(payload.invoiceXml.trim()) !== 'UBL_2_1');
    if (ppeBilling && !skipInvoiceCharge) {
      const ch = await ppeBilling.charge(evName, 1);
      if (ch.eventChargeLimitReached) {
        return { mode, verdict: 'HALTED_BY_CHARGE_LIMIT', passedCount, errorCount, summary, findings };
      }
    }
    const res = await fn();
    summary[evName] = res;
    if (res.valid) passedCount += 1;
    else errorCount += res.findings.length;
    findings.push(...res.findings);
  }

  return {
    mode,
    verdict: errorCount > 0 ? 'VALIDATION_FAILED' : passedCount > 0 ? 'PASS' : 'NO_INPUT_PROVIDED',
    passedCount,
    errorCount,
    summary,
    findings,
    offlineProExportUrl: 'https://tryouraitools.com/kit/',
  };
}
