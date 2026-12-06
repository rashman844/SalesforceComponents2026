// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
// All data is SYNTHETIC. Glencore PLC items summarise the broad public record and must be verified before real use.
// Every other organisation and person is fictional.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const am = JSON.parse(fs.readFileSync(path.join(here, '../data/adverse_media.json'), 'utf8'));

export const ADVERSE_ENTITY_RECORDS = am.entity_records;
export const ADVERSE_INDIVIDUAL_RECORDS = am.individual_name_match_records;

// ---- Curated semi-structured (Factiva-style) articles ----
export const CURATED_SEMI = [
  {
    recordId: 'AM-S001',
    mentions: ['Glencore PLC'],
    header: { HD: 'Glencore units plead guilty in bribery, price-manipulation probes', BY: 'Staff Reporter', WC: '312 words', PD: '25 May 2022', SN: 'Example Wire Service', SC: 'EXWIRE', LA: 'English', CY: 'United Kingdom / United States / Switzerland', NS: 'ccat; c13; ccrim', IN: 'i2 (Metals & Mining); i1 (Energy)', CO: 'Glencore PLC', 'RISK-TAGS': 'BRIBERY; MARKET-MANIPULATION; PLEA; PENALTY' },
    body: 'Subsidiaries of Glencore PLC entered guilty pleas in connection with long-running investigations into alleged bribery of officials in several countries and the manipulation of fuel-oil benchmark prices. Combined financial penalties across jurisdictions were reported to exceed US$1 billion. The company said it had cooperated with authorities. [Illustrative text]'
  },
  {
    recordId: 'AM-S002',
    mentions: ['Aurelia Commodities Trading Ltd', 'Baltic Meridian Shipping AS', 'Tandem Freight Logistics Inc'],
    header: { HD: 'Probe widens into Aurelia Commodities Trading, shipping partners', BY: 'Investigations Team', WC: '246 words', PD: '06 Sep 2023', SN: 'Example National Daily', LA: 'English', CY: 'United Kingdom / Norway', NS: 'c13; gsanc', IN: 'i1 (Energy); i77 (Shipping)', CO: 'Aurelia Commodities Trading Ltd; Baltic Meridian Shipping AS; Tandem Freight Logistics Inc', 'RISK-TAGS': 'SANCTIONS-EVASION; TRANSSHIPMENT' },
    body: 'Investigators are examining whether cargoes handled by Aurelia were re-routed through intermediate ports with the help of Baltic Meridian vessels. Tandem Freight is named as a freight forwarder in shipping documents but is not accused of wrongdoing. All parties deny the allegations. [Fictional]'
  }
];

// ---- Curated unstructured articles (raw text, no tags) ----
const GOV_NAMES = ['GARY J NAGLE', 'GILL MARCUS', 'PETER ROLAND COATES', 'MARTIN JAMES GILBERT', 'CYNTHIA BLUM CARROLL', 'DAVID RICHARD WORMSLEY', 'ELIZABETH ANNE HEWITT'];
export const CURATED_UNSTRUCTURED = [
  {
    documentId: 'AM-U001',
    mentions: ['Glencore PLC', 'Aurelia Commodities Trading Ltd', 'Baltic Meridian Shipping AS', 'Kestrel Petrochemicals SA', 'Northvale Mining Corp', 'Sable Ridge Resources Ltd', 'Orinoco Energy Partners', 'Vantage Ore Holdings', 'Corvane Capital Advisors LLP', ...GOV_NAMES],
    text:
`Commodity traders face tougher scrutiny as regulators trade notes

LONDON, 14 March 2024. Global commodity traders and miners are under intensifying scrutiny from enforcement agencies across Europe, the Americas and Africa, with several firms named in recent proceedings, according to people familiar with the matter and public filings.

Glencore PLC remains the most prominent case study, after its subsidiaries pleaded guilty in 2022 to bribery and market-manipulation charges. Governance specialists say the episode reshaped board oversight at the group. Directors including Gary J Nagle, Gill Marcus, Peter Roland Coates, Martin James Gilbert, Cynthia Blum Carroll, David Richard Wormsley and Elizabeth Anne Hewitt have been cited in commentary on how the board monitors compliance, though none has been accused of wrongdoing in connection with those cases.

Elsewhere, Aurelia Commodities Trading, a London-based trader, is the subject of an inquiry into alleged sanctions evasion, which it denies. Baltic Meridian Shipping, which owns vessels referenced in that inquiry, said it complied with all applicable rules. Kestrel Petrochemicals in Brazil faces criminal charges over alleged payments to officials. Northvale Mining in Canada has been accused by local groups of contaminating a river, an allegation it disputes. Sable Ridge Resources in South Africa faces community claims over relocations, while Orinoco Energy Partners was fined by a Colombian regulator after a worker-safety incident.

"The trend is clear: enforcement is cross-border and increasingly coordinated," said one compliance lawyer, speaking on condition of anonymity. Analysts at Vantage Ore Holdings, which is itself under a tax inquiry in Australia, declined to comment. Corvane Capital Advisors, which advised on several of the transactions, was fined last year over disclosure failures.

(Fictional companies and quotes; Glencore context is a high-level summary.)`
  },
  {
    documentId: 'AM-U002',
    mentions: ['Northvale Mining Corp'],
    text:
`Residents demand answers after Northvale tailings spill

THUNDER RIDGE, Ont., 12 Feb 2024. Residents downstream of Northvale Mining Corp's operations say discoloured water and dead fish appeared days after a tailings-pond overflow. The provincial environment ministry confirmed an investigation. Northvale said it "takes all concerns seriously" and has begun independent water testing. No charges have been laid. (Fictional.)`
  }
];

