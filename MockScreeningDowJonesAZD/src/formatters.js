// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
// JSON / XML rendering helpers.
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const tag = (k) => {
  let t = String(k).replace(/[^A-Za-z0-9_.-]/g, '_');
  if (!/^[A-Za-z_]/.test(t)) t = '_' + t;
  return t;
};

const singular = (k) => {
  if (k.endsWith('ies')) return k.slice(0, -3) + 'y';
  if (k.endsWith('s') && !k.endsWith('ss') && k.length > 3) return k.slice(0, -1);
  return 'item';
};

function node(key, val, indent) {
  const pad = '  '.repeat(indent);
  const k = tag(key);
  if (val === null || val === undefined) return `${pad}<${k}/>`;
  if (Array.isArray(val)) {
    const child = singular(k);
    if (!val.length) return `${pad}<${k}/>`;
    return `${pad}<${k}>\n${val.map((v) => node(child, v, indent + 1)).join('\n')}\n${pad}</${k}>`;
  }
  if (typeof val === 'object') {
    const inner = Object.entries(val).map(([ck, cv]) => node(ck, cv, indent + 1)).join('\n');
    return `${pad}<${k}>\n${inner}\n${pad}</${k}>`;
  }
  const s = String(val);
  if (s.includes('\n') || s.length > 200) return `${pad}<${k}><![CDATA[${s.replace(/]]>/g, ']]]]><![CDATA[>')}]]></${k}>`;
  return `${pad}<${k}>${esc(s)}</${k}>`;
}

export function toXml(obj, root = 'response') {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${node(root, obj, 0)}\n`;
}

export function render(payload, outputFormat = 'json') {
  if (outputFormat === 'xml') return { contentType: 'application/xml; charset=utf-8', body: toXml(payload) };
  return { contentType: 'application/json; charset=utf-8', body: JSON.stringify(payload, null, 2) };
}
