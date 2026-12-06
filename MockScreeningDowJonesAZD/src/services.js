// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
import { randomUUID } from 'node:crypto';
import * as D from './data.js';
import { bestScore, decision } from './match.js';
import * as OS from './opensanctions.js';
import * as GL from './gleif.js';
import * as NA from './newsapi.js';
import { riskScreening } from './risk.js';
import { keySource, keyLength, keyShape } from './context.js';

export const SERVICES = ['entity_verification', 'adverse_media', 'pep', 'sanctions', 'watchlist', 'ownership', 'screening', 'risk_screening'];
export const REQUEST_TYPES = ['search', 'get', 'screen'];
export const DATA_FORMATS = ['structured', 'semi_structured', 'unstructured'];
export const OUTPUT_FORMATS = ['json', 'xml'];

const fmtDate = (iso) => {
  const d = new Date(iso + 'T00:00:00Z');
  return isNaN(d) ? iso : `${String(d.getUTCDate()).padStart(2, '0')} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${d.getUTCFullYear()}`;
};
const wc = (s) => `${s.split(/\s+/).length} words`;
const semiRaw = (h, body) => Object.entries(h).map(([k, v]) => `${k}   ${v}`).join('\n') + '\nTD\n' + body;

// ---------- per-service definitions ----------
const DEFS = {
  entity_verification: {
    records: () => D.ENTITIES,
    id: (r) => r.entityId,
    names: (r) => [r.legalName, ...r.aliases],
    toSemi: (r) => {
      const header = { ENTITY: r.legalName, ID: r.entityId, JURISDICTION: r.jurisdiction, REG_NO: r.registrationNumber, LEI: r.lei, STATUS: r.status, INCORPORATED: r.incorporationDate, INDUSTRY: r.industry };
      const body = `Registry extract for ${r.legalName} (${r.entityType}), registered office ${r.registeredAddress.line1}, ${r.registeredAddress.city}. ` + (r.officers.length ? `Officers: ${r.officers.map((o) => `${o.name} (${o.role})`).join('; ')}.` : 'No officers listed.');
      return { header, body, raw: semiRaw(header, body) };
    },
    toUnstr: (r) => ({ documentId: r.entityId, text: `${r.legalName} is a ${r.entityType} incorporated in ${r.jurisdiction} on ${r.incorporationDate} under registration number ${r.registrationNumber}. Its status is ${r.status.toLowerCase()} and it operates in ${r.industry}. ${r.note}` }),
    extra: (r, p) => {
      if (!p.registrationNumber && !p.country && !p.lei) return null;
      const n = (x) => String(x || '').replace(/[\s-]/g, '').toUpperCase();
      const jur = String(r.jurisdiction || '').split('-')[0].toUpperCase();
      const c = p.country ? p.country.toUpperCase() : null;
      const checks = {
        registrationNumberMatch: p.registrationNumber ? n(p.registrationNumber) === n(r.registrationNumber) : null,
        jurisdictionMatch: c ? c === jur || c === String(r.registeredAddress?.country || '').toUpperCase() : null,
        leiMatch: p.lei ? p.lei.toUpperCase() === String(r.lei || '').toUpperCase() : null
      };
      const vals = Object.values(checks).filter((v) => v !== null);
      return { fieldChecks: checks, verificationStatus: vals.every(Boolean) ? 'VERIFIED' : vals.some(Boolean) ? 'PARTIALLY_VERIFIED' : 'NOT_VERIFIED' };
    }
  },
  pep: {
    records: () => D.PEPS,
    id: (r) => r.pepId,
    names: (r) => [r.name, ...r.aliases],
    toSemi: (r) => {
      const header = { NAME: r.name, ID: r.pepId, COUNTRY: r.country, 'PEP-TIER': r.pepLevel, CATEGORY: r.category, STATUS: r.status, DOB: r.dateOfBirth, POSITION: r.position };
      const body = `${r.name} holds or held the position of ${r.position}. ` + (r.relatives.length ? `Relatives/associates: ${r.relatives.map((x) => `${x.name} (${x.relationship})`).join('; ')}. ` : '') + (r.associatedEntities.length ? `Associated entities: ${r.associatedEntities.join('; ')}.` : '');
      return { header, body, raw: semiRaw(header, body) };
    },
    toUnstr: (r) => ({ documentId: r.pepId, text: `${r.name}, born ${r.dateOfBirth}, is classified as a ${r.pepLevel} politically exposed person (${r.category}) in ${r.country}. Position: ${r.position}. Current status: ${r.status}.${r.associatedEntities.length ? ' Associated with ' + r.associatedEntities.join(', ') + '.' : ''}` })
  },
  watchlist: {
    records: (p) => (p.listName ? D.WATCHLISTS.filter((w) => w.listName === p.listName) : D.WATCHLISTS),
    id: (r) => r.watchlistEntryId,
    names: (r) => [r.entryName],
    toSemi: (r) => {
      const header = { ENTRY: r.entryName, ID: r.watchlistEntryId, LIST: r.listName, TYPE: r.entryType, RISK: r.riskLevel, COUNTRY: r.country, ADDED: r.addedDate };
      return { header, body: r.reason, raw: semiRaw(header, r.reason) };
    },
    toUnstr: (r) => ({ documentId: r.watchlistEntryId, text: `${r.entryName} was added to the ${r.listName} watch list on ${r.addedDate} with a ${r.riskLevel.toLowerCase()} risk rating. Reason: ${r.reason}.` })
  },
  adverse_media: {
    records: () => [
      ...D.ADVERSE_ENTITY_RECORDS.map((r) => ({ kind: 'ENTITY', ...r })),
      ...D.ADVERSE_INDIVIDUAL_RECORDS.map((r) => ({ kind: 'INDIVIDUAL', ...r }))
    ],
    id: (r) => r.record_id,
    names: (r) => (r.kind === 'ENTITY' ? [r.entity.name] : [r.individual, r.linked_entity]),
    toSemi: (r) => {
      let header, body;
      if (r.kind === 'ENTITY') {
        body = r.summary;
        header = { HD: r.source.headline, BY: 'Staff Reporter', WC: wc(body), PD: fmtDate(r.source.publication_date), SN: `Example ${r.source.name}`, LA: 'English', CY: r.entity.countries.join(' / '), NS: `${r.event.category_code}`, IN: r.entity.industry.join('; '), CO: r.entity.name, 'RISK-TAGS': r.risk_tags.join('; ') };
      } else {
        body = `${r.individual} is named as ${r.relationship} of ${r.linked_entity}. ${r.context}. No adverse allegation is made against the individual.`;
        header = { HD: `Governance coverage mentioning ${r.individual}`, WC: wc(body), SN: 'Example Governance Digest', LA: 'English', CO: r.linked_entity, PE: r.individual, 'RISK-TAGS': 'ASSOCIATED; NON-ADVERSE' };
      }
      return { header, body, raw: semiRaw(header, body) };
    },
    toUnstr: (r) => r.kind === 'ENTITY'
      ? { documentId: r.record_id, text: `${r.source.headline}\n\n${r.source.publication_date}. ${r.summary} Status: ${r.event.status}${r.event.status_note ? ' (' + r.event.status_note + ')' : ''}.` }
      : { documentId: r.record_id, text: `${r.individual} is named as ${r.relationship} of ${r.linked_entity} in coverage on corporate governance. ${r.context}. The article makes no allegation of wrongdoing against ${r.individual}.` }
  },
  sanctions: {
    toSemi: (r) => {
      const header = { ENTITY: r.caption, ID: r.id, SCHEMA: r.schema, SCORE: r.score ?? '', COUNTRY: [].concat(r.countries).join('; '), TOPICS: [].concat(r.topics).join('; '), DATASETS: [].concat(r.datasets).join('; '), SOURCE: r.source };
      const body = `${r.caption} (${r.schema}) appears in ${[].concat(r.datasets).join(', ')} with topics ${[].concat(r.topics).join(', ') || 'n/a'}.` + (r.birthDate ? ` Date of birth: ${r.birthDate}.` : '');
      return { header, body, raw: semiRaw(header, body) };
    },
    toUnstr: (r) => ({ documentId: r.id, text: `${r.caption}, a ${r.schema.toLowerCase()} linked to ${[].concat(r.countries).join(', ') || 'unknown jurisdiction'}, is listed in ${[].concat(r.datasets).join(', ')} (topics: ${[].concat(r.topics).join(', ') || 'n/a'}). Data source: ${r.source}.` })
  }
};

