/**
 * Deterministic Poland KSeF FA(3) XML Invoice Validator (zero dependencies, stateless, synthetic-data friendly).
 * Official logical structure namespace: http://crd.gov.pl/wzor/2025/06/25/13775/
 *
 * Checks:
 *   1. Size & root <Faktura> + official FA(3) namespace check
 *   2. Strict top-level element sequence:
 *      Naglowek -> Podmiot1 -> Podmiot2 -> [Podmiot3] -> [PodmiotUpowazniony] -> Fa -> [Stopka] -> [Zalacznik]
 *   3. <Naglowek>: KodFormularza="FA" (kodSystemowy="FA (3)"), WariantFormularza="3", DataWytworzeniaFa UTC ISO-8601
 *   4. <Podmiot1> (Seller) & <Podmiot2> (Buyer): 10-digit NIP format (no PL prefix or dashes) + Mod-11 checksum
 *      + Buyer routing trap detection (10-digit Polish NIP mistakenly placed inside NrVatUE instead of NIP)
 *   5. <Fa>: KodWaluty (ISO-4217), P_1 (YYYY-MM-DD), P_2 (invoice number 1..256), P_15 (total due),
 *      Adnotacje, RodzajFaktury (VAT/KOR/ZAL/ROZ/UPR/KOR_ZAL/KOR_ROZ)
 *   6. <FaWiersz> net sum cross-check vs P_13_1 + P_14_1 = P_15 when present
 */

export const KSEF_FA3_NAMESPACE = 'http://crd.gov.pl/wzor/2025/06/25/13775/';
const ALLOWED_INVOICE_TYPES = new Set(['VAT', 'KOR', 'ZAL', 'ROZ', 'UPR', 'KOR_ZAL', 'KOR_ROZ']);
const TOP_LEVEL_ORDER = [
  'Naglowek',
  'Podmiot1',
  'Podmiot2',
  'Podmiot3',
  'PodmiotUpowazniony',
  'Fa',
  'Stopka',
  'Zalacznik',
];

function stripXmlComments(xml) {
  return String(xml || '').replace(/<!--[\s\S]*?-->/g, '');
}

function getBlock(xml, tagName) {
  const rx = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b[^>]*>([\\s\\S]*?)</(?:[A-Za-z0-9_-]+:)?${tagName}>`, 'i');
  const m = rx.exec(xml);
  return m ? { full: m[0], inner: m[1], index: m.index } : null;
}

function firstTagText(xml, tagName) {
  const rx = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b[^>]*>([^<]+)</(?:[A-Za-z0-9_-]+:)?${tagName}>`, 'i');
  const m = rx.exec(xml);
  return m && m[1].trim() ? m[1].trim() : null;
}

function getOpenTagAttr(xml, tagName, attrName) {
  const openRx = new RegExp(`<(?:[A-Za-z0-9_-]+:)?${tagName}\\b([^>]*)>`, 'i');
  const openMatch = openRx.exec(xml);
  if (!openMatch) return null;
  const attrRx = new RegExp(`\\b${attrName}\\s*=\\s*["']([^"']*)["']`, 'i');
  const attrMatch = attrRx.exec(openMatch[1]);
  return attrMatch ? attrMatch[1].trim() : null;
}

