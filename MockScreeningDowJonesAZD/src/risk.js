// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
// Composite risk screening in the shape of the D&B Direct+ style response (see README "Risk screening").
// Input: name, duns, jurisdiction (country), dataFormat. Sources: OpenSanctions (entity, relations, PEP, sanctions,
// watchlist), NewsAPI.ai (adverse media), GLEIF (fallback entity + corporate parents). Nothing is mocked here: a source
// that fails is reported under screening.dataSources and its checks return no hits.
import { randomUUID } from 'node:crypto';
import * as OS from './opensanctions.js';
import * as GL from './gleif.js';
import * as NA from './newsapi.js';

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const first = (v) => arr(v)[0];
const objs = (v) => arr(v).filter((x) => x && typeof x === 'object');
const up = (s) => (s ? String(s).toUpperCase() : null);
const entityDs = () => process.env.OPENSANCTIONS_ENTITY_DATASET || 'default';
const screenDs = () => process.env.OPENSANCTIONS_RISK_DATASET || 'default';

const isPepTopic = (t) => t === 'role.pep' || t === 'role.rca';
const isSanctionTopic = (t) => t === 'sanction' || t === 'sanction.linked' || t === 'sanction.counter';
const PROFILE = (topics) => {
  if (topics.some(isSanctionTopic)) return { level1: 'Sanctions Lists', level2: 'Sanctions Lists', level3: 'Sanctions Lists' };
  if (topics.includes('debarment') || topics.includes('export.risk')) return { level1: 'Other Official Lists', level2: 'Trade Debarment', level3: 'Export Control' };
  if (topics.some((t) => t.startsWith('crime'))) return { level1: 'Other Exclusion Lists', level2: 'Financial Crime', level3: topics.find((t) => t.startsWith('crime')) };
  return { level1: 'Other Official Lists', level2: topics[0] || 'Watchlist', level3: topics[0] || 'Watchlist' };
};
const ALLEGATION = {
  FRAUD: ['Financial Crime', 'Fraud'], BRIBERY_CORRUPTION: ['Financial Crime', 'Bribery and Corruption'], MONEY_LAUNDERING: ['Financial Crime', 'Money Laundering'],
  SANCTIONS: ['Sanctions', 'Sanctions Related'], INVESTIGATION: ['Regulatory', 'Investigation'], LITIGATION_PENALTY: ['Regulatory', 'Litigation or Penalty'],
  ENVIRONMENTAL_LABOUR: ['Regulatory', 'Environmental or Labour Violations'], MISCONDUCT: ['Competitive/Financial', 'Misconduct']
};

// ---------- entity verification ----------
const addr = (a, c) => (a || c) ? { streetAddress: a ? { line1: a } : undefined, addressCountry: c ? { isoAlpha2Code: up(c) } : undefined } : undefined;

function candidateFromOs(e, score, inDuns) {
  const p = e.properties || {};
  const cc = first(p.jurisdiction) || first(p.country);
  return {
    id: e.id, source: 'opensanctions', score, lei: first(p.leiCode) || null, topics: p.topics || [],
    duns: first(p.dunsCode) || inDuns || null,
    org: {
      primaryName: e.caption,
      tradeStyleNames: arr(p.alias).slice(0, 3).map((name, i) => ({ name, priority: i + 1 })),
      dunsControlStatus: { operatingStatus: { description: first(p.status) || 'Unknown' } },
      primaryAddress: addr(first(p.address), cc),
      registrationNumbers: first(p.registrationNumber) ? [{ registrationNumber: first(p.registrationNumber), typeDescription: 'Company registration number' }] : [],
      websiteAddress: arr(p.website).slice(0, 2).map((url) => ({ url })),
      incorporationDate: first(p.incorporationDate) || undefined
    }
  };
}
function candidateFromGleif(r, score, inDuns) {
  return {
    id: r.lei, source: 'gleif', score, lei: r.lei, topics: [], duns: inDuns || null,
    org: {
      primaryName: r.legalName, tradeStyleNames: arr(r.aliases).slice(0, 3).map((name, i) => ({ name, priority: i + 1 })),
      dunsControlStatus: { operatingStatus: { description: r.status || 'Unknown' } },
      primaryAddress: addr(r.registeredAddress?.line1, r.registeredAddress?.country || r.jurisdiction),
      registrationNumbers: r.registrationNumber ? [{ registrationNumber: r.registrationNumber, typeDescription: 'Company registration number' }] : [],
      incorporationDate: r.incorporationDate
    }
  };
}