const shapeOne = (def, dataFormat, rec, extraFields = {}) => {
  if (dataFormat === 'semi_structured') return { ...extraFields, ...def.toSemi(rec) };
  if (dataFormat === 'unstructured') return { ...extraFields, ...def.toUnstr(rec) };
  return { ...extraFields, record: rec };
};

// ---------- local (mock) engine ----------
function local(service, p) {
  const def = DEFS[service];
  const limit = Math.min(Number(p.limit) || 10, 50);
  const threshold = p.threshold != null ? Number(p.threshold) : p.requestType === 'screen' ? 0.8 : 0.5;
  const all = def.records(p);
  let hits;

  if (p.requestType === 'get') {
    hits = all.filter((r) => def.id(r) === p.entityId).map((r) => ({ r, s: 1 }));
  } else if (!p.name) {
    if (p.requestType === 'screen') throw httpError(400, '"name" is required for requestType=screen');
    hits = all.map((r) => ({ r, s: null }));
  } else {
    hits = all.map((r) => ({ r, s: bestScore(p.name, def.names(r)) })).filter((x) => x.s >= threshold).sort((a, b) => b.s - a.s);
  }
  if (p.country && service !== 'adverse_media') hits = hits.filter(({ r }) => [r.country, r.jurisdiction].filter(Boolean).includes(p.country.toUpperCase()));
  hits = hits.slice(0, limit);

  let results = hits.map(({ r, s }) => {
    const f = { matchScore: s };
    if (p.requestType === 'screen') f.decision = decision(s, threshold);
    if (def.extra) Object.assign(f, def.extra(r, p) || {});
    return shapeOne(def, p.dataFormat, r, f);
  });

  // Curated multi-organisation / governance articles for adverse media
  if (service === 'adverse_media' && p.name && p.requestType !== 'get') {
    const curated = p.dataFormat === 'unstructured' ? D.CURATED_UNSTRUCTURED : p.dataFormat === 'semi_structured' ? D.CURATED_SEMI : [];
    for (const c of curated) {
      const s = bestScore(p.name, c.mentions);
      if (s >= threshold) {
        const entry = p.dataFormat === 'unstructured'
          ? { matchScore: s, documentId: c.documentId, text: c.text, mentionedEntities: c.mentions, curated: true }
          : { matchScore: s, recordId: c.recordId, header: c.header, body: c.body, raw: semiRaw(c.header, c.body), curated: true };
        if (p.requestType === 'screen') entry.decision = decision(s, threshold);
        results.push(entry);
      }
    }
  }
  return { results, extra: p.requestType === 'screen' ? { screeningDecision: results.some((x) => x.decision === 'MATCH') ? 'MATCH' : results.length ? 'POTENTIAL_MATCH' : 'NO_MATCH', threshold } : {} };
}

