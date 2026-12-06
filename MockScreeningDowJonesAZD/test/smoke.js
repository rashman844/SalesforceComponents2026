// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
// Smoke test: node test/smoke.js  (starts nothing; imports the service layer directly)
import { execute } from '../src/services.js';
import { render } from '../src/formatters.js';
const run = async (s, p) => { const { payload } = await execute(s, p); return payload; };
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exitCode = 1; } else console.log('ok  ', m); };

let r = await run('adverse_media', { requestType: 'screen', name: 'Glencore PLC' });
assert(r.screeningDecision === 'MATCH' && r.results.length >= 3, 'adverse_media structured Glencore (3+ records)');
r = await run('adverse_media', { dataFormat: 'unstructured', name: 'Elizabeth Anne Hewitt' });
assert(r.results.some((x) => x.curated && x.mentionedEntities.length >= 10), 'multi-org unstructured article returned for board member');
r = await run('adverse_media', { dataFormat: 'semi_structured', name: 'Aurelia' });
assert(r.results.every((x) => x.header && x.body), 'adverse_media semi_structured has header+body');
r = await run('pep', { requestType: 'screen', name: 'Gill Marcus' });
assert(r.resultCount === 0, 'board member name is not a (mock) PEP');
r = await run('entity_verification', { requestType: 'screen', name: 'Helix Metals', country: 'DE', registrationNumber: 'wrong', entitySource: 'mock' });
assert(r.results[0].verificationStatus === 'PARTIALLY_VERIFIED', 'entity partial verification');
r = await run('watchlist', { listName: 'INTERNAL-HIGH-RISK' });
assert(r.resultCount === 4, 'watchlist filter');
process.env.OPENSANCTIONS_API_KEY = '';
r = await run('sanctions', { requestType: 'screen', name: 'Draskov Maritime' });
assert(r.source === 'mock-fallback' && r.screeningDecision !== 'NO_MATCH', 'sanctions mock fallback');
assert(render(r, 'xml').body.startsWith('<?xml'), 'xml render');
r = await run('pep', { requestType: 'screen', name: 'Mateus Braga-Whitfield' });
assert(r.screeningDecision !== 'NO_MATCH' && r.results[0].record.pepId === 'PEP-0001', 'PEP matches despite missing middle name');

// ---- GLEIF (live) with a faked fetch so the test needs no network ----
const rec = (lei, name, country, regAs) => ({ id: lei, type: 'lei-records', attributes: { lei, entity: { legalName: { name }, otherNames: [], legalAddress: { addressLines: ['1 Example Way'], city: 'Testville', country }, jurisdiction: country, registeredAs: regAs, category: 'GENERAL', status: 'ACTIVE', creationDate: '2001-02-03T00:00:00Z', legalForm: { id: 'XXXX' } }, registration: { status: 'ISSUED', corroborationLevel: 'FULLY_CORROBORATED' } } });
const realFetch = globalThis.fetch;
let calls = [];
globalThis.fetch = async (url) => {
  calls.push(String(url));
  if (String(url).includes('FAIL')) throw new Error('network down');
  if (String(url).includes('/lei-records/')) return new Response(JSON.stringify({ data: rec('5493001KJTIIGC8Y1R12', 'Example Holdings Ltd', 'GB', '12345678') }), { status: 200 });
  return new Response(JSON.stringify({ data: [rec('5493001KJTIIGC8Y1R12', 'Example Holdings Ltd', 'GB', '12345678'), rec('OTHER000000000000099', 'Unrelated Fishing Co', 'GB', '999')] }), { status: 200 });
};
r = await run('entity_verification', { requestType: 'screen', name: 'Example Holdings Limited', country: 'GB', registrationNumber: '1234 5678', dataFormat: 'structured' });
assert(r.source === 'gleif.org (live)' && r.mock === false, 'entity live source flagged, mock=false');
assert(r.results.length === 1 && r.results[0].record.lei === '5493001KJTIIGC8Y1R12', 'live results re-ranked; unrelated filtered');
assert(r.results[0].verificationStatus === 'VERIFIED', 'live verification of reg no + country');
assert(calls[0].includes('filter%5Bentity.legalName%5D') && calls[0].includes('filter%5Bentity.legalAddress.country%5D=GB'), 'GLEIF query uses legalName + ISO-2 country filters');
r = await run('entity_verification', { requestType: 'get', entityId: '5493001KJTIIGC8Y1R12', dataFormat: 'semi_structured' });
assert(r.results[0].header.LEI === '5493001KJTIIGC8Y1R12', 'get by LEI, semi-structured');
r = await run('entity_verification', { requestType: 'search', name: 'Helix Metals Refining GmbH' });
assert(r.results.length >= 1 && r.results[0].dataSource === 'mock (synthetic)', 'fictional company falls back to mock when not in GLEIF');
r = await run('entity_verification', { requestType: 'search', name: 'FAIL Corp Glencore' });
assert(r.liveError && r.source !== 'gleif.org (live)', 'live failure degrades to mock with liveError');
let threw = false; try { await run('entity_verification', { name: 'FAIL', entitySource: 'live' }); } catch (e) { threw = e.status === 502; }
assert(threw, 'entitySource=live surfaces 502');
globalThis.fetch = realFetch;