async function verifyEntity(p, sources) {
  let cands = [];
  try {
    const hits = await OS.matchRaw({ name: p.name, schema: 'Company', country: p.country, duns: p.duns, dataset: entityDs(), threshold: 0.6, limit: 3 });
    cands = hits.filter((h) => h.schema !== 'Person').map((h) => candidateFromOs(h, h.score, p.duns));
    sources.push({ provider: 'opensanctions.org', purpose: 'entity verification, relations, screening', status: 'ok' });
  } catch (e) { sources.push({ provider: 'opensanctions.org', purpose: 'entity verification, relations, screening', status: 'error', error: e.message }); }
  if (!cands.length) {
    try {
      const { bestScore } = await import('./match.js');
      const recs = await GL.liveSearch({ name: p.name, country: p.country, limit: 5 });
      cands = recs.map((r) => ({ r, s: bestScore(p.name, [r.legalName, ...arr(r.aliases)]) })).filter((x) => x.s >= 0.6).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => candidateFromGleif(x.r, x.s, p.duns));
      sources.push({ provider: 'gleif.org', purpose: 'entity verification fallback', status: 'ok' });
    } catch (e) { sources.push({ provider: 'gleif.org', purpose: 'entity verification fallback', status: 'error', error: e.message }); }
  }
  const best = cands[0];
  const conf = best ? Math.max(1, Math.round(best.score * 10)) : 0;
  const dunsOk = p.duns && best?.duns ? String(best.duns) === String(p.duns) : null;
  const status = !best ? 'NOT_VERIFIED' : conf >= 7 && dunsOk !== false ? 'VERIFIED' : conf >= 5 ? 'PARTIALLY_VERIFIED' : 'NOT_VERIFIED';
  const o = best?.org;
  return {
    best,
    section: {
      candidatesMatchedQuantity: cands.length,
      matchDataCriteria: p.duns ? 'DUNS, Name and Country Lookup' : p.country ? 'Name and Country Lookup' : 'Name Lookup',
      inquiryDetail: { name: p.name, duns: p.duns || null, countryCode: up(p.country), customerReference: p.customerReference || null },
      cleanseAndStandardizeInformation: o ? { standardizedName: up(o.primaryName), standardizedAddress: o.primaryAddress || null } : null,
      matchCandidates: cands.map((c, i) => ({
        displaySequence: i + 1,
        matchQualityInformation: { confidenceCode: Math.max(1, Math.round(c.score * 10)), nameMatchScore: Math.round(c.score * 1000) / 10, matchGradeComponents: [{ componentType: 'Name', componentRating: c.score >= 0.9 ? 'A' : c.score >= 0.75 ? 'B' : 'F' }] },
        organization: { duns: c.duns, lei: c.lei, ...c.org },
        dataSource: c.source
      })),
      verificationResult: {
        status,
        basis: best ? `confidenceCode ${conf} (${best.source}); ${dunsOk === null ? 'no DUNS comparison' : dunsOk ? 'DUNS matches' : 'DUNS differs from the supplied value'}; operatingStatus ${o.dunsControlStatus.operatingStatus.description}` : 'no candidate found'
      }
    }
  };
}

// ---------- principals and beneficial owners (OpenSanctions relations, GLEIF corporate parents) ----------
const person = (e) => { const p = e.properties || {}; return { id: e.id, isPerson: e.schema === 'Person', name: e.caption, birthDate: first(p.birthDate) || null, nationality: up(first(p.nationality) || first(p.citizenship) || first(p.country)), country: up(first(p.country)), duns: first(p.dunsCode) || null, lei: first(p.leiCode) || null }; };
const pct = (v) => { const n = parseFloat(String(first(v) ?? '').replace('%', '')); return Number.isFinite(n) ? (n <= 1 && String(first(v)).includes('.') ? Math.round(n * 1000) / 10 : n) : null; };

