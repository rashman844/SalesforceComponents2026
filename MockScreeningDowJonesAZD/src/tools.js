// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { execute, catalog, DATA_FORMATS, REQUEST_TYPES, OUTPUT_FORMATS } from './services.js';
import { render } from './formatters.js';

const shape = {
  requestType: z.enum(REQUEST_TYPES).default('search').describe('search = fuzzy lookup, get = by id, screen = match with decision (entity_verification: field verification)'),
  dataFormat: z.enum(DATA_FORMATS).default('structured').describe('structured | semi_structured (Factiva-style tagged header + body) | unstructured (raw text)'),
  outputFormat: z.enum(OUTPUT_FORMATS).default('json').describe('Wire format of the response'),
  name: z.string().optional().describe('Entity or person name'),
  entityId: z.string().optional().describe('Record id (required for requestType=get)'),
  country: z.string().optional().describe('ISO-2 country filter'),
  dateOfBirth: z.string().optional().describe('YYYY-MM-DD (sanctions/PEP matching)'),
  registrationNumber: z.string().optional().describe('entity_verification: registration number to verify'),
  lei: z.string().optional().describe('entity_verification: 20-character LEI to verify or fetch'),
  entitySource: z.enum(['auto', 'live', 'mock', 'both']).optional().describe('entity_verification data source: auto = live GLEIF then mock fallback'),
  listName: z.string().optional().describe('watchlist: restrict to one list'),
  schema: z.string().optional().describe('sanctions: Person | Company | Thing'),
  threshold: z.number().min(0).max(1).optional(),
  limit: z.number().int().min(1).max(50).optional()
};

const flags = {
  entity: z.boolean().optional().describe('screening: run entity verification'),
  adverseMedia: z.boolean().optional().describe('screening: run adverse media search'),
  sanctions: z.boolean().optional().describe('screening: run sanctions screening'),
  watchlist: z.boolean().optional().describe('screening: run watchlist screening'),
  pep: z.boolean().optional().describe('screening: run politically exposed persons screening'),
  ownership: z.boolean().optional().describe('screening: run ownership (corporate hierarchy) lookup')
};

const TOOLS = [
  ['entity_verification', 'Verify a real legal entity via the GLEIF LEI registry (live, no key), falling back to a mock registry of fictional companies.'],
  ['adverse_media', 'Adverse media screening via NewsAPI.ai (live when NEWSAPI_AI_KEY / X-NewsApi-Key is provided; mock articles incl. Glencore PLC and 10 fictional companies otherwise). Structured, semi-structured (Factiva-style) or unstructured output.'],
  ['pep', 'Screen for mock Politically Exposed Persons and relatives/close associates.'],
  ['sanctions', 'Screen sanctions via OpenSanctions.org (live when OPENSANCTIONS_API_KEY is set, mock fallback otherwise).'],
  ['ownership', 'Corporate ownership (direct/ultimate parent and direct subsidiaries) from GLEIF relationship data. Not beneficial-owner (UBO) data.'],
  ['screening', 'Run several checks in one call. Set any of entity, adverseMedia, sanctions, watchlist, pep, ownership to true; returns one JSON object with a section per selected check plus overallDecision.'],
  ['risk_screening', 'Composite KYB risk screening in the Direct+ style structure: entity verification, principals, beneficial owners and per-subject PEP / sanctions / watchlist / adverse media. Inputs: name, duns, jurisdiction, dataFormat.'],
  ['watchlist', 'Screen watch lists via OpenSanctions (live when a key is provided; mock internal lists INTERNAL-HIGH-RISK, ADVERSE-MEDIA-MONITOR, JURISDICTION-RISK, EXPORT-CONTROL-MOCK otherwise).']
];

export function createServer() {
  const server = new McpServer({ name: 'mock-compliance-mcp', version: '1.0.0' });
  for (const [name, description] of TOOLS) {
    server.tool(name, description, name === 'screening' ? { ...shape, ...flags } : name === 'risk_screening' ? { ...shape, duns: z.string().optional().describe('D-U-N-S number'), jurisdiction: z.string().optional().describe('ISO-2 jurisdiction') } : shape, async (args) => {
      try {
        const { payload, outputFormat } = await execute(name, args);
        return { content: [{ type: 'text', text: render(payload, outputFormat).body }] };
      } catch (e) {
        return { isError: true, content: [{ type: 'text', text: e.message }] };
      }
    });
  }
  server.tool('list_services', 'List available services, request types, formats and watch lists.', {}, async () => ({ content: [{ type: 'text', text: JSON.stringify(catalog(), null, 2) }] }));
  return server;
}
