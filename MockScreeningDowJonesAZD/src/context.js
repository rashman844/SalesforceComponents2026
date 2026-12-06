// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
// Request-scoped API keys, e.g. from X-OpenSanctions-Key / X-NewsApi-Key headers set on a Salesforce Named Credential.
// Keys are never logged or returned. Falls back to environment variables when a header is absent.
import { AsyncLocalStorage } from 'node:async_hooks';
const store = new AsyncLocalStorage();
export const withKeys = (keys, fn) => store.run(keys || {}, fn);
export const requestKey = (name) => store.getStore()?.[name] || undefined;
/** Where a key would come from: 'request-header', 'env' or 'none'. Never exposes the key itself. */
export const keySource = (name, envVar) => (requestKey(name) ? 'request-header' : process.env[envVar] ? 'env' : 'none');
/** Length of the key in use (for diagnosing mangled values); never the key itself. */
export const keyLength = (name, envVar) => (requestKey(name) || process.env[envVar] || '').length;
/** Coarse shape of the key in use: 'hex', 'alphanumeric' or 'other' (spaces/symbols). Never the key itself. */
export const keyShape = (name, envVar) => { const k = requestKey(name) || process.env[envVar] || ''; return !k ? 'none' : /^\{!.*\}$/.test(k) ? 'unresolved-merge-field' : /^[0-9a-f]+$/i.test(k) ? 'hex' : /^[A-Za-z0-9]+$/.test(k) ? 'alphanumeric' : 'other'; };
/** Salesforce leaves a Named Credential merge field as literal text when it cannot resolve it. */
export const unresolvedMergeField = (key) => /^\{!.*\}$/.test(String(key || ''));
export const MERGE_FIELD_ERROR = 'Named Credential merge field not resolved: the header value is literal text like "{!$Credential...}". Check the External Credential name, the principal parameter name/value and the permission set';