// ---- Entity verification (registry-style, synthetic identifiers) ----
const E = (id, name, aliases, type, jur, reg, inc, city, industry, officers = []) => ({
  entityId: id, legalName: name, aliases, entityType: type, jurisdiction: jur,
  registrationNumber: reg, lei: 'MOCKLEI' + id.replace('ENT-', '').padStart(13, '0'),
  status: 'ACTIVE', incorporationDate: inc,
  registeredAddress: { line1: '1 Example Street', city, country: jur },
  industry, officers, synthetic: id !== 'ENT-0001' ? true : false,
  note: id === 'ENT-0001' ? 'Illustrative registry record; identifiers are placeholders, verify against the official registry.' : 'Fictional entity.'
});
export const ENTITIES = [
  E('ENT-0001', 'Glencore PLC', ['Glencore', 'Glencore plc'], 'Public Limited Company', 'JE', 'MOCK-JE-000001', '2011-01-01', 'St Helier', 'Mining & Commodity Trading',
    GOV_NAMES.map((n, i) => ({ name: n, role: i === 0 ? 'Executive / Director' : 'Director', note: 'Illustrative; verify against current filings' }))),
  E('ENT-0002', 'Northvale Mining Corp', ['Northvale Mining'], 'Corporation', 'CA', 'MOCK-CA-100234', '2008-04-12', 'Toronto', 'Mining'),
  E('ENT-0003', 'Aurelia Commodities Trading Ltd', ['Aurelia Trading', 'Aurelia CT'], 'Private Limited Company', 'GB', 'MOCK-GB-09123456', '2015-09-30', 'London', 'Commodity Trading'),
  E('ENT-0004', 'Baltic Meridian Shipping AS', ['Baltic Meridian'], 'Aksjeselskap', 'NO', 'MOCK-NO-912345678', '2012-06-01', 'Oslo', 'Shipping'),
  E('ENT-0005', 'Kestrel Petrochemicals SA', ['Kestrel Petroquimica'], 'Sociedade Anonima', 'BR', 'MOCK-BR-12345678000190', '2005-02-18', 'Sao Paulo', 'Petrochemicals'),
  E('ENT-0006', 'Orinoco Energy Partners', ['Orinoco Energy'], 'Partnership', 'CO', 'MOCK-CO-900123456', '2010-10-10', 'Bogota', 'Oil & Gas'),
  E('ENT-0007', 'Sable Ridge Resources Ltd', ['Sable Ridge'], 'Private Company', 'ZA', 'MOCK-ZA-2009/123456/07', '2009-03-03', 'Johannesburg', 'Mining'),
  E('ENT-0008', 'Helix Metals Refining GmbH', ['Helix Metals'], 'GmbH', 'DE', 'MOCK-DE-HRB123456', '2013-11-11', 'Frankfurt', 'Metals Refining'),
  E('ENT-0009', 'Tandem Freight Logistics Inc', ['Tandem Freight'], 'Corporation', 'US', 'MOCK-US-DE-5551234', '2014-07-07', 'Wilmington', 'Freight & Logistics'),
  E('ENT-0010', 'Vantage Ore Holdings', ['Vantage Ore'], 'Holding Company', 'AU', 'MOCK-AU-123456789', '2011-05-05', 'Perth', 'Mining'),
  E('ENT-0011', 'Corvane Capital Advisors LLP', ['Corvane Capital'], 'Limited Liability Partnership', 'GB', 'MOCK-GB-OC123456', '2016-01-20', 'London', 'Financial Advisory')
];

