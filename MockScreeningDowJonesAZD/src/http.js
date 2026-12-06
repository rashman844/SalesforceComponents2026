// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from './tools.js';
import { execute, catalog } from './services.js';
import { render } from './formatters.js';
import { withKeys } from './context.js';

// Salesforce can hand over keys with quotes, whitespace or an "ApiKey "/"Bearer " prefix; strip those.
const clean = (v) => {
  let s = String(v || '');
  for (let prev; prev !== s;) { prev = s; s = s.trim().replace(/^["']+|["']+$/g, '').replace(/^(apikey|bearer|token)\s*[:=]?\s+/i, ''); }
  return s;
};
const keys = (req) => ({ openSanctions: clean(req.get('x-opensanctions-key')), newsApi: clean(req.get('x-newsapi-key')) });

const app = express();
app.use(express.json({ limit: '1mb' }));

function auth(req, res, next) {
  const token = process.env.MOCK_API_TOKEN;
  if (!token) return next();
  const given = (req.get('authorization') || '').replace(/^Bearer\s+/i, '') || req.get('x-api-key') || '';
  const a = Buffer.from(given), b = Buffer.from(token);
  if (a.length === b.length && timingSafeEqual(a, b)) return next();
  res.status(401).json({ error: 'Unauthorized' });
}

app.get('/health', (_req, res) => res.json({ status: 'ok', openSanctionsKeyConfigured: Boolean(process.env.OPENSANCTIONS_API_KEY), newsApiKeyConfigured: Boolean(process.env.NEWSAPI_AI_KEY) }));
app.get('/api/v1/services', auth, (_req, res) => res.json(catalog()));

// REST endpoint for Salesforce Apex: POST JSON body (or GET query string) to /api/v1/<service>
async function rest(req, res) {
  const raw = { ...req.query, ...(req.body || {}) };
  try {
    const { payload, outputFormat } = await withKeys(keys(req), () => execute(req.params.service, raw));
    const { contentType, body } = render(payload, outputFormat);
    res.status(200).type(contentType).send(body);
  } catch (e) {
    const err = { error: e.message, status: e.status || 500 };
    const xml = String(raw.outputFormat || '').toLowerCase() === 'xml';
    const { contentType, body } = render(err, xml ? 'xml' : 'json');
    res.status(err.status).type(contentType).send(body);
  }
}
app.post('/api/v1/:service', auth, rest);
app.get('/api/v1/:service', auth, rest);

// MCP over Streamable HTTP (stateless, JSON responses so Apex can parse them directly)
app.post('/mcp', auth, async (req, res) => {
  const server = createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await withKeys(keys(req), () => transport.handleRequest(req, res, req.body));
});
app.all('/mcp', (_req, res) => res.status(405).json({ error: 'Use POST /mcp' }));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`mock-compliance-mcp listening on :${port}`));
