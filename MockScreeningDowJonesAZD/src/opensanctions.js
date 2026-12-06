// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
// Thin OpenSanctions client. The API key comes from the request context (X-OpenSanctions-Key header, e.g. a Salesforce
// Named Credential) or the OPENSANCTIONS_API_KEY env var. It is never logged or returned.
import { requestKey, unresolvedMergeField, MERGE_FIELD_ERROR } from './context.js';
const base = () => (process.env.OPENSANCTIONS_BASE_URL || 'https://api.opensanctions.org').replace(/\/$/, '');
const defaultDataset = () => process.env.OPENSANCTIONS_DATASET || 'sanctions';

function headers() {
  const key = requestKey('openSanctions') || process.env.OPENSANCTIONS_API_KEY;
  if (!key) throw new Error('OPENSANCTIONS_API_KEY is not set');
  if (unresolvedMergeField(key)) throw new Error(MERGE_FIELD_ERROR);
  return { Authorization: `ApiKey ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' };
}

async function call(url, init = {}) {
  const res = await fetch(url, { ...init, headers: { ...headers(), ...(init.headers || {}) }, signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`OpenSanctions HTTP ${res.status}`);
  return res.json();
}

const first = (v) => (Array.isArray(v) ? v[0] : v);
export function normalizeEntity(e, score) {
  const p = e.properties || {};
  return {
    id: e.id,
    caption: e.caption,
    schema: e.schema,
    score: score ?? e.score ?? null,
    countries: p.country || p.nationality || p.jurisdiction || [],
    topics: p.topics || [],
    birthDate: first(p.birthDate) || null,
    aliases: p.alias || [],
    datasets: e.datasets || [],
    programs: p.program || p.programId || [],
    registrationNumber: first(p.registrationNumber) || first(p.idNumber) || null,
    lei: first(p.leiCode) || null,
    incorporationDate: first(p.incorporationDate) || null,
    status: first(p.status) || null,
    address: first(p.address) || null,
    jurisdiction: first(p.jurisdiction) || first(p.country) || null,
    position: p.position || [],
    listedOn: e.first_seen || null,
    lastChange: e.last_change || null,
    source: 'opensanctions.org'
  };
}

export async function liveMatch({ name, schema, country, dateOfBirth, registrationNumber, lei, threshold = 0.7, limit = 5, dataset = defaultDataset() }) {
  const props = { name: [name] };
  if (registrationNumber) props.registrationNumber = [registrationNumber];
  if (lei) props.leiCode = [lei];
  if (country) props.country = [country];
  if (dateOfBirth) props.birthDate = [dateOfBirth];
  const q = new URLSearchParams({ threshold: String(threshold), limit: String(limit), algorithm: 'best' });
  const data = await call(`${base()}/match/${encodeURIComponent(dataset)}?${q}`, {
    method: 'POST',
    body: JSON.stringify({ queries: { q1: { schema: schema || 'Thing', properties: props } } })
  });
  const r = data.responses?.q1;
  return (r?.results || []).map((e) => normalizeEntity(e, e.score));
}

export async function liveSearch({ name, limit = 10, dataset = defaultDataset() }) {
  const q = new URLSearchParams({ q: name, limit: String(limit) });
  const data = await call(`${base()}/search/${encodeURIComponent(dataset)}?${q}`);
  return (data.results || []).map((e) => normalizeEntity(e));
}

export async function liveGet(id) {
  const e = await call(`${base()}/entities/${encodeURIComponent(id)}`);
  return [normalizeEntity(e)];
}

// Raw (un-normalised) calls used by the composite risk screening, which needs properties and nested relations.
export async function matchRaw({ name, schema, country, dateOfBirth, duns, registrationNumber, lei, threshold = 0.7, limit = 5, dataset = 'default' }) {
  const props = { name: [name] };
  if (country) props.country = [country];
  if (dateOfBirth) props.birthDate = [dateOfBirth];
  if (duns) props.dunsCode = [duns];
  if (registrationNumber) props.registrationNumber = [registrationNumber];
  if (lei) props.leiCode = [lei];
  const q = new URLSearchParams({ threshold: String(threshold), limit: String(limit), algorithm: 'best' });
  const data = await call(`${base()}/match/${encodeURIComponent(dataset)}?${q}`, {
    method: 'POST',
    body: JSON.stringify({ queries: { q1: { schema: schema || 'Thing', properties: props } } })
  });
  return data.responses?.q1?.results || [];
}

export const getRaw = (id) => call(`${base()}/entities/${encodeURIComponent(id)}?nested=true`);
