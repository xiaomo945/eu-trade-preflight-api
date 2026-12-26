import { KSEF_FA3_NAMESPACE, validateKsefFa3Xml } from './ksefFa3.mjs';

export const TECHNICAL_DISCLAIMER =
  'Technical schema/rule conformance check only; not a legal/tax certificate (official receipt requires KSeF UPO / GoBD archive).';

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(text || '')));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function buildPatchedComplianceXml({ invoiceXml = '', now = new Date() } = {}) {
  const raw = String(invoiceXml || '').trim();
  if (!raw || raw.length > 262144) {
    throw new Error('Provide non-empty invoiceXml under 256 KB.');
  }
  const isKsef = /<(?:[A-Za-z0-9_-]+:)?Faktura\b/i.test(raw);
  const appliedFixes = [];
  let patched = raw;

  if (isKsef) {
    if (!patched.includes(KSEF_FA3_NAMESPACE)) {
      const next = patched.replace(/http:\/\/crd\.gov\.pl\/wzor\/2023\/06\/29\/12648\/?/i, KSEF_FA3_NAMESPACE);
      if (next !== patched) { patched = next; appliedFixes.push('KSEF_UPGRADE_FA2_TO_FA3_NAMESPACE'); }
    }
    if (/kodSystemowy\s*=\s*["']FA\s*\(2\)["']/i.test(patched)) {
      patched = patched.replace(/kodSystemowy\s*=\s*["']FA\s*\(2\)["']/i, 'kodSystemowy="FA (3)"');
      appliedFixes.push('KSEF_SET_KOD_SYSTEMOWY_FA3');
    }
    if (/<WariantFormularza>\s*2\s*<\/WariantFormularza>/i.test(patched)) {
      patched = patched.replace(/<WariantFormularza>\s*2\s*<\/WariantFormularza>/i, '<WariantFormularza>3</WariantFormularza>');
      appliedFixes.push('KSEF_SET_WARIANT_3');
    }
    patched = patched.replace(/<NIP>\s*(?:PL)?([\d\s-]+)\s*<\/NIP>/gi, (m, d) => {
      const clean = String(d).replace(/[\s-]+/g, '');
      if (clean !== m.replace(/<\/?NIP>/gi, '').trim()) { appliedFixes.push('KSEF_NORMALIZE_NIP_DIGITS'); return `<NIP>${clean}</NIP>`; }
      return m;
    });
    const routingRx = /(<Podmiot2\b[\s\S]{0,1200}?<DaneIdentyfikacyjne\b[^>]*>)([\s\S]{0,800}?)(<\/DaneIdentyfikacyjne>)/i;
    const rm = routingRx.exec(patched);
    if (rm && !/<NIP>/i.test(rm[2])) {
      const ue = /<NrVatUE>\s*PL([\d\s-]{10,14})\s*<\/NrVatUE>/i.exec(rm[2]);
      if (ue) {
        const cleanNip = ue[1].replace(/[\s-]+/g, '');
        if (/^\d{10}$/.test(cleanNip)) {
          patched = patched.replace(rm[0], `${rm[1]}${rm[2].replace(ue[0], `<NIP>${cleanNip}</NIP>`)}${rm[3]}`);
          appliedFixes.push('KSEF_MOVE_BUYER_PL_NIP_FROM_NRVATUE');
        }
      }
    }
  } else {
    const isXr = /xrechnung/i.test(patched);
    if (isXr && /<(?:[A-Za-z0-9_-]+:)?AccountingSupplierParty\b/i.test(patched)) {
      const supRx = /(<(?:[A-Za-z0-9_-]+:)?AccountingSupplierParty\b[\s\S]{0,6000}?)(<\/(?:[A-Za-z0-9_-]+:)?Party>)/i;
      const sm = supRx.exec(patched);
      if (sm && !/<(?:[A-Za-z0-9_-]+:)?Contact\b/i.test(sm[1])) {
        patched = patched.replace(sm[0], `${sm[1]}<cac:Contact><cbc:Name>TODO_REPLACE_CONTACT_NAME</cbc:Name><cbc:Telephone>TODO_REPLACE_PHONE</cbc:Telephone><cbc:ElectronicMail>billing@example.invalid</cbc:ElectronicMail></cac:Contact>${sm[2]}`);
        appliedFixes.push('BR_DE_2_5_6_7_SCAFFOLD_SELLER_CONTACT');
      }
    }
    if (isXr && !/<(?:[A-Za-z0-9_-]+:)?(?:PaymentMeans|PaymentTerms)\b/i.test(patched) && /<\/(?:[A-Za-z0-9_-]+:)?Invoice>/i.test(patched)) {
      patched = patched.replace(/<\/((?:[A-Za-z0-9_-]+:)?Invoice)>/i, '<cac:PaymentTerms><cbc:Note>TODO_REPLACE_PAYMENT_TERMS</cbc:Note></cac:PaymentTerms></$1>');
      appliedFixes.push('BR_DE_1_SCAFFOLD_PAYMENT_TERMS');
    }
  }

  const afterKsef = isKsef ? validateKsefFa3Xml({ invoiceXml: patched }) : null;
  const [inputSha256, patchedSha256] = await Promise.all([sha256Hex(raw), sha256Hex(patched)]);
  return {
    valid: afterKsef ? afterKsef.valid : appliedFixes.length > 0,
    standard: isKsef ? 'Poland KSeF FA(3)' : 'XRechnung 3.0 / EN 16931',
    appliedFixes,
    patchedXml: patched,
    technicalConformanceReport: {
      checkedAtUtc: now.toISOString(),
      inputSha256,
      patchedSha256,
      remainingRuleCodes: afterKsef ? afterKsef.findings.map((f) => f.code) : [],
      disclaimer: TECHNICAL_DISCLAIMER,
    },
    findings: afterKsef ? afterKsef.findings : [],
  };
}
