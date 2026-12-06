// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
const STOP = new Set(['plc', 'ltd', 'limited', 'inc', 'gmbh', 'sa', 'as', 'llp', 'corp', 'corporation', 'co', 'holdings', 'the', 'fze']);
export const norm = (s, dropSuffix = true) => {
  const t = String(s || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  return (dropSuffix ? t.filter((x) => !STOP.has(x)) : t).join(' ');
};
export function score(a, b) {
  const A = norm(a), B = norm(b);
  if (!A || !B) return 0;
  if (A === B) return 1;
  const ta = new Set(A.split(' ')), tb = new Set(B.split(' '));
  const inter = [...ta].filter((x) => tb.has(x)).length;
  const j = inter / new Set([...ta, ...tb]).size;
  if (A.includes(B) || B.includes(A)) return Math.max(j, 0.88);
  // Middle names / initials: every token of the shorter name (2+ tokens) appears in the longer one.
  const [small, big] = ta.size <= tb.size ? [ta, tb] : [tb, ta];
  if (small.size >= 2 && [...small].every((x) => big.has(x))) return Math.max(j, 0.85);
  return Math.round(j * 100) / 100;
}
export const bestScore = (query, names) => Math.max(0, ...names.filter(Boolean).map((n) => score(query, n)));
export const decision = (s, threshold) => (s >= 0.95 ? 'MATCH' : s >= threshold ? 'POTENTIAL_MATCH' : 'NO_MATCH');