// ---------- sanctions + watchlist (live OpenSanctions with mock fallback) ----------
const OS_LIVE = 'opensanctions.org (live)';
const GLEIF_LIVE = 'gleif.org (live)';
const decisionBlock = (results, threshold) => ({ screeningDecision: results.some((x) => x.decision === 'MATCH') ? 'MATCH' : results.length ? 'POTENTIAL_MATCH' : 'NO_MATCH', threshold });

// Watchlists use a broad OpenSanctions dataset (env OPENSANCTIONS_WATCHLIST_DATASET, default "default").
// A lower-case listName such as "us_ofac_sdn" selects a specific OpenSanctions dataset instead.
const pepDataset = () => process.env.OPENSANCTIONS_PEP_DATASET || 'peps';
const entityDataset = () => process.env.OPENSANCTIONS_ENTITY_DATASET || 'default';
const watchDataset = (p) => (p.listName && /^[a-z0-9_]+$/.test(p.listName) ? p.listName : process.env.OPENSANCTIONS_WATCHLIST_DATASET || 'default');

// KYB records straight from OpenSanctions (company registry + sanctions/PEP-linked entities)
const ENTITY_OS = {
  toSemi: (r) => {
    const header = { ENTITY: r.caption, ID: r.id, SCHEMA: r.schema, JURISDICTION: [].concat(r.jurisdiction || r.countries).join('; '), REG_NO: r.registrationNumber || '', LEI: r.lei || '', STATUS: r.status || '', INCORPORATED: r.incorporationDate || '', TOPICS: [].concat(r.topics).join('; '), DATASETS: [].concat(r.datasets).join('; '), SOURCE: r.source };
    const body = `${r.caption} (${r.schema}) appears in ${[].concat(r.datasets).join(', ') || 'no datasets'}.` + (r.address ? ` Address: ${r.address}.` : '') + (r.aliases?.length ? ` Also known as: ${r.aliases.slice(0, 5).join('; ')}.` : '');
    return { header, body, raw: semiRaw(header, body) };
  },
  toUnstr: (r) => ({ documentId: r.id, text: `${r.caption} is a ${String(r.schema).toLowerCase()}${r.jurisdiction ? ' registered in ' + [].concat(r.jurisdiction).join(', ') : ''}${r.registrationNumber ? ' under registration number ' + r.registrationNumber : ''}${r.lei ? ' (LEI ' + r.lei + ')' : ''}. ${r.status ? 'Status: ' + r.status + '. ' : ''}${r.topics.length ? 'Risk topics: ' + r.topics.join(', ') + '. ' : 'No sanctions or risk topics recorded. '}Data source: ${r.source}.` })
};
function entityChecks(r, p) {
  if (!p.registrationNumber && !p.country && !p.lei) return {};
  const n = (x) => String(x || '').replace(/[\s-]/g, '').toUpperCase();
  const c = p.country ? p.country.toUpperCase() : null;
  const countries = [].concat(r.countries || [], r.jurisdiction || []).map((x) => String(x).toUpperCase());
  const checks = {
    registrationNumberMatch: p.registrationNumber ? (r.registrationNumber ? n(p.registrationNumber) === n(r.registrationNumber) : false) : null,
    jurisdictionMatch: c ? countries.includes(c) : null,
    leiMatch: p.lei ? n(p.lei) === n(r.lei) : null
  };
  const vals = Object.values(checks).filter((v) => v !== null);
  return { fieldChecks: checks, verificationStatus: vals.every(Boolean) ? 'VERIFIED' : vals.some(Boolean) ? 'PARTIALLY_VERIFIED' : 'NOT_VERIFIED' };
}