// ---- NewsAPI.ai adverse media + OpenSanctions watchlist (live, faked fetch) ----
import { withKeys } from '../src/context.js';
const art = { uri: '123456', title: 'Acme Mining probed over bribery claims', body: 'Regulators opened an investigation into Acme Mining after bribery allegations.', dateTime: '2026-10-01T09:30:00Z', lang: 'eng', url: 'https://example.com/a', source: { title: 'Example Times' }, sentiment: -0.6 };
let seen = [];
globalThis.fetch = async (url, init) => {
  const u = String(url); seen.push({ u, init });
  if (u.includes('eventregistry.org/api/v1/article/getArticles')) return new Response(JSON.stringify({ articles: { results: [art] } }), { status: 200 });
  if (u.includes('eventregistry.org/api/v1/article/getArticle')) return new Response(JSON.stringify({ 123456: { info: art } }), { status: 200 });
  if (u.includes('api.opensanctions.org/match/')) return new Response(JSON.stringify({ responses: { q1: { results: [{ id: 'NK-1', caption: 'Test Listed Person', schema: 'Person', score: 0.97, properties: { topics: ['sanction'] }, datasets: ['us_ofac_sdn'] }] } } }), { status: 200 });
  throw new Error('unexpected ' + u);
};
process.env.NEWSAPI_AI_KEY = 'dummy-news'; process.env.OPENSANCTIONS_API_KEY = 'dummy-os';
r = await run('adverse_media', { requestType: 'screen', name: 'Acme Mining' });
assert(r.source === 'newsapi.ai (live)' && r.mock === false && r.results[0].record.riskTags.includes('BRIBERY_CORRUPTION'), 'adverse media live via NewsAPI.ai with risk tags');
assert(r.results[0].decision === 'POTENTIAL_MATCH' || r.results[0].decision === 'MATCH', 'adverse media live screen decision');
const call = seen.find((s) => s.u.includes('getArticles'));
assert(JSON.parse(call.init.body).apiKey === 'dummy-news', 'NewsAPI.ai key sent in request body');
r = await run('adverse_media', { name: 'Acme Mining', dataFormat: 'semi_structured' });
assert(r.results[0].header['RISK-TAGS'].includes('BRIBERY') && r.results[0].body, 'adverse media semi-structured live');
r = await run('adverse_media', { requestType: 'get', entityId: '123456', dataFormat: 'unstructured' });
assert(r.results[0].documentId === '123456' && r.results[0].text.includes('Example Times'), 'adverse media get by uri, unstructured');
r = await withKeys({ newsApi: 'hdr-key' }, () => { process.env.NEWSAPI_AI_KEY = ''; return run('adverse_media', { name: 'Acme Mining' }); });
assert(r.source === 'newsapi.ai (live)' && JSON.parse(seen.at(-1).init.body).apiKey === 'hdr-key', 'request-scoped X-NewsApi-Key used when env key is absent');
r = await run('adverse_media', { requestType: 'screen', name: 'Glencore PLC' });
assert(r.source === 'mock-fallback' && /NEWSAPI_AI_KEY/.test(r.liveError) && r.screeningDecision === 'MATCH', 'adverse media falls back to mock when no key');
r = await run('watchlist', { requestType: 'screen', name: 'Test Listed Person' });
assert(r.source === 'opensanctions.org (live)' && r.dataset === 'default' && r.results[0].decision === 'MATCH', 'watchlist live via OpenSanctions (default dataset)');
await run('watchlist', { requestType: 'screen', name: 'Test Listed Person', listName: 'us_ofac_sdn' });
assert(seen.at(-1).u.includes('/match/us_ofac_sdn'), 'lower-case listName selects an OpenSanctions dataset');
globalThis.fetch = async () => { throw new Error('network down'); };
r = await run('watchlist', { requestType: 'screen', name: 'Helix Metals', listName: 'INTERNAL-HIGH-RISK' });
assert(r.source === 'mock-fallback' && r.liveError, 'watchlist falls back to mock on live failure');
r = await run('watchlist', { listName: 'INTERNAL-HIGH-RISK' });
assert(r.resultCount === 4 && !r.liveError, 'watchlist browse without a name uses mock lists');
process.env.MOCK_FALLBACK = 'false';
threw = false; try { await run('adverse_media', { name: 'Acme Mining' }); } catch (e) { threw = e.status === 502; }
assert(threw, 'MOCK_FALLBACK=false surfaces 502 for adverse media');
process.env.MOCK_FALLBACK = 'true';
globalThis.fetch = realFetch;