async function relations(best, sources) {
  const out = { principals: [], owners: [], parents: null };
  if (best?.source === 'opensanctions') {
    try {
      const e = await OS.getRaw(best.id);
      const p = e.properties || {};
      for (const d of objs(p.directorshipOrganization)) {
        for (const who of objs(d.properties?.director)) {
          if (who.schema !== 'Person') continue;
          out.principals.push({ ...person(who), title: first(d.properties?.role) || 'Director', start: first(d.properties?.startDate) || null });
        }
      }
      for (const o of objs(p.ownershipAsset)) {
        for (const who of objs(o.properties?.owner)) out.owners.push({ ...person(who), percentage: pct(o.properties?.percentage), start: first(o.properties?.startDate) || null, ownershipType: first(o.properties?.ownershipType) || null });
      }
      sources.push({ provider: 'opensanctions.org', purpose: 'principals and ownership relations', status: 'ok' });
    } catch (e) { sources.push({ provider: 'opensanctions.org', purpose: 'principals and ownership relations', status: 'error', error: e.message }); }
  }
  if (best?.lei) {
    try {
      const g = await GL.liveOwnership(best.lei, { childLimit: 1 });
      out.parents = g;
      sources.push({ provider: 'gleif.org', purpose: 'corporate parents', status: 'ok' });
    } catch (e) { sources.push({ provider: 'gleif.org', purpose: 'corporate parents', status: 'error', error: e.message }); }
  }
  const seen = new Set();
  const dedupe = (l) => l.filter((x) => { const k = x.id || x.name; if (seen.has(k)) return false; seen.add(k); return true; });
  out.principals = dedupe(out.principals); seen.clear(); out.owners = dedupe(out.owners);
  const gp = out.parents;
  if (gp && !out.owners.some((o) => !o.isPerson)) {
    for (const [kind, par] of [['direct parent', gp.directParent], ['ultimate parent', gp.ultimateParent]]) {
      if (par && !out.owners.some((o) => o.lei === par.lei)) out.owners.push({ id: par.lei, isPerson: false, name: par.legalName, lei: par.lei, country: par.jurisdiction, percentage: null, gleifRelationship: kind });
    }
  }
  return out;
}

// ---------- screening of one subject ----------
async function screenSubject(s, p, sources) {
  const res = { hits: [], media: [], errors: [] };
  const person = s.isPerson;
  try {
    const hits = await OS.matchRaw({ name: s.name, schema: person ? 'Person' : 'Company', country: s.country || (s.role === 'ENTITY' ? p.country : undefined), dateOfBirth: person ? s.birthDate : undefined, duns: s.duns, dataset: screenDs(), threshold: Number(p.threshold) || 0.7, limit: 5 });
    res.hits = hits;
  } catch (e) { res.errors.push(`OpenSanctions: ${e.message}`); }
  try {
    const r = await NA.liveSearch({ name: s.name, limit: Number(p.mediaLimit) || 10 });
    res.media = r.results.filter((a) => a.riskTags.length);
    res.mediaTotal = r.totalResults;
  } catch (e) { res.errors.push(`NewsAPI.ai: ${e.message}`); }
  return res;
}

const mediaItem = (a, i) => {
  const [l1, l2] = ALLEGATION[a.riskTags[0]] || ['Other', a.riskTags[0]];
  const d = String(a.publicationDate || '').slice(0, 10);
  const [y, m, dd] = d.split('-').map(Number);
  return {
    itemID: String(i + 1), headline: a.headline, snippet: String(a.body || '').replace(/\s+/g, ' ').slice(0, 300), publicationDate: d || null,
    sourceName: a.sourceName, sourceUrl: a.url,
    reportedAllegations: { level1: l1, level2: l2, allRiskTags: a.riskTags, hasGovernmentAction: a.riskTags.some((t) => t === 'INVESTIGATION' || t === 'LITIGATION_PENALTY') },
    mediaSources: [{ sourceName: a.sourceName, language: a.language, year: y || null, month: m || null, day: dd || null, references: a.url ? [{ referenceType: 'apiUrl', reference: a.url }] : [] }]
  };
};