async function openSanctions(service, p) {
  const def = DEFS.sanctions; // live OpenSanctions records share one shape for both services
  const limit = Math.min(Number(p.limit) || 10, 50);
  const threshold = p.threshold != null ? Number(p.threshold) : 0.7;
  const isWatch = service === 'watchlist';
  const isPep = service === 'pep';
  const isEntity = service === 'entity_verification';
  if (p.requestType !== 'get' && !p.name) {
    if (isWatch && p.requestType === 'search') return local('watchlist', p); // browsing the mock lists needs no name
    throw httpError(400, '"name" is required');
  }
  if (p.requestType === 'get' && !p.entityId) throw httpError(400, '"entityId" is required');
  const dataset = isWatch ? watchDataset(p) : isPep ? pepDataset() : isEntity ? entityDataset() : undefined;
  const schema = p.schema || (isPep ? 'Person' : isEntity ? 'Company' : undefined);
  const dbg = () => ({ keySource: keySource('openSanctions', 'OPENSANCTIONS_API_KEY'), keyLength: keyLength('openSanctions', 'OPENSANCTIONS_API_KEY'), keyShape: keyShape('openSanctions', 'OPENSANCTIONS_API_KEY') });

  let recs, liveError;
  try {
    if (p.requestType === 'get') recs = await OS.liveGet(p.entityId);
    else if (p.requestType === 'screen') recs = await OS.liveMatch({ name: p.name, schema, country: p.country, dateOfBirth: p.dateOfBirth, registrationNumber: isEntity ? p.registrationNumber : undefined, lei: isEntity ? p.lei : undefined, threshold, limit, dataset });
    else recs = await OS.liveSearch({ name: p.name, limit, dataset });
    // search of a PEP / KYB dataset can return other kinds of entity; keep to the right schema family
    if (isPep) recs = recs.filter((r) => r.schema === 'Person' || (r.topics || []).some((t) => String(t).startsWith('role.')));
    if (isEntity) recs = recs.filter((r) => r.schema !== 'Person');
  } catch (e) {
    if (isEntity) throw e; // entity() decides how to fall back (GLEIF, then mock)
    if (process.env.MOCK_FALLBACK === 'false') throw httpError(502, `OpenSanctions call failed: ${e.message}`);
    liveError = e.message;
    if (isPep) {
      const m = local('pep', p);
      return { results: m.results, extra: { source: 'mock-fallback', liveError, ...dbg(), ...m.extra } };
    }
    if (isWatch) {
      const m = local('watchlist', p);
      return { results: m.results, extra: { source: 'mock-fallback', liveError, keySource: keySource('openSanctions', 'OPENSANCTIONS_API_KEY'), keyLength: keyLength('openSanctions', 'OPENSANCTIONS_API_KEY'), keyShape: keyShape('openSanctions', 'OPENSANCTIONS_API_KEY'), ...m.extra } };
    }
    const pool = D.MOCK_SANCTIONS.map((m) => ({ ...m, score: null, source: 'mock' }));
    recs = p.requestType === 'get'
      ? pool.filter((m) => m.id === p.entityId)
      : pool.map((m) => ({ ...m, score: bestScore(p.name, [m.caption, ...m.aliases]) })).filter((m) => m.score >= (p.requestType === 'screen' ? threshold : 0.5)).sort((a, b) => b.score - a.score).slice(0, limit);
  }
  const shaper = isEntity ? ENTITY_OS : def;
  const results = recs.map((r) => shapeOne(shaper, p.dataFormat, r, {
    matchScore: r.score, ...(isEntity ? { dataSource: OS_LIVE, ...entityChecks(r, p) } : {}), ...(p.requestType === 'screen' ? { decision: decision(r.score ?? 0, threshold) } : {})
  }));
  return { results, extra: { source: liveError ? 'mock-fallback' : OS_LIVE, ...dbg(), ...(isWatch || isPep || isEntity ? { dataset } : {}), ...(liveError ? { liveError } : {}), ...(p.requestType === 'screen' ? decisionBlock(results, threshold) : {}) } };
}

