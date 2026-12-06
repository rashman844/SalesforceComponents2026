// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
// Real legal-entity lookups via the GLEIF public API (https://api.gleif.org). No API key required.
// Rate limit: 60 requests/minute per IP, so results are cached briefly.
const base = () => (process.env.GLEIF_BASE_URL || 'https://api.gleif.org/api/v1').replace(/\/$/, '');
const cache = new Map();
const TTL = 5 * 60 * 1000;

async function getJson(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < TTL) return hit.v;
  const res = await fetch(url, { headers: { Accept: 'application/vnd.api+json' }, signal: AbortSignal.timeout(10000) });
  if (res.status === 404) return { data: [] };
  if (!res.ok) throw new Error(`GLEIF HTTP ${res.status}`);
  const v = await res.json();
  cache.set(url, { v, t: Date.now() });
  return v;
}

const addr = (a) => a ? { line1: (a.addressLines || []).join(', '), city: a.city || null, region: a.region || null, postalCode: a.postalCode || null, country: a.country || null } : null;

export function normalizeLeiRecord(rec) {
  const a = rec.attributes || {};
  const e = a.entity || {};
  const reg = a.registration || {};
  const aliases = [...(e.otherNames || []), ...(e.transliteratedOtherNames || [])].map((n) => n.name).filter(Boolean);
  return {
    entityId: a.lei || rec.id,
    legalName: e.legalName?.name || null,
    aliases,
    entityType: e.legalForm?.id || e.legalForm?.other || e.category || null,
    jurisdiction: e.jurisdiction || e.legalAddress?.country || null,
    registrationNumber: e.registeredAs || null,
    registrationAuthority: e.registeredAt?.id || e.registeredAt?.other || null,
    lei: a.lei || rec.id,
    status: e.status || null,
    incorporationDate: e.creationDate ? String(e.creationDate).slice(0, 10) : null,
    registeredAddress: addr(e.legalAddress),
    headquartersAddress: addr(e.headquartersAddress),
    industry: e.category || null,
    officers: [],
    leiRegistration: {
      status: reg.status || null,
      initialRegistrationDate: reg.initialRegistrationDate || null,
      lastUpdateDate: reg.lastUpdateDate || null,
      nextRenewalDate: reg.nextRenewalDate || null,
      corroborationLevel: reg.corroborationLevel || null,
      managingLou: reg.managingLou || null
    },
    synthetic: false,
    dataSource: 'gleif.org (live)',
    note: 'Real LEI reference data from GLEIF (self-reported by the entity and validated by its LEI issuer).'
  };
}

export async function liveSearch({ name, country, limit = 10 }) {
  const q = new URLSearchParams();
  q.set('filter[entity.legalName]', name);
  if (country) q.set('filter[entity.legalAddress.country]', country.toUpperCase()); // must be ISO-2
  q.set('page[size]', String(Math.min(Math.max(limit * 3, 10), 50))); // over-fetch; we re-rank locally
  const data = await getJson(`${base()}/lei-records?${q}`);
  return (data.data || []).map(normalizeLeiRecord);
}

export async function liveGet(lei) {
  const data = await getJson(`${base()}/lei-records/${encodeURIComponent(lei)}`);
  const d = data.data;
  return d && !Array.isArray(d) ? [normalizeLeiRecord(d)] : [];
}

export const looksLikeLei = (s) => /^[A-Z0-9]{18}[0-9]{2}$/i.test(String(s || ''));

// ---------- ownership: GLEIF "Level 2" relationship data (who owns whom) ----------
// This is the corporate consolidation hierarchy (direct / ultimate parent, direct children) that entities
// self-report to GLEIF. It is NOT beneficial-owner (UBO) data and has no individual shareholders.
export async function liveOwnership(lei, { childLimit = 10 } = {}) {
  const L = encodeURIComponent(lei);
  const root = `${base()}/lei-records/${L}`;
  const one = async (path) => { const d = await getJson(`${root}/${path}`); return d.data && !Array.isArray(d.data) ? normalizeLeiRecord(d.data) : null; };
  const exception = async (path) => { try { const d = await getJson(`${root}/${path}`); return d.data && !Array.isArray(d.data) ? d.data.attributes?.reason || null : null; } catch { return null; } };
  const [self, directParent, ultimateParent, kids, directEx, ultimateEx] = await Promise.all([
    one(''), one('direct-parent'), one('ultimate-parent'),
    getJson(`${root}/direct-children?page[size]=${Math.min(Math.max(childLimit, 1), 50)}`),
    exception('direct-parent-reporting-exception'), exception('ultimate-parent-reporting-exception')
  ]);
  const slim = (r) => r && { lei: r.lei, legalName: r.legalName, jurisdiction: r.jurisdiction, status: r.status, registrationNumber: r.registrationNumber };
  return {
    entity: slim(self),
    directParent: slim(directParent),
    ultimateParent: slim(ultimateParent),
    directChildren: (kids.data || []).map((k) => slim(normalizeLeiRecord(k))),
    directChildrenTotal: kids.meta?.pagination?.total ?? (kids.data || []).length,
    parentReportingExceptions: { direct: directEx, ultimate: ultimateEx },
    dataSource: 'gleif.org (live)',
    note: 'GLEIF Level 2 corporate-hierarchy data (self-reported). Not beneficial-owner (UBO) data.'
  };
}