// ---- NewsAPI.ai live search queries on the name only and returns the full article ----
{
  let body;
  globalThis.fetch = async (u, init) => { body = JSON.parse(init.body); return new Response(JSON.stringify({ articles: { totalResults: 42, page: 1, pages: 5, results: [{ ...art, extraField: 'kept' }] } }), { status: 200 }); };
  process.env.NEWSAPI_AI_KEY = 'k';
  r = await run('adverse_media', { name: 'Glencore PLC', limit: 5 });
  assert(body.keyword === 'Glencore PLC' && !body.query && body.articleBodyLen === -1, 'NewsAPI.ai query is just the name, full body requested');
  assert(r.totalResults === 42 && r.results[0].record.article.extraField === 'kept', 'full provider article and totalResults returned');
  globalThis.fetch = realFetch;
}

// ---- unresolved Salesforce merge field is reported clearly ----
r = await withKeys({ openSanctions: '{!$Credential.Mock_Compliance_EC.osKey}' }, () => run('sanctions', { requestType: 'screen', name: 'Draskov Maritime' }));
assert(/merge field not resolved/.test(r.liveError) && r.keyShape === 'unresolved-merge-field', 'unresolved merge field gives a clear liveError');

// ---- combined screening ----
{
  const lei = '5493001KJTIIGC8Y1R12';
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('eventregistry.org')) return new Response(JSON.stringify({ articles: { totalResults: 1, results: [art] } }), { status: 200 });
    if (u.includes('api.opensanctions.org')) throw new Error('network down');
    if (u.includes('/direct-parent-reporting-exception') || u.includes('/ultimate-parent-reporting-exception')) return new Response(JSON.stringify({ data: { attributes: { reason: 'NATURAL_PERSONS' } } }), { status: 200 });
    if (u.includes('/direct-parent') || u.includes('/ultimate-parent')) return new Response(JSON.stringify({ data: rec('PARENT00000000000001', 'Parent Group SA', 'LU', '1') }), { status: 200 });
    if (u.includes('/direct-children')) return new Response(JSON.stringify({ data: [rec('CHILD000000000000001', 'Example Sub One Ltd', 'GB', '2')], meta: { pagination: { total: 1 } } }), { status: 200 });
    if (u.includes(`/lei-records/${lei}`)) return new Response(JSON.stringify({ data: rec(lei, 'Example Holdings Ltd', 'GB', '12345678') }), { status: 200 });
    return new Response(JSON.stringify({ data: [rec(lei, 'Example Holdings Ltd', 'GB', '12345678')] }), { status: 200 });
  };
  process.env.NEWSAPI_AI_KEY = 'k'; process.env.OPENSANCTIONS_API_KEY = 'k';
  r = await run('screening', { name: 'Example Holdings Ltd', country: 'GB', entity: true, adverseMedia: 'true', sanctions: true, watchlist: false, pep: true, ownership: true });
  assert(JSON.stringify(r.selected) === JSON.stringify(['entity', 'adverseMedia', 'sanctions', 'pep', 'ownership']), 'screening runs only the selected checks');
  assert(!('watchlist' in r) && ['entity', 'adverseMedia', 'sanctions', 'pep', 'ownership'].every((k) => Array.isArray(r[k].results)), 'one JSON section per selected check, each with results[]');
  assert(r.entity.source === 'gleif.org (live)' && r.adverseMedia.source === 'newsapi.ai (live)', 'sections keep their own source');
  assert(r.sanctions.source === 'mock-fallback' && r.sanctions.liveError, 'a failing live source falls back without breaking other sections');
  const o = r.ownership.results[0].record;
  assert(o.directParent.legalName === 'Parent Group SA' && o.directChildren.length === 1 && o.parentReportingExceptions.direct === 'NATURAL_PERSONS', 'ownership: parent, children, reporting exception');
  assert(['MATCH', 'POTENTIAL_MATCH', 'NO_MATCH'].includes(r.overallDecision), 'overallDecision present');
  assert(!('requestId' in r.entity) && r.requestId, 'section envelope trimmed, single top-level requestId');
  r = await run('screening', { name: 'Gill Marcus', pep: true });
  assert(r.selected.length === 1 && r.pep && !r.entity, 'single selection');
  r = await run('screening', { name: 'Example Holdings Ltd', politically_exposed_persons: true, Adverse_Media: 'yes' });
  assert(r.selected.includes('pep') && r.selected.includes('adverseMedia'), 'flag aliases accepted');
  let bad; try { await run('screening', { name: 'x' }); } catch (e) { bad = e.status; }
  assert(bad === 400, 'no check selected -> 400');
  r = await run('ownership', { requestType: 'search', lei });
  assert(r.source === 'gleif.org (live)' && r.results[0].record.ultimateParent.legalName === 'Parent Group SA', 'ownership service standalone by LEI');
  assert(render({ a: r }, 'xml').body.includes('<a>'), 'xml still renders');
  globalThis.fetch = realFetch;
}