// ---------- adverse media (live NewsAPI.ai with mock fallback) ----------
const NA_LIVE = 'newsapi.ai (live)';
const ADVERSE_LIVE = {
  toSemi: (r) => {
    const header = { HD: r.headline, PD: r.publicationDate || '', SN: r.sourceName, LA: r.language || '', CO: r.company || '', 'RISK-TAGS': r.riskTags.join('; '), URL: r.url || '', SENTIMENT: r.sentiment ?? '' };
    return { header, body: r.body, raw: semiRaw(header, r.body) };
  },
  toUnstr: (r) => ({ documentId: r.id, text: `${r.headline}\n\n${r.publicationDate || ''} (${r.sourceName}). ${r.body}${r.url ? `\nSource: ${r.url}` : ''}` })
};

async function adverseMedia(p) {
  const limit = Math.min(Number(p.limit) || 10, 50);
  const threshold = p.threshold != null ? Number(p.threshold) : p.requestType === 'screen' ? 0.8 : 0.5;
  if (p.requestType !== 'get' && !p.name) {
    if (p.requestType === 'screen') throw httpError(400, '"name" is required for requestType=screen');
    return local('adverse_media', p); // browse mock records
  }
  let recs, liveError, adversePage = {};
  try {
    let page = {};
    if (p.requestType === 'get') recs = await NA.liveGet(p.entityId);
    else { const r = await NA.liveSearch({ name: p.name, limit }); recs = r.results; page = { totalResults: r.totalResults, page: r.page, pages: r.pages }; }
    adversePage = page;
  } catch (e) {
    if (process.env.MOCK_FALLBACK === 'false') throw httpError(502, `NewsAPI.ai call failed: ${e.message}`);
    liveError = e.message;
    const m = local('adverse_media', p);
    return { results: m.results, extra: { source: 'mock-fallback', liveError, keySource: keySource('newsApi', 'NEWSAPI_AI_KEY'), keyLength: keyLength('newsApi', 'NEWSAPI_AI_KEY'), keyShape: keyShape('newsApi', 'NEWSAPI_AI_KEY'), ...m.extra } };
  }
  const results = recs.map((r) => {
    const rec = { ...r, company: p.name || '' };
    const s = p.requestType === 'get' ? 1 : rec.nameInHeadline ? 1 : 0.85;
    return shapeOne(ADVERSE_LIVE, p.dataFormat, rec, { matchScore: s, ...(p.requestType === 'screen' ? { decision: decision(s, threshold) } : {}) });
  });
  return { results, extra: { source: NA_LIVE, ...adversePage, keySource: keySource('newsApi', 'NEWSAPI_AI_KEY'), keyLength: keyLength('newsApi', 'NEWSAPI_AI_KEY'), keyShape: keyShape('newsApi', 'NEWSAPI_AI_KEY'), ...(p.requestType === 'screen' ? decisionBlock(results, threshold) : {}) } };
}


