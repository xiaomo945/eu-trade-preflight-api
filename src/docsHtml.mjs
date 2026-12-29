function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderDocsHtml(origin, { starterPassUrl, teamPass90dUrl, guideUrl, tools = [] } = {}) {
  const safeTeamUrl = teamPass90dUrl || 'https://www.creem.io/product/prod_1CENIyBiLdpYRZkObnGTce';
  const claimUrl = 'https://einvoice-api.tryouraitools.com/claim';
  const mcpUrl = `${origin}/mcp`;
  const curlCmd = `curl -X POST ${mcpUrl} \\\n  -H "Content-Type: application/json" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"gs1-dpp-link-lint","arguments":{"digitalLinkUrl":"https://id.gs1.org/01/09506000134352/21/SN2026001"}}}'`;
  const mcpConfig = JSON.stringify(
    {
      mcpServers: {
        'eu-trade-preflight': {
          url: mcpUrl,
        },
      },
    },
    null,
    2,
  );

  const toolRows = tools
    .map(
      (t) => `<div class="card">
        <div class="row"><code>${escapeHtml(t.name)}</code><span class="pill">readOnly</span><span class="pill">idempotent</span></div>
        <p class="muted">${escapeHtml(t.description)}</p>
      </div>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>EU Trade Preflight Compliance MCP Docs (XRechnung, Poland KSeF FA(3), EUDR, GS1 DPP)</title>
  <meta name="description" content="Zero-install remote Streamable-HTTP MCP server for German XRechnung 3.0 / EN 16931 XML, Poland KSeF FA(3) XML, EU EUDR GeoJSON polygons, and GS1 Battery Passport Digital Link linting." />
  <style>
    :root { --bg:#0b1120; --panel:#111827; --border:#1f2937; --text:#f8fafc; --muted:#94a3b8; --accent:#38bdf8; --cta:#10b981; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.55; }
    .wrap { max-width:920px; margin:0 auto; padding:28px 18px 56px; }
    h1 { margin:0 0 8px; font-size:28px; line-height:1.25; }
    h2 { margin:28px 0 12px; font-size:19px; color:#e2e8f0; }
    p { margin:0 0 12px; }
    .muted { color:var(--muted); font-size:14px; }
    .badge { display:inline-block; padding:4px 10px; border-radius:999px; font-size:12px; font-weight:600; background:rgba(56,189,248,.14); color:var(--accent); margin-bottom:10px; }
    .pill { display:inline-block; padding:2px 8px; border-radius:999px; font-size:11px; background:#1e293b; color:#cbd5e1; margin-left:6px; }
    .card { background:var(--panel); border:1px solid var(--border); border-radius:12px; padding:16px; margin-bottom:14px; }
    .row { display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:8px; }
    .cta-box { background:linear-gradient(135deg,#064e3b,#0f172a); border:1px solid #10b981; border-radius:14px; padding:20px; margin:20px 0; }
    .btns { display:flex; flex-wrap:wrap; gap:10px; margin-top:12px; }
    .btn { display:inline-block; padding:10px 16px; border-radius:8px; font-weight:600; font-size:14px; text-decoration:none; cursor:pointer; border:none; }
    .btn-primary { background:var(--cta); color:#052e16; }
    .btn-secondary { background:#1e293b; color:#f8fafc; border:1px solid #334155; }
    pre { margin:0; padding:14px; border-radius:10px; background:#020617; border:1px solid #1e293b; overflow-x:auto; font-size:12.5px; color:#e2e8f0; }
    .code-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; gap:8px; }
    .copy-btn { padding:5px 11px; border-radius:6px; background:#1e293b; color:#38bdf8; border:1px solid #334155; font-size:12px; font-weight:600; cursor:pointer; }
    .copy-btn:hover { background:#334155; }
    footer { margin-top:36px; padding-top:18px; border-top:1px solid var(--border); font-size:13px; color:var(--muted); display:flex; flex-wrap:wrap; gap:14px; }
    footer a { color:var(--accent); text-decoration:none; }
    footer a:hover { text-decoration:underline; }
  </style>
</head>
<body>
  <div class="wrap">
    <span class="badge">Streamable-HTTP MCP 2024-11-05 &middot; 2 Free Calls/Day &middot; Stateless</span>
    <h1>EU Trade Preflight Compliance MCP</h1>
    <p class="muted">Zero-install remote MCP validation (no local npm packages or install hooks) for German XRechnung 3.0 / EN 16931 XML, Poland KSeF FA(3) XML, EU Deforestation Regulation (EUDR) GeoJSON polygons, and GS1 Battery Passport Digital Links in Cursor, Claude Desktop, and JetBrains Junie.</p>

    <div class="cta-box">
      <strong>Start with a $9 30-Day Solo Pass or $49 90-Day Team Pass (zero auto-renew)</strong>
      <p class="muted" style="margin-top:6px;color:#d1fae5;">Test free with 2 calls/day, then unlock <strong>$9 30-Day Solo Pass</strong> (1,000 live checks) or <strong>$49 90-Day Team Project Pass</strong> (up to 5 devs, 15,000 checks, zero auto-renew, &lt;$50 company-card friendly). Apple Pay / Google Pay / Card + VAT receipt. Activate in 5s at <code>einvoice-api.tryouraitools.com/claim</code>.</p>
      <div class="btns">
        <a class="btn btn-primary" href="${escapeHtml(starterPassUrl)}" target="_blank" rel="noopener">Get $9 30-Day Solo Pass</a>
        <a class="btn btn-secondary" href="${escapeHtml(safeTeamUrl)}" target="_blank" rel="noopener">Get $49 90-Day Team Pass (5 Devs)</a>
        <button class="btn btn-secondary copy-btn" data-copy="expense-note" type="button">Copy Manager Expense Note</button>
        <a class="btn btn-secondary" href="${escapeHtml(claimUrl)}" target="_blank" rel="noopener">Claim API Key (/claim)</a>
        <a class="btn btn-secondary" href="${escapeHtml(guideUrl)}" target="_blank" rel="noopener">DE E-Rechnung 2027 Workbench</a>
        <a class="btn btn-secondary" href="${escapeHtml(origin)}/.well-known/mcp.json">MCP Discovery Card</a>
        <a class="btn btn-secondary" href="${escapeHtml(origin)}/openapi.json">OpenAPI 3.1</a>
      </div>
      <pre id="expense-note" hidden>Hi, requesting approval for a $49 one-time 90-Day Team Pass (zero auto-renewal, instant PDF/VAT receipt via Creem) for hosted zero-install XRechnung 3.0, Poland KSeF FA(3), EUDR &amp; GS1 DPP validation MCP across up to 5 devs (15,000 checks). Link: ${escapeHtml(safeTeamUrl)}</pre>
    </div>

    <h2>1. Instant Live Test (curl)</h2>
    <div class="card">
      <div class="code-head">
        <span class="muted">Zero-signup free trial (2 calls/day per IP)</span>
        <button class="copy-btn" data-copy="curl-snippet">Copy curl</button>
      </div>
      <pre id="curl-snippet">${escapeHtml(curlCmd)}</pre>
    </div>

    <h2>2. Connect Cursor / Claude Desktop / JetBrains Junie (mcp.json)</h2>
    <div class="card">
      <div class="code-head">
        <span class="muted">Paste into .cursor/mcp.json, claude_desktop_config.json, or JetBrains AI MCP settings</span>
        <button class="copy-btn" data-copy="mcp-snippet">Copy mcp.json</button>
      </div>
      <pre id="mcp-snippet">${escapeHtml(mcpConfig)}</pre>
    </div>

    <h2>3. Available MCP Tools</h2>
    ${toolRows}

    <footer>
      <span>Related Free EU Compliance Tools:</span>
      <a href="https://tryouraitools.com/tools/peppol-en16931-xml-validator/" target="_blank" rel="noopener">PEPPOL / EN 16931 XML Validator</a>
      <a href="https://tryouraitools.com/tools/eu-cbam-xml-validator/" target="_blank" rel="noopener">EU CBAM XML Validator</a>
      <a href="${escapeHtml(guideUrl)}" target="_blank" rel="noopener">E-Rechnung 2027 Guide</a>
      <a href="https://tryouraitools.com/kit/" target="_blank" rel="noopener">EU Compliance Starter Kit</a>
    </footer>
  </div>
  <script>
    document.querySelectorAll('.copy-btn').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var el = document.getElementById(btn.getAttribute('data-copy'));
        if (!el) return;
        navigator.clipboard.writeText(el.textContent).then(function() {
          var prev = btn.textContent;
          btn.textContent = 'Copied!';
          setTimeout(function() { btn.textContent = prev; }, 1600);
        });
      });
    });
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  });
}