// ---- PEPs (all fictional; the seven Glencore-board names deliberately return NO PEP match) ----
export const PEPS = [
  { pepId: 'PEP-0001', name: 'Mateus Orlando Braga-Whitfield', aliases: ['M. O. Braga'], dateOfBirth: '1961-03-14', country: 'BR', pepLevel: 'Tier 1', category: 'Government Minister', position: 'Former Minister of Mines and Energy', activeFrom: '2015-01-01', activeTo: '2019-12-31', status: 'FORMER', relatives: [{ name: 'Lucia Braga-Whitfield', relationship: 'Spouse' }], associatedEntities: ['Kestrel Petrochemicals SA'], synthetic: true },
  { pepId: 'PEP-0002', name: 'Amara Nkemelu-Danso', aliases: ['Amara Danso'], dateOfBirth: '1974-08-02', country: 'GH', pepLevel: 'Tier 2', category: 'Legislator', position: 'Member of Parliament, Mining Committee', activeFrom: '2021-01-07', activeTo: null, status: 'CURRENT', relatives: [], associatedEntities: ['Sable Ridge Resources Ltd'], synthetic: true },
  { pepId: 'PEP-0003', name: 'Henrik Stavros Vollmer', aliases: [], dateOfBirth: '1968-11-23', country: 'NO', pepLevel: 'Tier 3', category: 'State-Owned Enterprise Executive', position: 'Chair, state-owned shipping fund', activeFrom: '2018-05-01', activeTo: null, status: 'CURRENT', relatives: [{ name: 'Ingrid Vollmer', relationship: 'Sibling' }], associatedEntities: ['Baltic Meridian Shipping AS'], synthetic: true },
  { pepId: 'PEP-0004', name: 'Rosario Elena Quintero-Valdes', aliases: ['Rosario Quintero'], dateOfBirth: '1979-01-30', country: 'CO', pepLevel: 'Tier 2', category: 'Regulator Official', position: 'Deputy Superintendent, Energy Regulator', activeFrom: '2020-08-01', activeTo: null, status: 'CURRENT', relatives: [], associatedEntities: ['Orinoco Energy Partners'], synthetic: true },
  { pepId: 'PEP-0005', name: 'Tobias Reinhardt Eckermann', aliases: [], dateOfBirth: '1955-06-09', country: 'DE', pepLevel: 'Tier 1', category: 'Senior Government Official', position: 'Former State Secretary for Economic Affairs', activeFrom: '2009-01-01', activeTo: '2016-12-31', status: 'FORMER', relatives: [], associatedEntities: ['Helix Metals Refining GmbH'], synthetic: true },
  { pepId: 'PEP-0006', name: 'Lucia Braga-Whitfield', aliases: [], dateOfBirth: '1964-09-17', country: 'BR', pepLevel: 'RCA', category: 'Relative or Close Associate', position: 'Spouse of PEP-0001', activeFrom: null, activeTo: null, status: 'RCA', relatives: [{ name: 'Mateus Orlando Braga-Whitfield', relationship: 'Spouse' }], associatedEntities: [], synthetic: true }
];