// ---------- ownership (live GLEIF relationship data) ----------
const OWN = {
  toSemi: (r) => {
    const header = { ENTITY: r.entity?.legalName || '', LEI: r.entity?.lei || '', 'DIRECT-PARENT': r.directParent?.legalName || 'none reported', 'ULTIMATE-PARENT': r.ultimateParent?.legalName || 'none reported', CHILDREN: r.directChildrenTotal };
    const body = `${r.entity?.legalName} has ${r.directParent ? 'direct parent ' + r.directParent.legalName : 'no reported direct parent'} and ${r.ultimateParent ? 'ultimate parent ' + r.ultimateParent.legalName : 'no reported ultimate parent'}. Direct children: ${r.directChildren.map((c) => c.legalName).join('; ') || 'none reported'}.`;
    return { header, body, raw: semiRaw(header, body) };
  },
  toUnstr: (r) => ({ documentId: r.entity?.lei, text: `${r.entity?.legalName} (LEI ${r.entity?.lei}) ${r.directParent ? 'is directly owned by ' + r.directParent.legalName : 'has no reported direct parent'}${r.ultimateParent ? ' and ultimately by ' + r.ultimateParent.legalName : ''}. It has ${r.directChildrenTotal} reported direct subsidiaries${r.directChildren.length ? ' including ' + r.directChildren.map((c) => c.legalName).join(', ') : ''}. ${r.note}` })
};

async function ownership(p) {
  const limit = Math.min(Number(p.limit) || 3, 50);
  const threshold = p.threshold != null ? Number(p.threshold) : 0.8;
  const id = p.lei || p.entityId;
  if (!id && !p.name) throw httpError(400, '"name" (or "lei") is required for ownership');
  let hits = [], liveError;
  try {
    if (id && GL.looksLikeLei(id)) hits = [{ lei: id.toUpperCase(), s: 1 }];
    else if (p.name) {
      const found = await GL.liveSearch({ name: p.name, country: p.country, limit });
      hits = found.map((r) => ({ lei: r.lei, s: bestScore(p.name, [r.legalName, ...r.aliases]) })).filter((x) => x.s >= threshold).sort((a, b) => b.s - a.s).slice(0, limit);
    }
    hits = await Promise.all(hits.map(async (h) => ({ ...h, rec: await GL.liveOwnership(h.lei, { childLimit: Number(p.childLimit) || 10 }) })));
  } catch (e) {
    if (process.env.MOCK_FALLBACK === 'false') throw httpError(502, `GLEIF call failed: ${e.message}`);
    liveError = e.message; hits = [];
  }
  const results = hits.map((h) => shapeOne(OWN, p.dataFormat, h.rec, { matchScore: h.s, ...(p.requestType === 'screen' ? { decision: decision(h.s, threshold) } : {}) }));
  return { results, extra: { source: liveError ? 'mock-fallback' : GLEIF_LIVE, ...(liveError ? { liveError } : {}), ...(p.requestType === 'screen' ? decisionBlock(results, threshold) : {}) } };
}

// ---------- combined screening: several services in one call, one JSON object keyed by service ----------
const SECTIONS = { entity: 'entity_verification', adverseMedia: 'adverse_media', sanctions: 'sanctions', watchlist: 'watchlist', pep: 'pep', ownership: 'ownership' };
const SECTION_ALIASES = { entity: 'entity', entityverification: 'entity', adversemedia: 'adverseMedia', sanctions: 'sanctions', watchlist: 'watchlist', watchlists: 'watchlist', pep: 'pep', peps: 'pep', politicallyexposedpersons: 'pep', politicallyexposedperson: 'pep', ownership: 'ownership' };
const truthy = (v) => v === true || ['true', 'yes', 'y', '1', 'on'].includes(String(v ?? '').trim().toLowerCase());
const ENVELOPE = ['service', 'requestType', 'dataFormat', 'outputFormat', 'requestId', 'timestamp', 'query', 'notice'];
const RANK = { NO_MATCH: 0, POTENTIAL_MATCH: 1, MATCH: 2 };