function entityRecord(h, s, media) {
  const p = h.properties || {};
  const topics = arr(p.topics);
  const pepTopics = topics.filter(isPepTopic), sanc = topics.some(isSanctionTopic);
  const other = topics.filter((t) => !isPepTopic(t) && !t.startsWith('role.'));
  const isPerson = h.schema === 'Person';
  const names = [{ nameType: 'Primary Name', fullName: h.caption }, ...arr(p.alias).slice(0, 5).map((n) => ({ nameType: 'Also Known As', fullName: n }))];
  const dob = arr(p.birthDate);
  const riskScore = Math.max(sanc ? 100 : 0, other.length ? 55 : 0, pepTopics.includes('role.pep') ? 60 : 0, pepTopics.includes('role.rca') ? 40 : 0);
  const ctry = arr(p.country).map(up);
  const rec = {
    entityID: h.id, isPerson, riskScore,
    riskography: [sanc && 'Listed on a sanctions list', other.length && `Official/exclusion list topics: ${other.join(', ')}`, pepTopics.includes('role.pep') && 'Politically exposed person', pepTopics.includes('role.rca') && 'Relative or close associate of a PEP'].filter(Boolean).join('. ') || 'Matched an OpenSanctions entity',
    matchQuality: { matchScore: Math.round((h.score ?? 0) * 10000) / 10000, searchPrecision: { precision: (h.score ?? 0) >= 0.9 ? 'PRECISE' : 'LOOSE' } },
    ...(isPerson ? { birthDate: dob, birthDateMatch: s.birthDate ? (dob.some((d) => String(d).startsWith(String(s.birthDate).slice(0, 4))) ? 'ExactMatch' : 'NoMatch') : null, gender: first(p.gender) || null, personNames: names } : { duns: first(p.dunsCode) || s.duns || null, organizationNames: names.map((n) => ({ nameType: n.nameType, name: n.fullName })) }),
    isAddressMatch: s.country ? ctry.includes(up(s.country)) : null,
    pep: pepTopics.length ? { isFormer: null, pepType: pepTopics.includes('role.rca') ? 'Relative or Close Associate' : (s.country && ctry.length ? (ctry.includes(up(s.country)) ? 'Domestic PEP' : 'Foreign PEP') : 'PEP') } : null,
    roles: arr(p.position).slice(0, 5).map((title) => ({ category: 'Political', roleType: 'Not stated', title, jurisdiction: ctry[0] || null })),
    matchedProfiles: {
      entityType: isPerson ? 'Person' : 'Entity', reviewDate: h.last_change || null,
      countryReferences: ctry.map((c) => ({ referenceType: 'Country', isoAlpha2Code: c })),
      ...(topics.some((t) => !t.startsWith('role.')) || sanc ? { watchListContent: { status: 'Active', riskProfiles: PROFILE(topics), ...(sanc ? { sanctionReferences: arr(h.datasets).map((d) => ({ providerName: d, reference: h.id, status: 'Active' })) } : {}), dataProviders: arr(h.datasets).map((d) => ({ sourceName: d })), notes: first(p.notes) || null, notice: 'Sourced from OpenSanctions.org' } } : {}),
      ...(media ? { adverseMediaContent: media } : {})
    },
    sources: [{ sourceName: 'OpenSanctions', urlReferences: [{ url: `https://www.opensanctions.org/entities/${h.id}/`, urlType: 'direct' }] }],
    falsePositiveStatus: 'Not reviewed', lastUpdatedTimestamp: h.last_change || null
  };
  return { rec, flags: { pep: pepTopics.length > 0, sanctions: sanc, watchlist: topics.some((t) => !t.startsWith('role.')) } };
}