// ---- Mock sanctions (used only as fallback when OpenSanctions is unavailable) ----
export const MOCK_SANCTIONS = [
  { id: 'MOCK-SAN-0001', caption: 'Draskov Maritime Holdings', schema: 'Company', countries: ['CY'], topics: ['sanction', 'poi'], datasets: ['mock_sanctions'], programs: ['MOCK-EU-RUSSIA'], listedOn: '2022-03-15', aliases: ['Draskov Maritime'], synthetic: true },
  { id: 'MOCK-SAN-0002', caption: 'Viktor Lenkarev Draskov', schema: 'Person', countries: ['RU'], topics: ['sanction'], datasets: ['mock_sanctions'], programs: ['MOCK-US-OFAC'], listedOn: '2022-03-15', birthDate: '1970-02-11', aliases: ['V. L. Draskov'], synthetic: true },
  { id: 'MOCK-SAN-0003', caption: 'Karvos Trading FZE', schema: 'Company', countries: ['AE'], topics: ['sanction'], datasets: ['mock_sanctions'], programs: ['MOCK-UK-OFSI'], listedOn: '2023-02-24', aliases: ['Karvos FZE'], synthetic: true },
  { id: 'MOCK-SAN-0004', caption: 'Nadira Soltanova Bek', schema: 'Person', countries: ['IR'], topics: ['sanction', 'export.control'], datasets: ['mock_sanctions'], programs: ['MOCK-UN-1737'], listedOn: '2021-06-01', birthDate: '1981-12-05', aliases: [], synthetic: true },
  { id: 'MOCK-SAN-0005', caption: 'Zelmark Shipping Co', schema: 'Company', countries: ['PA'], topics: ['sanction', 'mare.detained'], datasets: ['mock_sanctions'], programs: ['MOCK-US-OFAC'], listedOn: '2024-01-18', aliases: ['Zelmark Ship'], synthetic: true }
];

// ---- Watch lists (all synthetic) ----
const W = (id, list, name, type, reason, date, risk, country, linked = []) => ({ watchlistEntryId: id, listName: list, entryName: name, entryType: type, reason, addedDate: date, riskLevel: risk, country, linkedRecords: linked, synthetic: true });
export const WATCHLISTS = [
  W('WL-0001', 'INTERNAL-HIGH-RISK', 'Aurelia Commodities Trading Ltd', 'ORGANIZATION', 'Open sanctions-evasion inquiry', '2023-09-06', 'HIGH', 'GB', ['AM-0005']),
  W('WL-0002', 'INTERNAL-HIGH-RISK', 'Baltic Meridian Shipping AS', 'ORGANIZATION', 'Vessels cited in transshipment inquiry', '2023-11-21', 'HIGH', 'NO', ['AM-0006']),
  W('WL-0003', 'INTERNAL-HIGH-RISK', 'Kestrel Petrochemicals SA', 'ORGANIZATION', 'Criminal bribery charges', '2022-07-15', 'HIGH', 'BR', ['AM-0007']),
  W('WL-0004', 'ADVERSE-MEDIA-MONITOR', 'Glencore PLC', 'ORGANIZATION', 'Prior corporate bribery and market-manipulation resolutions; monitor for recurrence', '2022-05-25', 'HIGH', 'JE', ['AM-0001', 'AM-0002', 'AM-0003']),
  W('WL-0005', 'ADVERSE-MEDIA-MONITOR', 'Northvale Mining Corp', 'ORGANIZATION', 'Environmental allegations; investigation pending', '2024-02-12', 'MEDIUM', 'CA', ['AM-0004']),
  W('WL-0006', 'ADVERSE-MEDIA-MONITOR', 'Vantage Ore Holdings', 'ORGANIZATION', 'Tax authority inquiry', '2024-05-31', 'MEDIUM', 'AU', ['AM-0012']),
  W('WL-0007', 'JURISDICTION-RISK', 'Panama', 'JURISDICTION', 'Enhanced due diligence for shipping registrations', '2024-01-01', 'MEDIUM', 'PA'),
  W('WL-0008', 'EXPORT-CONTROL-MOCK', 'Helix Metals Refining GmbH', 'ORGANIZATION', 'AML control failure; heightened monitoring of bullion flows', '2024-01-26', 'MEDIUM', 'DE', ['AM-0010']),
  W('WL-0009', 'INTERNAL-HIGH-RISK', 'Corvane Capital Advisors LLP', 'ORGANIZATION', 'Regulatory fine for disclosure failures', '2023-12-13', 'LOW', 'GB', ['AM-0013'])
];
