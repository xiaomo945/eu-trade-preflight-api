# 2027 EU Trade Preflight API & Apify PPE MCP (`eu-trade-preflight-api`)

[![Glama MCP Server](https://glama.ai/mcp/servers/xiaomo945/eu-trade-preflight-api/badges/score.svg)](https://glama.ai/mcp/servers/xiaomo945/eu-trade-preflight-api)

> 🔍 **Glama MCP Listing & Inspector**: Browse tool schemas, inspect quality checks, or test live via [Glama MCP Inspector](https://glama.ai/mcp/inspector) on [https://glama.ai/mcp/servers/xiaomo945/eu-trade-preflight-api](https://glama.ai/mcp/servers/xiaomo945/eu-trade-preflight-api).

Stateless deterministic validation microservice (`<10ms` execution, zero DB retention) built for **Cloudflare Workers + RapidAPI Hub** and **Apify Pay-Per-Event + MCP**:

- ⚡ **3-Second Free Local MCP & Health Check**: `git clone https://github.com/xiaomo945/eu-trade-preflight-api && npm test && node apify/main.mjs --mcp-stdio`
- 🌐 **Production Cloudflare Worker & OpenAPI 3.1**: [`https://eu-trade-api.tryouraitools.com/openapi.yaml`](https://eu-trade-api.tryouraitools.com/openapi.yaml) · [`/health`](https://eu-trade-api.tryouraitools.com/health)
- 🛠️ **60s Free Browser Tools & Offline Pro Suites**: [TryOurAITools Compliance Hub](https://tryouraitools.com/kit/) · [Peppol EN 16931 / XRechnung Validator (`PE1 $79`)](https://tryouraitools.com/tools/peppol-en16931-xml-validator/) ([Creem `PE1`](https://www.creem.io/product/prod_CaRw9GUClZHqBQhGRs56K)) · [EUDR GeoJSON Validator (Zero Upload)](https://tryouraitools.com/tools/eu-eudr-geojson-validator/) · [**`ED1` EUDR GeoJSON Local Kit (`$79` Creem)**](https://www.creem.io/product/prod_XtkXMyawJw6g8qzAx2f15) · [EU GPSR Technical File Builder](https://tryouraitools.com/tools/eu-gpsr-technical-file/) · [**n8n / Make EU Trade Compliance Suite (`$59` Gumroad)**](https://9062378722276.gumroad.com/l/2027-n8n-make-eu-trade-compliance-workflow-suite) · [**`BP1` All-Access B2B Suite (`$149` Creem)**](https://www.creem.io/product/prod_4IW32tBICwiOF5P6j1QdEG)

1. **`POST /v1/xrechnung/validate`** (`xrechnung-validate` MCP tool): Validates German XRechnung 3.0 / EN 16931 UBL & CII invoices (`BT-1`, `BT-2`, `BT-5`, `BT-10` Leitweg-ID, `BT-24`, `BT-84` IBAN ISO 13616 Mod-97 checksum, `BT-109 + BT-110 = BT-112` tax arithmetic). Companion browser validator: [Peppol EN 16931, XRechnung & Factur-X Validator](https://tryouraitools.com/tools/peppol-en16931-xml-validator/) · [Fix Peppol EN 16931 & XRechnung BR-CO-16 XML Errors](https://tryouraitools.com/guides/peppol-en16931/fix-peppol-en16931-xrechnung-br-co-16-xml-errors/).
2. **`POST /v1/eudr/geojson-check`** (`eudr-geojson-check` MCP tool): Audits EUDR TRACES NT WGS84 GeoJSON polygons for closed rings, RFC 7946 right-hand winding rule, 2D edge self-intersection, and mandatory `>= 6` decimal coordinate precision. Companion browser validator: [EUDRGeo Local](https://tryouraitools.com/tools/eu-eudr-geojson-validator/) · [Fix EUDR TRACES NT GeoJSON 4-Hectare & Polygon Errors](https://tryouraitools.com/guides/eu-eudr/eudr-traces-nt-geojson-4-hectare-polygon-self-intersection-fix/) · [EUDR DDS TRACES NT Batch Merge & Customs Reference Guide](https://tryouraitools.com/guides/eu-eudr/eudr-dds-traces-nt-geojson-batch-merge-customs-reference-guide/).
3. **`POST /v1/dpp/gs1-link-lint`** (`dpp-gs1-link-lint` MCP tool): Verifies EU Battery Digital Product Passport GS1 Digital Link HTTPS URIs, AI `(01)` GTIN Mod-10 check digits, and serial/batch qualifiers.

## EUDR GeoJSON precheck for suppliers and consultants

1. [Open the free browser precheck](https://tryouraitools.com/tools/eu-eudr-geojson-validator/) and load an example before using your own file. Two [synthetic GeoJSON examples](examples/eudr-geojson-precheck.md) are also available to copy and run. This is the local browser workflow, separate from the hosted API.
2. If you need the standalone offline kit, the [ED1 purchase option](https://www.creem.io/product/prod_XtkXMyawJw6g8qzAx2f15) is listed at $79 one-time. The validator checks technical properties of the file. It does not determine your filing obligations or guarantee acceptance.
3. Use the [European Commission's application timeline](https://trade.ec.europa.eu/access-to-markets/en/news/eudr-regulation-takes-effect-30-december-2026) to check which date applies to your role, company size and product. Certain newly added Annex I products apply from 30 December 2027.

## Security Model (Fail-Closed)

All `/v1/*` Worker endpoints enforce constant-time comparison against `X-RapidAPI-Proxy-Secret` (`ALLOW_UNAUTHENTICATED_DEMO = "false"` by default). Public discovery routes: `GET /health` and `GET /openapi.yaml`.

## 2027 EU CBAM & E-Invoice Free Checklists
- [EU CBAM Omnibus 2025/2083 Checklist (DP-28)](https://gist.github.com/xiaomo945/094320967eaabfdd92a32836b2f0f43e) · [Poland KSeF 2.0 FA(3) Pre-Flight (DP-29)](https://gist.github.com/xiaomo945/5dee964217baed5efc403edf9e991e7b) · [All 26 Q1 Checklists](https://gist.github.com/xiaomo945/1f9313d6413dcced0ee33b0f5e3bfce5)

- **2027 EU Product Liability Directive & DSA Art.15 + Top 32 Free PDF Bundle (64 Files)**: [EU PLD 2024/2853 Software/AI Liability (DP-44)](https://gist.github.com/xiaomo945/25052e53f5becf215dff95506ba8360e) · [EU DSA Art.15 Transparency (DP-45)](https://gist.github.com/xiaomo945/500e91334448d11217d86aca7ed0bf3c) · [1-Click Top 32 Free PDF Bundle ZIP (64 Files)](https://github.com/xiaomo945/us-compliance-validator-mcp/releases/download/v2027.1-free-compliance-bundle/Top32-Free-2027-Compliance-CheatSheets-PDF-Bundle.zip) · [Full 43-Checklist Index](https://gist.github.com/xiaomo945/1f9313d6413dcced0ee33b0f5e3bfce5)
- **Official Microsoft VS Code Marketplace Extensions (#11 & #12 Live)**: [EU Data Act Cloud Switching & Zero-Egress Linter](https://marketplace.visualstudio.com/items?itemName=flyinghippo.eu-data-act-switching-linter) · [EU CRA SBOM & Art.14 ENISA Linter](https://marketplace.visualstudio.com/items?itemName=flyinghippo.eu-cra-sbom-art14-linter)