// ---- PEP and KYB (entity verification) via OpenSanctions ----
{
  process.env.OPENSANCTIONS_API_KEY = 'k'.repeat(32);
  const seen = [];
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (!u.includes('api.opensanctions.org')) throw new Error('unexpected ' + u);
    const body = init?.body ? JSON.parse(init.body) : null;
    seen.push({ u, q: body?.queries?.q1 });
    if (u.includes('/match/peps')) return new Response(JSON.stringify({ responses: { q1: { results: [{ id: 'Q-PEP-1', caption: 'Test Minister', schema: 'Person', score: 0.95, properties: { topics: ['role.pep'], position: ['Minister of Finance'], country: ['gb'] }, datasets: ['peps'] }] } } }), { status: 200 });
    if (u.includes('/match/default')) return new Response(JSON.stringify({ responses: { q1: { results: [{ id: 'NK-CO-1', caption: 'Acme Trading Ltd', schema: 'Company', score: 0.93, properties: { registrationNumber: ['12345678'], leiCode: ['5493001KJTIIGC8Y1R12'], jurisdiction: ['gb'], country: ['gb'], topics: [] }, datasets: ['gb_coh'] }] } } }), { status: 200 });
    if (u.includes('/search/default')) return new Response(JSON.stringify({ results: [{ id: 'NK-CO-1', caption: 'Acme Trading Ltd', schema: 'Company', properties: { registrationNumber: ['12345678'], jurisdiction: ['gb'] }, datasets: ['gb_coh'] }] }), { status: 200 });
    return new Response('{}', { status: 404 });
  };
  let r = await run('pep', { requestType: 'screen', name: 'Test Minister' });
  assert(r.source === 'opensanctions.org (live)' && r.dataset === 'peps' && r.results[0].decision === 'MATCH', 'PEP live via OpenSanctions peps dataset');
  assert(seen.at(-1).q.schema === 'Person', 'PEP match query uses Person schema');
  r = await run('pep', { requestType: 'screen', name: 'Test Minister', dataFormat: 'unstructured' });
  assert(r.results[0].documentId === 'Q-PEP-1' && r.results[0].text.includes('Test Minister'), 'PEP unstructured live');

  r = await run('entity_verification', { requestType: 'screen', name: 'Acme Trading Ltd', country: 'GB', registrationNumber: '1234 5678', lei: '5493001KJTIIGC8Y1R12' });
  assert(r.source === 'opensanctions.org (live)' && r.dataset === 'default' && r.mock === false, 'KYB live via OpenSanctions');
  assert(seen.at(-1).q.schema === 'Company' && seen.at(-1).q.properties.registrationNumber[0] === '1234 5678' && seen.at(-1).q.properties.leiCode, 'KYB match sends schema Company, registration number and LEI');
  assert(r.results[0].verificationStatus === 'VERIFIED' && r.results[0].fieldChecks.registrationNumberMatch === true, 'KYB field checks computed from OpenSanctions record');
  r = await run('entity_verification', { requestType: 'search', name: 'Acme Trading Ltd', dataFormat: 'semi_structured' });
  assert(r.results[0].header?.REG_NO === '12345678', 'KYB semi-structured header');

  // key missing -> PEP falls back to mock, KYB falls back to GLEIF/mock
  process.env.OPENSANCTIONS_API_KEY = '';
  globalThis.fetch = async () => { throw new Error('network down'); };
  r = await run('pep', { requestType: 'screen', name: 'Mateus Braga-Whitfield' });
  assert(r.source === 'mock-fallback' && r.liveError && r.results[0].record.pepId === 'PEP-0001', 'PEP falls back to mock with liveError');
  r = await run('entity_verification', { requestType: 'search', name: 'Helix Metals Refining GmbH' });
  assert(r.openSanctionsError && r.resultCount >= 1, 'KYB falls back and reports openSanctionsError');
  globalThis.fetch = realFetch;
}