function buildInquiry(s, scr, now, done) {
  const mediaBlock = scr.media.length ? { status: 'Active', riskProfiles: { level1: s.isPerson ? 'Special Interest Person (SIP)' : 'Special Interest Entity (SIE)', level2: (ALLEGATION[scr.media[0].riskTags[0]] || [])[0] || 'Other' }, adverseMediaItems: scr.media.map(mediaItem), dataProviders: [{ sourceName: 'NewsAPI.ai' }], totalMatchingArticles: scr.mediaTotal } : null;
  const built = scr.hits.map((h, i) => entityRecord(h, s, i === 0 ? mediaBlock : null));
  const entities = built.map((b) => b.rec);
  if (!entities.length && mediaBlock) entities.push({ entityID: `media-${s.cid}`, isPerson: s.isPerson, riskScore: 50, riskography: 'Adverse media only; no list match', matchQuality: { matchScore: null, searchPrecision: { precision: 'NAME_ONLY' } }, matchedProfiles: { entityType: s.isPerson ? 'Person' : 'Entity', adverseMediaContent: mediaBlock }, falsePositiveStatus: 'Not reviewed' });
  const count = (k) => built.filter((b) => b.flags[k]).length;
  const cat = { pep: count('pep'), sanctions: count('sanctions'), watchlist: count('watchlist'), adverseMedia: scr.media.length };
  const categoryResults = Object.fromEntries(Object.entries(cat).map(([k, n]) => [k, { hasMatch: n > 0, matchCount: n }]));
  const any = Object.values(cat).some((n) => n > 0);
  return {
    inquiryID: randomUUID(), customerInquiryID: s.cid, subject: s.name, subjectType: s.isPerson ? 'IndividualName' : 'OrganizationName', subjectRole: s.role,
    ...(s.birthDate ? { birthDate: s.birthDate } : {}), ...(s.duns ? { duns: s.duns } : {}), ...(s.percentage != null ? { ownershipPercentage: s.percentage } : {}),
    processingStatus: scr.errors.length === 2 ? 'Failed' : scr.errors.length ? 'PartiallyCompleted' : 'Completed',
    reviewStatus: any ? 'ReviewRequired' : 'NoReviewRequired', monitoringStatus: 'NotMonitored',
    requestTimestamp: now, processedTimestamp: new Date().toISOString(),
    candidatesMatchedQuantity: scr.hits.length, candidatesReturnedQuantity: scr.hits.length, advisoryNotices: [],
    ...(scr.errors.length ? { sourceErrors: scr.errors } : {}),
    categoryResults, entities,
    _riskMax: Math.max(0, ...entities.map((e) => e.riskScore || 0)), _cat: cat
  };
}

// ---------- structured -> semi / unstructured ----------
const yn = (c) => (c.hasMatch ? `YES (${c.matchCount})` : 'NO');
function condenseEntity(inq, e) {
  const wl = e.matchedProfiles?.watchListContent, am = e.matchedProfiles?.adverseMediaContent;
  const header = { SUBJECT: inq.subject, ROLE: inq.subjectRole, ENTITY: e.entityID, MATCH: e.matchQuality?.matchScore ?? '', RISK: e.riskScore ?? '', PEP: e.pep?.pepType || 'NO', SANCTIONS: wl?.sanctionReferences ? 'YES' : 'NO', WATCHLIST: wl ? [wl.riskProfiles?.level1, wl.riskProfiles?.level2].filter(Boolean).join(' / ') : 'NO', 'ADVERSE-MEDIA': am ? am.adverseMediaItems.length : 0, DATASETS: (wl?.dataProviders || []).map((d) => d.sourceName).join('; ') };
  const body = [e.riskography, ...(am?.adverseMediaItems || []).map((a) => `${a.publicationDate || ''} ${a.headline}`)].filter(Boolean).join('\n');
  return { header, body, raw: Object.entries(header).map(([k, v]) => `${k}   ${v}`).join('\n') + '\nTD\n' + body };
}
const narrative = (inq) => {
  const c = inq.categoryResults;
  const parts = [`${inq.subject} (${inq.subjectRole.toLowerCase().replace('_', ' ')}${inq.ownershipPercentage != null ? ', ' + inq.ownershipPercentage + '% owner' : ''}) was screened.`, `PEP: ${yn(c.pep)}. Sanctions: ${yn(c.sanctions)}. Watchlist: ${yn(c.watchlist)}. Adverse media: ${yn(c.adverseMedia)}.`];
  for (const e of inq.entities) { parts.push(e.riskography + '.'); for (const a of e.matchedProfiles?.adverseMediaContent?.adverseMediaItems || []) parts.push(`Media (${a.publicationDate || 'undated'}, ${a.sourceName}): ${a.headline}.`); }
  return parts.join(' ');
};

