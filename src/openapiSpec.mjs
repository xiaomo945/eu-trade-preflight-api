export const OPENAPI_YAML = `openapi: 3.0.3
info:
  title: 2027 EU Trade Preflight API (XRechnung, EUDR GeoJSON & GS1 DPP)
  version: 1.0.0
  description: Stateless Cloudflare Worker API performing pure deterministic validation for German XRechnung EN 16931 XML, EUDR TRACES NT GeoJSON polygons, and EU Battery DPP GS1 Digital Links. Zero data retention.
paths:
  /health:
    get:
      summary: Service health & endpoint index
      responses:
        '200':
          description: Service ready
  /v1/xrechnung/validate:
    post:
      summary: Validate German XRechnung / EN 16931 XML
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                invoiceXml:
                  type: string
              required: [invoiceXml]
      responses:
        '200':
          description: XRechnung validation JSON
        '401':
          description: Missing or invalid X-RapidAPI-Proxy-Secret
  /v1/eudr/geojson-check:
    post:
      summary: Validate EUDR GeoJSON polygon topology & 6-decimal precision
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                geojson:
                  type: object
              required: [geojson]
      responses:
        '200':
          description: EUDR polygon validation JSON
        '401':
          description: Missing or invalid X-RapidAPI-Proxy-Secret
  /v1/dpp/gs1-link-lint:
    post:
      summary: Validate EU Battery DPP GS1 Digital Link URI & GTIN check digit
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              properties:
                digitalLinkUrl:
                  type: string
              required: [digitalLinkUrl]
      responses:
        '200':
          description: GS1 Digital Link validation JSON
        '401':
          description: Missing or invalid X-RapidAPI-Proxy-Secret
`;