async function screening(raw, p) {
  const selected = [];
  for (const [k, v] of Object.entries(raw)) {
    const section = SECTION_ALIASES[String(k).toLowerCase().replace(/[^a-z]/g, '')];
    if (section && truthy(v) && !selected.includes(section)) selected.push(section);
  }
  if (!selected.length) throw httpError(400, `Select at least one of: ${Object.keys(SECTIONS).join(', ')} (set to true)`);
  if (!p.name && !p.lei) throw httpError(400, '"name" (or "lei" for entity/ownership) is required');
  const shared = { ...p, requestType: raw.requestType ? p.requestType : 'screen' };
  for (const k of Object.keys(raw)) if (SECTION_ALIASES[String(k).toLowerCase().replace(/[^a-z]/g, '')]) delete shared[k];

  const out = await Promise.all(selected.map(async (section) => {
    try {
      const { payload } = await runService(SECTIONS[section], shared);
      const body = { ...payload }; for (const k of ENVELOPE) delete body[k];
      return [section, body];
    } catch (e) {
      return [section, { error: e.message, status: e.status || 500, resultCount: 0, results: [] }];
    }
  }));
  const sections = Object.fromEntries(out);
  const decisions = out.map(([, b]) => b.screeningDecision).filter(Boolean);
  const overall = decisions.reduce((a, d) => (RANK[d] > RANK[a] ? d : a), 'NO_MATCH');
  return {
    service: 'screening', requestType: shared.requestType, dataFormat: p.dataFormat, outputFormat: p.outputFormat,
    requestId: randomUUID(), timestamp: new Date().toISOString(),
    mock: out.every(([, b]) => b.mock !== false),
    query: { name: p.name ?? null, country: p.country ?? null, dateOfBirth: p.dateOfBirth ?? null, lei: p.lei ?? null, registrationNumber: p.registrationNumber ?? null },
    selected, overallDecision: overall,
    ...sections,
    notice: 'Synthetic test data except results labelled live (GLEIF / OpenSanctions / NewsAPI.ai). Not for real compliance decisions.'
  };
}

// ---------- entity verification / KYB (live OpenSanctions, then GLEIF, then mock) ----------
async function entity(p) {
  const def = DEFS.entity_verification;
  const mode = String(p.entitySource || process.env.ENTITY_SOURCE || 'auto').toLowerCase(); // auto | live | mock | both
  const limit = Math.min(Number(p.limit) || 10, 50);
  const threshold = p.threshold != null ? Number(p.threshold) : p.requestType === 'screen' ? 0.8 : 0.5;
  const id = p.entityId || p.lei;
  if (p.requestType === 'get' && !id) throw httpError(400, '"entityId" (or "lei") is required for requestType=get');

  // 1) OpenSanctions (primary KYB source) unless the caller forces gleif/mock
  let osError;
  if (['auto', 'live', 'both', 'opensanctions'].includes(mode) && !(p.requestType === 'get' && GL.looksLikeLei(id))) {
    try {
      const o = await openSanctions('entity_verification', p);
      if (o.results.length || mode === 'opensanctions') return { results: o.results, extra: { ...o.extra, entitySource: mode } };
    } catch (e) {
      osError = e.message;
      if (mode === 'opensanctions') {
        if (process.env.MOCK_FALLBACK === 'false') throw httpError(502, `OpenSanctions call failed: ${e.message}`);
        return { results: [], extra: { source: 'mock-fallback', entitySource: mode, liveError: e.message, ...(p.requestType === 'screen' ? decisionBlock([], threshold) : {}) } };
      }
    }
  }

  // 2) GLEIF, then 3) mock
  let live = [], liveError = osError;
  if (mode !== 'mock' && mode !== 'opensanctions') {
    try {
      if (p.requestType === 'get') { if (GL.looksLikeLei(id)) live = await GL.liveGet(id.toUpperCase()); }
      else if (p.name) {
        const recs = await GL.liveSearch({ name: p.name, country: p.country, limit });
        live = recs.map((r) => ({ r, s: bestScore(p.name, [r.legalName, ...r.aliases]) })).filter((x) => x.s >= threshold).sort((a, b) => b.s - a.s).slice(0, limit).map((x) => ({ ...x.r, _score: x.s }));
      }
    } catch (e) {
      liveError = e.message;
      if (mode === 'live') throw httpError(502, `GLEIF call failed: ${e.message}`);
    }
  }
  const liveResults = live.map((r) => {
    const s = r._score ?? 1;
    const { _score, ...rec } = r;
    const f = { matchScore: s, dataSource: 'gleif.org (live)' };
    if (p.requestType === 'screen') f.decision = decision(s, threshold);
    Object.assign(f, def.extra(rec, p) || {});
    return shapeOne(def, p.dataFormat, rec, f);
  });

  const useMock = mode === 'mock' || mode === 'both' || (mode === 'auto' && liveResults.length === 0);
  let mockResults = [];
  if (useMock) {
    mockResults = local('entity_verification', p).results.map((x) => ({ ...x, dataSource: 'mock (synthetic)' }));
  }
  const results = [...liveResults, ...mockResults].slice(0, limit + mockResults.length);
  const source = liveResults.length && mockResults.length ? 'mixed' : liveResults.length ? 'gleif.org (live)' : liveError ? 'mock-fallback' : 'mock';
  const dec = p.requestType === 'screen' ? { screeningDecision: results.some((x) => x.decision === 'MATCH') ? 'MATCH' : results.length ? 'POTENTIAL_MATCH' : 'NO_MATCH', threshold } : {};
  return { results, extra: { source, entitySource: mode, ...(osError ? { openSanctionsError: osError } : {}), ...(liveError && liveError !== osError ? { liveError } : {}), ...dec } };
}

