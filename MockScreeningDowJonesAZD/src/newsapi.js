// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
// Thin NewsAPI.ai (Event Registry) client for adverse media. The API key comes from the request context
// (X-NewsApi-Key header, e.g. a Salesforce Named Credential) or the NEWSAPI_AI_KEY env var. It is never logged or returned.
import { requestKey, unresolvedMergeField, MERGE_FIELD_ERROR } from './context.js';

const base = () => (process.env.NEWSAPI_AI_BASE_URL || 'https://eventregistry.org').replace(/\/$/, '');

// Terms that make coverage "adverse". Matched against title/body to build the query and the risk tags.
export const RISK_TERMS = {
  FRAUD: ['fraud', 'fraudulent', 'scam', 'embezzlement', 'misappropriation'],
  BRIBERY_CORRUPTION: ['bribery', 'bribe', 'corruption', 'kickback'],
  MONEY_LAUNDERING: ['money laundering', 'laundering'],
  SANCTIONS: ['sanctions', 'sanctioned', 'blacklisted'],
  INVESTIGATION: ['investigation', 'investigated', 'probe', 'indicted', 'charged', 'prosecuted'],
  LITIGATION_PENALTY: ['lawsuit', 'fined', 'penalty', 'settlement', 'convicted'],
  ENVIRONMENTAL_LABOUR: ['pollution', 'spill', 'forced labour', 'human rights', 'violation'],
  MISCONDUCT: ['scandal', 'misconduct', 'cartel', 'price fixing', 'insider trading', 'tax evasion']
};
export const riskTags = (text) => {
  const t = String(text || '').toLowerCase();
  return Object.entries(RISK_TERMS).filter(([, words]) => words.some((w) => t.includes(w))).map(([tag]) => tag);
};

function apiKey() {
  const key = requestKey('newsApi') || process.env.NEWSAPI_AI_KEY;
  if (!key) throw new Error('NEWSAPI_AI_KEY is not set');
  if (unresolvedMergeField(key)) throw new Error(MERGE_FIELD_ERROR);
  return key;
}

async function post(path, body) {
  const res = await fetch(`${base()}/api/v1/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ ...body, apiKey: apiKey() }),
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`NewsAPI.ai HTTP ${res.status}`);
  const data = await res.json();
  if (data?.error) throw new Error(`NewsAPI.ai error: ${String(data.error).slice(0, 120)}`);
  return data;
}

const day = (d) => d.toISOString().slice(0, 10);

export function normalizeArticle(a, name) {
  const text = `${a.title || ''} ${a.body || ''}`;
  const inTitle = name && String(a.title || '').toLowerCase().includes(String(name).toLowerCase());
  return {
    id: a.uri,
    headline: a.title || '',
    body: a.body || '',
    publicationDate: a.dateTime || a.date || null,
    sourceName: a.source?.title || a.source?.uri || 'unknown',
    url: a.url || null,
    language: a.lang || null,
    sentiment: typeof a.sentiment === 'number' ? a.sentiment : null,
    riskTags: riskTags(text),
    nameInHeadline: Boolean(inTitle),
    source: 'newsapi.ai',
    article: a // the complete article object exactly as NewsAPI.ai returned it
  };
}

export async function liveSearch({ name, limit = 10 }) {
  const lookback = Number(process.env.NEWSAPI_AI_LOOKBACK_DAYS) || 365;
  const start = new Date(Date.now() - lookback * 86400000);
  const data = await post('article/getArticles', {
    action: 'getArticles',
    keyword: name,
    keywordLoc: 'body,title',
    keywordSearchMode: 'phrase',
    dateStart: day(start),
    dateEnd: day(new Date()),
    resultType: 'articles',
    articlesSortBy: 'date',
    articlesCount: Math.min(limit, 100),
    articleBodyLen: -1,
    includeArticleSentiment: true,
    includeArticleCategories: true,
    includeArticleConcepts: true,
    includeArticleLocation: true,
    includeSourceTitle: true,
    isDuplicateFilter: 'skipDuplicates'
  });
  const a = data.articles || {};
  const results = (a.results || []).map((x) => normalizeArticle(x, name));
  return { results, totalResults: a.totalResults ?? results.length, page: a.page ?? 1, pages: a.pages ?? 1 };
}

export async function liveGet(uri) {
  const data = await post('article/getArticle', { action: 'getArticle', articleUri: uri, resultType: 'info', infoArticleBodyLen: 3000, includeArticleSentiment: true });
  const a = data?.[uri]?.info;
  if (!a) return [];
  return [normalizeArticle(a)];
}