// ---------- main ----------
export async function riskScreening(raw, p, httpError) {
  const name = p.name || raw.entityName;
  if (!name) throw httpError(400, '"name" is required');
  const duns = raw.duns || raw.dunsId || raw.dunsNumber || raw.dunsID;
  const country = raw.jurisdiction || raw.juristiction || p.country;
  const q = { ...p, name, duns: duns ? String(duns).replace(/\D/g, '') : null, country };
  const now = new Date().toISOString();
  const sources = [];
  const maxSubjects = Math.min(Number(raw.maxSubjects) || 10, 25);

  const { best, section: entityVerification } = await verifyEntity(q, sources);
  const rel = best ? await relations(best, sources) : { principals: [], owners: [], parents: null };

  const orgName = best?.org.primaryName || name;
  const orgDuns = best?.duns || q.duns || null;
  let n = 1; const cid = () => `ENT-${String(n++).padStart(4, '0')}`;
  const subjects = [{ role: 'ENTITY', name: orgName, isPerson: false, duns: orgDuns, country: q.country, cid: cid() }];
  const principals = rel.principals.slice(0, maxSubjects).map((x) => ({ ...x, role: 'PRINCIPAL', cid: cid() }));
  const owners = rel.owners.slice(0, maxSubjects).map((x) => ({ ...x, role: 'BENEFICIAL_OWNER', cid: cid() }));
  subjects.push(...(raw.screenPrincipals === false ? [] : principals), ...(raw.screenBeneficialOwners === false ? [] : owners));
  const capped = subjects.slice(0, maxSubjects + 1);

  const scr = await Promise.all(capped.map((s) => screenSubject(s, q, sources)));
  if (scr.some((r) => r.errors.some((e) => e.startsWith('NewsAPI')))) sources.push({ provider: 'newsapi.ai', purpose: 'adverse media', status: 'error', error: scr.flatMap((r) => r.errors).find((e) => e.startsWith('NewsAPI')) });
  else sources.push({ provider: 'newsapi.ai', purpose: 'adverse media', status: 'ok' });
  const inquiries = capped.map((s, i) => buildInquiry(s, scr[i], now));

  const byRole = {};
  for (const inq of inquiries) {
    const r = (byRole[inq.subjectRole] ||= { subjectsScreened: 0, subjectsWithHits: 0, pep: 0, sanctions: 0, watchlist: 0, adverseMedia: 0 });
    r.subjectsScreened++; if (Object.values(inq._cat).some((x) => x > 0)) r.subjectsWithHits++;
    for (const k of ['pep', 'sanctions', 'watchlist', 'adverseMedia']) r[k] += inq._cat[k];
  }
  const sanctioned = inquiries.filter((i) => i._cat.sanctions > 0), withHits = inquiries.filter((i) => Object.values(i._cat).some((x) => x > 0));
  const maxRisk = Math.max(0, ...inquiries.map((i) => i._riskMax));
  const decision = sanctioned.length || maxRisk >= 80 ? 'HIGH_RISK_REVIEW_REQUIRED' : withHits.length ? 'REVIEW_REQUIRED' : 'CLEAR';
  const reasons = withHits.map((i) => {
    const c = i._cat, bits = [c.sanctions && `sanctions (${c.sanctions})`, c.pep && `PEP (${c.pep})`, c.watchlist && `watchlist (${c.watchlist})`, c.adverseMedia && `adverse media (${c.adverseMedia})`].filter(Boolean);
    return `${i.subjectRole === 'ENTITY' ? 'Entity' : i.subjectRole === 'PRINCIPAL' ? 'Principal' : 'Beneficial owner'} ${i.subject}${i.ownershipPercentage != null ? ` (${i.ownershipPercentage}%)` : ''}: ${bits.join(', ')}`;
  });
  for (const i of inquiries) { delete i._riskMax; delete i._cat; }

  const principalsSection = {
    candidatesMatchedQuantity: rel.principals.length, candidatesReturnedQuantity: principals.length,
    organization: {
      duns: orgDuns, primaryName: orgName, principalsSummary: { currentPrincipalsCount: rel.principals.length },
      ...(principals[0] ? { mostSeniorPrincipal: { fullName: principals[0].name, birthDate: principals[0].birthDate, nationality: principals[0].nationality ? { isoAlpha2Code: principals[0].nationality } : null, subjectType: 'Individual', jobTitles: [{ title: principals[0].title }] } } : {}),
      currentPrincipals: principals.map((x) => ({ fullName: x.name, jobTitles: [{ title: x.title }], associationStartDate: x.start, birthDate: x.birthDate, nationality: x.nationality ? { isoAlpha2Code: x.nationality } : null, customerInquiryID: x.cid }))
    },
    ...(!principals.length ? { note: 'OpenSanctions returned no director relations for this entity.' } : {})
  };
  const gp = rel.parents;
  const boSection = {
    organization: {
      duns: orgDuns, primaryName: orgName,
      beneficialOwnershipSummary: { beneficialOwnersCount: rel.owners.length, individualsCount: rel.owners.filter((o) => o.isPerson).length, organizationsCount: rel.owners.filter((o) => !o.isPerson).length, totalAllocatedOwnershipPercentage: rel.owners.reduce((a, o) => a + (o.percentage || 0), 0) || null },
      beneficialOwnership: {
        beneficialOwners: owners.map((o) => ({
          name: o.name, ...(o.duns ? { duns: o.duns } : {}), ...(o.lei ? { lei: o.lei } : {}),
          beneficiaryType: o.isPerson ? { description: 'Individual', dnbCode: 119 } : { description: 'Corporation', dnbCode: 451 },
          ...(o.birthDate ? { birthDate: o.birthDate } : {}), ...(o.nationality ? { nationality: o.nationality } : {}),
          degreeOfSeparation: 1, beneficialOwnershipPercentage: o.percentage, ...(o.gleifRelationship ? { basis: `GLEIF ${o.gleifRelationship} (corporate hierarchy, not UBO)` } : {}),
          ...(o.country ? { address: { addressCountry: { isoAlpha2Code: o.country } } } : {}), customerInquiryID: o.cid
        }))
      },
      corporateLinkage: gp ? { parent: gp.directParent ? { primaryName: gp.directParent.legalName, lei: gp.directParent.lei } : null, globalUltimate: gp.ultimateParent ? { primaryName: gp.ultimateParent.legalName, lei: gp.ultimateParent.lei } : null } : null
    },
    note: 'Owners come from OpenSanctions ownership relations (e.g. UK PSC register) and GLEIF corporate parents; coverage is partial and is not a verified UBO register.'
  };

  const sec = {
    transactionDetail: { customerTransactionID: raw.customerTransactionID || `RISK-${Date.now()}`, transactionID: randomUUID(), transactionTimestamp: now, inLanguage: 'en-US', serviceVersion: '1' },
    overallAssessment: { decision, reasons, screenedSubjectsCount: inquiries.length, subjectsWithHitsCount: withHits.length, maxRiskScore: maxRisk },
    entityVerification, principals: principalsSection, beneficialOwners: boSection,
    screening: { caseID: randomUUID(), customerScreeningReferenceID: raw.customerReference || null, searchPrecision: 'Precise', isGlobalSearch: !q.country, inquiries, summaryByRole: byRole, dataSources: sources }
  };

  if (p.dataFormat === 'semi_structured') {
    for (const inq of sec.screening.inquiries) inq.entities = inq.entities.map((e) => condenseEntity(inq, e));
  } else if (p.dataFormat === 'unstructured') {
    for (const inq of sec.screening.inquiries) { inq.documentId = inq.inquiryID; inq.text = narrative(inq); delete inq.entities; }
    sec.principals = { documentId: 'principals', text: principals.length ? `Current principals of ${orgName}: ${principals.map((x) => `${x.name} (${x.title})`).join('; ')}.` : `No principals returned for ${orgName}.` };
    sec.beneficialOwners = { documentId: 'beneficialOwners', text: owners.length ? `Owners of ${orgName}: ${owners.map((o) => `${o.name}${o.percentage != null ? ' ' + o.percentage + '%' : ''}`).join('; ')}.` : `No owners returned for ${orgName}.` };
  }
  return { service: 'risk_screening', dataFormat: p.dataFormat, outputFormat: p.outputFormat, requestId: randomUUID(), timestamp: now, query: { name, duns: q.duns, jurisdiction: q.country || null }, ...sec, notice: 'Derived from live OpenSanctions, GLEIF and NewsAPI.ai data mapped to the Direct+ style structure. Not for real compliance decisions.' };
}