export function isValidPolishNipMod11(rawNip) {
  const s = String(rawNip || '').trim();
  if (!/^\d{10}$/.test(s)) return false;
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(s[i]) * weights[i];
  }
  const control = sum % 11;
  if (control === 10) return false;
  return control === Number(s[9]);
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function validateKsefFa3Xml({ invoiceXml = '' } = {}) {
  const raw = String(invoiceXml || '').trim();
  const findings = [];

  if (!raw || raw.length > 262144) {
    return {
      ok: false,
      valid: false,
      standard: 'Poland KSeF FA(3)',
      namespace: KSEF_FA3_NAMESPACE,
      extracted: {},
      findings: [
        {
          code: 'KSEF_EMPTY_OR_OVERSIZED_XML',
          severity: 'CRITICAL',
          citation: 'MF FA(3) XSD',
          detail: 'Provide non-empty invoiceXml under 256 KB.',
          fixHint: 'Submit UTF-8 KSeF FA(3) XML document with root <Faktura>.',
        },
      ],
    };
  }

  const xml = stripXmlComments(raw);
  const rootMatch = /<(?:[A-Za-z0-9_-]+:)?Faktura\b([^>]*)>/i.exec(xml);
  if (!rootMatch) {
    findings.push({
      code: 'KSEF_MISSING_FAKTURA_ROOT',
      severity: 'CRITICAL',
      citation: 'MF FA(3) XSD',
      detail: 'Root element must be <Faktura>.',
      fixHint: `Wrap invoice in <Faktura xmlns="${KSEF_FA3_NAMESPACE}">...</Faktura>.`,
    });
  } else {
    const rootAttrs = rootMatch[1] || '';
    if (!rootAttrs.includes(KSEF_FA3_NAMESPACE)) {
      findings.push({
        code: 'KSEF_INVALID_FA3_NAMESPACE',
        severity: 'CRITICAL',
        citation: 'MF FA(3) 2025/06/25/13775',
        detail: `Missing official FA(3) namespace "${KSEF_FA3_NAMESPACE}" on <Faktura>.`,
        fixHint: `Set xmlns="${KSEF_FA3_NAMESPACE}" (note: FA(2) namespace 2023/06/29/12648 is superseded).`,
      });
    }
  }

  // Extract top-level blocks and validate strict XSD sequence
  const blockPositions = [];
  const blocks = {};
  for (const name of TOP_LEVEL_ORDER) {
    const b = getBlock(xml, name);
    blocks[name] = b;
    if (b) blockPositions.push({ name, order: TOP_LEVEL_ORDER.indexOf(name), index: b.index });
  }
  const byXmlOrder = [...blockPositions].sort((a, b) => a.index - b.index);
  for (let i = 1; i < byXmlOrder.length; i += 1) {
    if (byXmlOrder[i].order < byXmlOrder[i - 1].order) {
      findings.push({
        code: 'KSEF_INVALID_ELEMENT_SEQUENCE',
        severity: 'CRITICAL',
        citation: 'MF FA(3) XSD Sequence',
        detail: `<${byXmlOrder[i].name}> appears after <${byXmlOrder[i - 1].name}>; violates strict FA(3) sequence.`,
        fixHint: `Order top-level sections strictly as: ${TOP_LEVEL_ORDER.join(' -> ')}.`,
      });
    }
  }

  // 1. Naglowek checks
  let formVariant = null;
  let generatedAt = null;
  if (!blocks.Naglowek) {
    findings.push({
      code: 'KSEF_MISSING_NAGLOWEK',
      severity: 'CRITICAL',
      citation: 'MF FA(3) Naglowek',
      detail: 'Mandatory header block <Naglowek> is missing.',
      fixHint: 'Add <Naglowek> with <KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</KodFormularza>, <WariantFormularza>3</WariantFormularza>, and <DataWytworzeniaFa>.',
    });
  } else {
    const nh = blocks.Naglowek.inner;
    const kodForm = firstTagText(nh, 'KodFormularza');
    const kodSystemowy = getOpenTagAttr(nh, 'KodFormularza', 'kodSystemowy');
    formVariant = firstTagText(nh, 'WariantFormularza');
    generatedAt = firstTagText(nh, 'DataWytworzeniaFa');

    if (kodForm !== 'FA' || kodSystemowy !== 'FA (3)') {
      findings.push({
        code: 'KSEF_INVALID_KOD_FORMULARZA',
        severity: 'CRITICAL',
        citation: 'MF FA(3) Naglowek/KodFormularza',
        detail: 'Expected <KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</KodFormularza>.',
        fixHint: 'Update kodSystemowy attribute to "FA (3)" and text value to "FA".',
      });
    }
    if (formVariant !== '3') {
      findings.push({
        code: 'KSEF_INVALID_WARIANT_FORMULARZA',
        severity: 'CRITICAL',
        citation: 'MF FA(3) Naglowek/WariantFormularza',
        detail: `WariantFormularza must be "3" for FA(3), got "${formVariant || ''}".`,
        fixHint: 'Set <WariantFormularza>3</WariantFormularza>.',
      });
    }
    if (!generatedAt || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,7})?Z$/.test(generatedAt)) {
      findings.push({
        code: 'KSEF_INVALID_DATA_WYTWORZENIA',
        severity: 'HIGH',
        citation: 'MF FA(3) DataWytworzeniaFa',
        detail: `DataWytworzeniaFa must be UTC ISO-8601 (YYYY-MM-DDTHH:MM:SSZ), got "${generatedAt || ''}".`,
        fixHint: 'Format generation timestamp in UTC with trailing Z, e.g. 2026-04-15T10:30:00Z.',
      });
    }
  }

  // 2. Podmiot1 (Seller)
  let sellerNip = null;
  if (!blocks.Podmiot1) {
    findings.push({
      code: 'KSEF_MISSING_PODMIOT1',
      severity: 'CRITICAL',
      citation: 'MF FA(3) Podmiot1',
      detail: 'Mandatory seller block <Podmiot1> is missing.',
      fixHint: 'Include <Podmiot1><DaneIdentyfikacyjne><NIP>...</NIP><Nazwa>...</Nazwa></DaneIdentyfikacyjne><Adres>...</Adres></Podmiot1>.',
    });
  } else {
    sellerNip = firstTagText(blocks.Podmiot1.inner, 'NIP');
    if (!sellerNip) {
      findings.push({
        code: 'KSEF_SELLER_MISSING_NIP',
        severity: 'CRITICAL',
        citation: 'MF FA(3) Podmiot1/NIP',
        detail: 'Seller <NIP> is required inside <Podmiot1>.',
        fixHint: 'Provide 10-digit Polish NIP without PL prefix, spaces, or dashes.',
      });
    } else if (/^PL/i.test(sellerNip) || /[-\s]/.test(sellerNip)) {
      findings.push({
        code: 'KSEF_SELLER_NIP_FORMAT',
        severity: 'CRITICAL',
        citation: 'MF FA(3) Podmiot1/NIP',
        detail: `Seller NIP "${sellerNip}" contains prefix or separators; KSeF requires 10 bare digits.`,
        fixHint: `Replace with "${sellerNip.replace(/^PL/i, '').replace(/[\s-]+/g, '')}".`,
      });
    } else if (!isValidPolishNipMod11(sellerNip)) {
      findings.push({
        code: 'KSEF_SELLER_NIP_INVALID_CHECKSUM',
        severity: 'CRITICAL',
        citation: 'PL NIP Mod-11',
        detail: `Seller NIP "${sellerNip}" failed Polish NIP Mod-11 checksum.`,
        fixHint: 'Verify the 10-digit Polish tax identifier in the White List (Biala Lista Podatnikow VAT).',
      });
    }
  }

  // 3. Podmiot2 (Buyer) + critical routing trap check
  let buyerNip = null;
  if (!blocks.Podmiot2) {
    findings.push({
      code: 'KSEF_MISSING_PODMIOT2',
      severity: 'CRITICAL',
      citation: 'MF FA(3) Podmiot2',
      detail: 'Mandatory buyer block <Podmiot2> is missing.',
      fixHint: 'Include <Podmiot2><DaneIdentyfikacyjne>...</DaneIdentyfikacyjne></Podmiot2>.',
    });
  } else {
    const p2 = blocks.Podmiot2.inner;
    buyerNip = firstTagText(p2, 'NIP');
    const nrVatUe = firstTagText(p2, 'NrVatUE');
    if (buyerNip) {
      if (/^PL/i.test(buyerNip) || /[-\s]/.test(buyerNip)) {
        findings.push({
          code: 'KSEF_BUYER_NIP_FORMAT',
          severity: 'CRITICAL',
          citation: 'MF FA(3) Podmiot2/NIP',
          detail: `Buyer NIP "${buyerNip}" contains prefix or separators; KSeF requires 10 bare digits.`,
          fixHint: `Replace with "${buyerNip.replace(/^PL/i, '').replace(/[\s-]+/g, '')}".`,
        });
      } else if (!isValidPolishNipMod11(buyerNip)) {
        findings.push({
          code: 'KSEF_BUYER_NIP_INVALID_CHECKSUM',
          severity: 'CRITICAL',
          citation: 'PL NIP Mod-11',
          detail: `Buyer NIP "${buyerNip}" failed Polish NIP Mod-11 checksum.`,
          fixHint: 'Verify the 10-digit Polish buyer NIP checksum.',
        });
      }
    } else if (nrVatUe && /^PL\d{10}$/i.test(nrVatUe.replace(/[\s-]+/g, ''))) {
      findings.push({
        code: 'KSEF_BUYER_PL_NIP_ROUTING_TRAP',
        severity: 'CRITICAL',
        citation: 'MF FA(3) Podmiot2 Routing',
        detail: `Polish buyer tax ID "${nrVatUe}" was placed in <NrVatUE> instead of <NIP>; KSeF will fail to route invoice to buyer inbox.`,
        fixHint: `Move digits "${nrVatUe.replace(/^PL/i, '').replace(/[\s-]+/g, '')}" into <Podmiot2><DaneIdentyfikacyjne><NIP>...</NIP></DaneIdentyfikacyjne>.`,
      });
    }
  }

  // 4. Fa core block
  let currency = null;
  let issueDate = null;
  let invoiceNumber = null;
  let invoiceType = null;
  let totalDue = null;
  let lineCount = 0;

  if (!blocks.Fa) {
    findings.push({
      code: 'KSEF_MISSING_FA_BLOCK',
      severity: 'CRITICAL',
      citation: 'MF FA(3) Fa',
      detail: 'Mandatory invoice body block <Fa> is missing.',
      fixHint: 'Include <Fa> with KodWaluty, P_1, P_2, P_15, Adnotacje, and RodzajFaktury.',
    });
  } else {
    const fa = blocks.Fa.inner;
    currency = firstTagText(fa, 'KodWaluty');
    issueDate = firstTagText(fa, 'P_1');
    invoiceNumber = firstTagText(fa, 'P_2');
    const p15Raw = firstTagText(fa, 'P_15');
    invoiceType = firstTagText(fa, 'RodzajFaktury');
    const hasAdnotacje = /<(?:[A-Za-z0-9_-]+:)?Adnotacje\b/i.test(fa);

    if (!currency || !/^[A-Z]{3}$/.test(currency)) {
      findings.push({
        code: 'KSEF_INVALID_KOD_WALUTY',
        severity: 'HIGH',
        citation: 'MF FA(3) Fa/KodWaluty',
        detail: 'Missing 3-letter ISO-4217 <KodWaluty> (e.g. PLN, EUR).',
        fixHint: 'Set <KodWaluty>PLN</KodWaluty> (or valid ISO-4217 code).',
      });
    }
    if (!issueDate || !/^\d{4}-\d{2}-\d{2}$/.test(issueDate)) {
      findings.push({
        code: 'KSEF_INVALID_P1_DATE',
        severity: 'CRITICAL',
        citation: 'MF FA(3) Fa/P_1',
        detail: `Issue date <P_1> must be YYYY-MM-DD, got "${issueDate || ''}".`,
        fixHint: 'Set <P_1>2026-04-15</P_1> in ISO date format.',
      });
    }
    if (!invoiceNumber || invoiceNumber.length > 256) {
      findings.push({
        code: 'KSEF_INVALID_P2_NUMBER',
        severity: 'CRITICAL',
        citation: 'MF FA(3) Fa/P_2',
        detail: 'Invoice sequence number <P_2> is missing or exceeds 256 characters.',
        fixHint: 'Provide a unique invoice number in <P_2>, e.g. FV/2026/04/001.',
      });
    }
    const p15 = Number(p15Raw);
    if (p15Raw === null || !Number.isFinite(p15)) {
      findings.push({
        code: 'KSEF_INVALID_P15_TOTAL',
        severity: 'CRITICAL',
        citation: 'MF FA(3) Fa/P_15',
        detail: 'Total amount due <P_15> is missing or non-numeric.',
        fixHint: 'Set numeric gross total due with dot decimal separator, e.g. <P_15>123.00</P_15>.',
      });
    } else {
      totalDue = p15;
    }
    if (!hasAdnotacje) {
      findings.push({
        code: 'KSEF_MISSING_ADNOTACJE',
        severity: 'HIGH',
        citation: 'MF FA(3) Fa/Adnotacje',
        detail: 'Mandatory statutory annotation block <Adnotacje> is missing.',
        fixHint: 'Include <Adnotacje> containing P_16, P_17, P_18, P_18A, Zwolnienie, NoweSrodkiTransportu, P_23, and PMarzy.',
      });
    }
    if (!invoiceType || !ALLOWED_INVOICE_TYPES.has(invoiceType)) {
      findings.push({
        code: 'KSEF_INVALID_RODZAJ_FAKTURY',
        severity: 'CRITICAL',
        citation: 'MF FA(3) Fa/RodzajFaktury',
        detail: `Invalid or missing <RodzajFaktury> "${invoiceType || ''}".`,
        fixHint: `Use one of: ${Array.from(ALLOWED_INVOICE_TYPES).join(', ')}.`,
      });
    }

    // Standard 23% VAT rate totals check (P_13_1 + P_14_1) against P_15 when no other rate buckets exist
    const p13_1Raw = firstTagText(fa, 'P_13_1');
    const p14_1Raw = firstTagText(fa, 'P_14_1');
    const hasOtherBuckets = /<(?:[A-Za-z0-9_-]+:)?P_13_(?:[2-9]|10|11)\b/i.test(fa);
    const p13_1 = p13_1Raw !== null ? Number(p13_1Raw) : NaN;
    const p14_1 = p14_1Raw !== null ? Number(p14_1Raw) : NaN;
    if (!hasOtherBuckets && Number.isFinite(p13_1) && Number.isFinite(p14_1) && Number.isFinite(totalDue)) {
      const expected = round2(p13_1 + p14_1);
      if (Math.abs(expected - totalDue) > 0.02) {
        findings.push({
          code: 'KSEF_P15_TOTAL_MISMATCH',
          severity: 'CRITICAL',
          citation: 'MF FA(3) Fa Math',
          detail: `P_13_1 (${p13_1}) + P_14_1 (${p14_1}) = ${expected.toFixed(2)} does not match P_15 (${totalDue.toFixed(2)}).`,
          fixHint: `Adjust <P_15> to ${expected.toFixed(2)} or reconcile VAT rate buckets.`,
        });
      }
    }

    // Line sum check against P_13_1 when all FaWiersz lines use P_11 (net value) and single 23% bucket
    const wierszRx = /<(?:[A-Za-z0-9_-]+:)?FaWiersz\b[^>]*>([\s\S]{0,2000}?)<\/(?:[A-Za-z0-9_-]+:)?FaWiersz>/gi;
    let wm;
    let netSum = 0;
    let linesWithP11 = 0;
    while ((wm = wierszRx.exec(fa)) !== null && lineCount < 1000) {
      lineCount += 1;
      const p11 = firstTagText(wm[1], 'P_11');
      if (p11 !== null && Number.isFinite(Number(p11))) {
        linesWithP11 += 1;
        netSum += Number(p11);
      }
    }
    if (!hasOtherBuckets && linesWithP11 === lineCount && lineCount > 0 && Number.isFinite(p13_1)) {
      if (Math.abs(round2(netSum) - p13_1) > 0.02) {
        findings.push({
          code: 'KSEF_LINE_SUM_MISMATCH',
          severity: 'CRITICAL',
          citation: 'MF FA(3) FaWiersz/P_11',
          detail: `Sum of ${lineCount} <FaWiersz><P_11> net amounts (${round2(netSum).toFixed(2)}) does not match P_13_1 (${p13_1.toFixed(2)}).`,
          fixHint: `Reconcile <P_13_1> to ${round2(netSum).toFixed(2)} or inspect line-level net values.`,
        });
      }
    }
  }

  return {
    ok: findings.length === 0,
    valid: findings.length === 0,
    standard: 'Poland KSeF FA(3)',
    namespace: KSEF_FA3_NAMESPACE,
    extracted: {
      formVariant,
      generatedAt,
      sellerNip,
      buyerNip,
      currency,
      issueDate,
      invoiceNumber,
      invoiceType,
      totalDue,
      lineCount,
    },
    findings,
  };
}