export function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

const ALIASES = { semi: 'semi_structured', 'semi-structured': 'semi_structured', semistructured: 'semi_structured', struct: 'structured', unstruct: 'unstructured', verify: 'screen', lookup: 'get', pep_screening: 'pep', sanctions_screening: 'sanctions', watchlist_screening: 'watchlist', watch_list: 'watchlist', multi: 'screening', risk: 'risk_screening', riskscreening: 'risk_screening', kyb: 'risk_screening', multi_search: 'screening', combined: 'screening' };
const canon = (v) => { const s = String(v ?? '').trim().toLowerCase(); return ALIASES[s] || s; };

export function normalizeParams(raw) {
  const p = { ...raw };
  p.requestType = canon(raw.requestType || 'search');
  p.dataFormat = canon(raw.dataFormat || raw.format || raw.structureType || 'structured');
  p.outputFormat = canon(raw.outputFormat || 'json');
  return p;
}

async function runService(service, p) {
  const { results, extra } = service === 'sanctions' || service === 'watchlist' || service === 'pep' ? await openSanctions(service, p) : service === 'adverse_media' ? await adverseMedia(p) : service === 'ownership' ? await ownership(p) : service === 'entity_verification' ? await entity(p) : local(service, p);
  const payload = {
    service, requestType: p.requestType, dataFormat: p.dataFormat, outputFormat: p.outputFormat,
    requestId: randomUUID(), timestamp: new Date().toISOString(), mock: ![OS_LIVE, NA_LIVE, GLEIF_LIVE].includes(extra.source),
    query: { name: p.name ?? null, entityId: p.entityId ?? null, country: p.country ?? null, dateOfBirth: p.dateOfBirth ?? null, lei: p.lei ?? null, listName: p.listName ?? null },
    ...extra, resultCount: results.length, results,
    notice: 'Synthetic test data except results labelled live (GLEIF / OpenSanctions / NewsAPI.ai). Not for real compliance decisions.'
  };
  return { payload, outputFormat: p.outputFormat };
}

export async function execute(serviceName, raw) {
  const service = canon(serviceName);
  if (!SERVICES.includes(service)) throw httpError(404, `Unknown service "${serviceName}". Valid: ${SERVICES.join(', ')}`);
  const p = normalizeParams(raw);
  if (!REQUEST_TYPES.includes(p.requestType)) throw httpError(400, `requestType must be one of ${REQUEST_TYPES.join(', ')}`);
  if (!DATA_FORMATS.includes(p.dataFormat)) throw httpError(400, `dataFormat must be one of ${DATA_FORMATS.join(', ')}`);
  if (!OUTPUT_FORMATS.includes(p.outputFormat)) throw httpError(400, `outputFormat must be one of ${OUTPUT_FORMATS.join(', ')}`);
  if (service === 'risk_screening') return { payload: await riskScreening(raw, p, httpError), outputFormat: p.outputFormat };
  if (service === 'screening') return { payload: await screening(raw, p), outputFormat: p.outputFormat };
  if (p.requestType === 'get' && !p.entityId) throw httpError(400, '"entityId" is required for requestType=get');
  return runService(service, p);
}

export const catalog = () => ({
  services: SERVICES, requestTypes: REQUEST_TYPES, dataFormats: DATA_FORMATS, outputFormats: OUTPUT_FORMATS,
  parameters: { name: 'string', entityId: 'string (required for get)', country: 'ISO-2', dateOfBirth: 'YYYY-MM-DD', registrationNumber: 'entity_verification screen', 'entity, adverseMedia, sanctions, watchlist, pep, ownership': 'screening: set any to true to run those searches in one call', lei: 'entity_verification: LEI to verify or fetch', entitySource: 'entity_verification: auto (OpenSanctions, then GLEIF, then mock; default) | opensanctions | live | mock | both', listName: 'watchlist: mock list name, or a lower-case OpenSanctions dataset id (e.g. us_ofac_sdn)', threshold: '0-1', limit: '1-50', schema: 'sanctions: Person|Company|Thing' },
  watchLists: [...new Set(D.WATCHLISTS.map((w) => w.listName))]
});