// ---- risk_screening (Direct+ style composite) ----
{
  process.env.OPENSANCTIONS_API_KEY = 'k'.repeat(32); process.env.NEWSAPI_AI_KEY = 'n'.repeat(36);
  const co = { id: 'NK-CO', caption: 'Gorman Manufacturing Inc', schema: 'Company', score: 0.97, properties: { dunsCode: ['804735132'], jurisdiction: ['us'], country: ['us'], registrationNumber: ['12-3456789'], address: ['492 Koller St, San Francisco'], status: ['Active'], topics: ['debarment'], leiCode: [] }, datasets: ['us_trade'], last_change: '2026-11-01T00:00:00' };
  const nested = { ...co, properties: { ...co.properties,
    directorshipOrganization: [{ schema: 'Directorship', properties: { role: ['President'], startDate: ['2013-09-30'], director: [{ id: 'P-1', schema: 'Person', caption: 'Leslie Ann Smith', properties: { birthDate: ['1964-05-12'], nationality: ['us'] } }] } }],
    ownershipAsset: [{ schema: 'Ownership', properties: { percentage: ['60'], owner: [{ id: 'P-2', schema: 'Person', caption: 'Joseph G Blogg', properties: { birthDate: ['1955-02-17'], nationality: ['ru'], country: ['cy'] } }] } }] } };
  const hitFor = { 'Leslie Ann Smith': { id: 'Q-L', caption: 'Leslie Ann Smith', schema: 'Person', score: 0.92, properties: { topics: ['role.pep'], position: ['State Senator'], country: ['us'], birthDate: ['1964-05-12'] }, datasets: ['peps'] },
    'Joseph G Blogg': { id: 'Q-J', caption: 'Joseph G Blogg', schema: 'Person', score: 0.96, properties: { topics: ['sanction', 'role.pep'], country: ['ru'], birthDate: ['1955-02-17'] }, datasets: ['us_ofac_sdn'] } };
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('/entities/NK-CO')) return new Response(JSON.stringify(nested), { status: 200 });
    if (u.includes('api.opensanctions.org/match/')) {
      const q = JSON.parse(init.body).queries.q1; const nm = q.properties.name[0];
      if (q.schema === 'Company' && nm.startsWith('Gorman')) return new Response(JSON.stringify({ responses: { q1: { results: [co] } } }), { status: 200 });
      return new Response(JSON.stringify({ responses: { q1: { results: hitFor[nm] ? [hitFor[nm]] : [] } } }), { status: 200 });
    }
    if (u.includes('eventregistry')) {
      const b = JSON.parse(init.body);
      const arts = b.keyword === 'Joseph G Blogg' ? [{ uri: '1', title: 'Blogg accused of fraud', body: 'Prosecutors allege fraud and money laundering.', dateTime: '2024-02-03T00:00:00Z', source: { title: 'Daily' }, url: 'https://x/1', lang: 'eng' }, { uri: '2', title: 'Blogg opens shop', body: 'Nice shop.', source: { title: 'Daily' } }] : [];
      return new Response(JSON.stringify({ articles: { results: arts, totalResults: arts.length, page: 1, pages: 1 } }), { status: 200 });
    }
    throw new Error('unexpected ' + u);
  };
  let r = await run('risk_screening', { name: 'Gorman Manufacturing Inc', duns: '804735132', jurisdiction: 'US' });
  assert(r.overallAssessment.decision === 'HIGH_RISK_REVIEW_REQUIRED' && r.entityVerification.verificationResult.status === 'VERIFIED', 'risk: verified entity, sanctioned owner -> high risk');
  assert(r.entityVerification.matchCandidates[0].organization.duns === '804735132', 'risk: DUNS carried into matchCandidates');
  assert(r.principals.organization.currentPrincipals[0].fullName === 'Leslie Ann Smith' && r.beneficialOwners.organization.beneficialOwnership.beneficialOwners[0].beneficialOwnershipPercentage === 60, 'risk: principals and owners from relations');
  const byRole = r.screening.summaryByRole;
  assert(byRole.PRINCIPAL.pep === 1 && byRole.BENEFICIAL_OWNER.sanctions === 1 && byRole.BENEFICIAL_OWNER.adverseMedia === 1 && byRole.ENTITY.watchlist === 1, 'risk: summaryByRole counts');
  const own = r.screening.inquiries.find((i) => i.subjectRole === 'BENEFICIAL_OWNER');
  assert(own.ownershipPercentage === 60 && own.categoryResults.watchlist.hasMatch && own.entities[0].matchedProfiles.adverseMediaContent.adverseMediaItems.length === 1, 'risk: owner inquiry has category rollup and only risk-tagged media');
  assert(own.entities[0].matchedProfiles.adverseMediaContent.adverseMediaItems[0].reportedAllegations.level1 === 'Financial Crime', 'risk: allegation level mapped from risk tag');
  assert(r.screening.dataSources.every((s) => s.status === 'ok'), 'risk: dataSources all ok');
  const sm = await run('risk_screening', { name: 'Gorman Manufacturing Inc', dataFormat: 'semi_structured' });
  assert(sm.screening.inquiries[0].entities[0].header?.SUBJECT && sm.screening.inquiries[0].entities[0].raw.includes('TD'), 'risk: semi-structured header/body/raw');
  const un = await run('risk_screening', { name: 'Gorman Manufacturing Inc', structureType: 'unstructured' });
  assert(un.screening.inquiries.every((i) => i.text && !i.entities) && un.principals.text, 'risk: unstructured narrative');
  globalThis.fetch = async () => { throw new Error('network down'); };
  r = await run('risk_screening', { name: 'Nobody Ltd' });
  assert(r.overallAssessment.decision === 'CLEAR' && r.screening.dataSources.some((s) => s.status === 'error') && r.entityVerification.verificationResult.status === 'NOT_VERIFIED', 'risk: source failures reported, no mock data');
  globalThis.fetch = realFetch;
}
