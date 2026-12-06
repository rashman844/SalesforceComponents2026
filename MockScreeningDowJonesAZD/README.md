> **Disclaimer:** Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.

# mock-compliance-mcp

Mock KYC/compliance services for Salesforce testing, exposed from one codebase:

| Mode | Entry point | Use |
|---|---|---|
| REST | `POST /api/v1/<service>` | Simplest path for an Apex callout |
| MCP over HTTP | `POST /mcp` | Remote MCP (stateless, JSON responses) |
| MCP over stdio | `npm run start:stdio` | Local Claude Desktop / Claude Code |

Deployed on **Azure App Service** (`azd up`). All data is **synthetic** except live OpenSanctions (sanctions, watchlist, PEP, KYB), GLEIF (KYB fallback, ownership) and NewsAPI.ai (adverse media) lookups. Glencore PLC items summarise the broad public record and must be verified before real use; every other company and person is fictional. The seven named governance individuals appear only as associated / non-adverse governance mentions and are intentionally **not** PEP or sanctions hits.

## Services
`entity_verification`, `adverse_media`, `pep`, `sanctions`, `watchlist`, `ownership`, and `screening` (several of them in one call).

## Request identifiers (what Apex sends)
| Field | Values |
|---|---|
| `requestType` | `search` (fuzzy lookup), `get` (by `entityId`), `screen` (match + decision; for entity_verification also verifies `registrationNumber`/`country`) |
| `dataFormat` | `structured`, `semi_structured` (Factiva-style `header` tags + `body` + `raw`), `unstructured` (raw `text`) |
| `outputFormat` | `json` (default) or `xml` |
| other | `name`, `entityId`, `country`, `dateOfBirth`, `registrationNumber`, `lei`, `listName`, `schema`, `threshold`, `limit` |

Aliases accepted: `semi`, `semi-structured`, `verify` (= screen), `lookup` (= get).

## Data sources
| Service | Live source | Key | Fallback |
|---|---|---|---|
| `entity_verification` (KYB) | OpenSanctions company match (`OPENSANCTIONS_ENTITY_DATASET`, default `default`, schema `Company`; registration number and LEI are sent as match properties). If OpenSanctions fails or has no hit it falls back to GLEIF (free) and then the mock registry | same OpenSanctions key | GLEIF, then fictional mock registry |
| `sanctions` | OpenSanctions (`OPENSANCTIONS_DATASET`, default `sanctions`) | `OPENSANCTIONS_API_KEY` or `X-OpenSanctions-Key` | mock sanctions |
| `watchlist` | OpenSanctions (`OPENSANCTIONS_WATCHLIST_DATASET`, default `default`; a lower-case `listName` such as `us_ofac_sdn` selects a specific dataset) | same OpenSanctions key | mock internal lists |
| `adverse_media` | [NewsAPI.ai](https://newsapi.ai/) article search, adverse-term query, risk tags from the text | `NEWSAPI_AI_KEY` or `X-NewsApi-Key` | mock articles incl. Glencore + 10 fictional companies |
| `ownership` | GLEIF relationship (Level 2) data | none | none |
| `pep` | OpenSanctions `peps` dataset (`OPENSANCTIONS_PEP_DATASET`, schema `Person`) | same OpenSanctions key | synthetic PEP list |

- **Keys per request:** Salesforce can store the keys on the Named Credential and send them as headers `X-OpenSanctions-Key` and `X-NewsApi-Key` (a request key wins over the env var). Keys are never logged or returned. Never put them in Apex or source control.
- **Fallback:** if a key is missing or a live call fails and `MOCK_FALLBACK` is not `false`, the service returns mock data with `source: "mock-fallback"` and `liveError`. With `MOCK_FALLBACK=false` it returns 502 instead. Live results have `mock: false`.
- Entity source: `entitySource` / env `ENTITY_SOURCE` = `auto` (OpenSanctions, then GLEIF, then mock; default), `opensanctions` (OpenSanctions only), `live`, `mock`, `both`. When OpenSanctions was tried and failed, the response carries `openSanctionsError`. A `get` by LEI goes to GLEIF.
- Watchlist `search` with no `name` (and `get` of mock ids) browses the mock lists, since OpenSanctions cannot list a dataset.
- Adverse media live search queries NewsAPI.ai on the name alone (phrase match in title or body, last `NEWSAPI_AI_LOOKBACK_DAYS` days, default 365) and returns each article in full: normalized fields plus `riskTags` (derived from the text) and the complete original provider object under `record.article`. The response also carries `totalResults`, `page` and `pages`. Use `limit` (up to 50) to return more. `get` takes a NewsAPI.ai article URI as `entityId`.

## Combined screening: `POST /api/v1/screening`
Select any combination of checks with boolean flags; they run in parallel and come back in **one JSON object with a section per selected check**:
```json
POST /api/v1/screening
{ "name": "Glencore PLC", "country": "CH",
  "entity": true, "adverseMedia": true, "sanctions": true, "watchlist": true, "pep": true, "ownership": true }
```
```json
{ "service": "screening", "requestId": "...", "timestamp": "...", "mock": false,
  "query": { "name": "Glencore PLC", ... },
  "selected": ["entity", "adverseMedia", "sanctions", "watchlist", "pep", "ownership"],
  "overallDecision": "MATCH",
  "entity":       { "source": "gleif.org (live)", "resultCount": 1, "screeningDecision": "...", "results": [ ... ] },
  "adverseMedia": { "source": "newsapi.ai (live)", "totalResults": 120, "results": [ ... ] },
  "sanctions":    { "source": "opensanctions.org (live)", "results": [ ... ] },
  "watchlist":    { "...": "..." }, "pep": { "...": "..." }, "ownership": { "...": "..." } }
```
- Flags accept `true`/`"true"`/`"yes"`/`1`; omit or `false` to skip a check. At least one is required, plus `name` (or `lei`). Aliases: `adversemedia`, `politicallyExposedPersons` (= `pep`), `entityVerification`.
- Defaults to `requestType: screen`; shared fields (`country`, `dateOfBirth`, `registrationNumber`, `lei`, `threshold`, `limit`, `dataFormat`, `outputFormat`, `listName`, `schema`, `entitySource`) apply to every selected check.
- Each section is that service's normal response (own `source`, `liveError`, fallback). One failing check does not fail the others: a hard error is reported inside its section as `{ "error", "status", "results": [] }`.
- `overallDecision` is the strongest `screeningDecision` across sections (`MATCH` > `POTENTIAL_MATCH` > `NO_MATCH`).
- Keys per request still work: send `X-OpenSanctions-Key` and `X-NewsApi-Key` headers once for the whole call.
- Also available as the MCP tool `screening`, and each check separately as its own tool/endpoint.

**Ownership** (`ownership`, or `ownership: true`) uses GLEIF relationship data: direct parent, ultimate parent, direct subsidiaries and parent reporting exceptions (e.g. `NATURAL_PERSONS`). It is the corporate hierarchy entities self-report to GLEIF, **not beneficial-owner (UBO) data**, and has no mock fallback (a failed or empty lookup returns `results: []`).

## Risk screening (Direct+ style): `POST /api/v1/risk_screening`
One call that returns the structure in `FSCScreeningLab/screening/risk-screening-response.json`: `transactionDetail`, `overallAssessment`, `entityVerification`, `principals`, `beneficialOwners` and `screening` (per-subject `inquiries[]` with `categoryResults`, `entities[]` and `summaryByRole`).
```json
{ "name": "Glencore PLC", "duns": "123456789", "jurisdiction": "JE", "dataFormat": "structured" }
```
- Inputs: `name` (required), `duns`, `jurisdiction` (ISO-2), `dataFormat` = `structured` | `semi_structured` | `unstructured`. Optional: `customerReference`, `threshold`, `maxSubjects` (default 10), `screenPrincipals`, `screenBeneficialOwners`.
- Flow: verify the entity (OpenSanctions company match, GLEIF fallback), fetch principals and owners (OpenSanctions director and ownership relations, GLEIF corporate parents), then screen the entity, each principal and each owner for PEP, sanctions, watchlist (one OpenSanctions match, split by topic) and adverse media (NewsAPI.ai, only risk-tagged articles).
- `structured` returns the full structure. `semi_structured` condenses each `entities[]` item to `header` + `body` + `raw`. `unstructured` replaces `entities[]`, principals and owners with `documentId` + `text`.
- No mock data: a source that fails is listed under `screening.dataSources` with `status: error`, and its checks return no hits.
- Derived or assumed (not provided by the sources): `overallAssessment.decision`, `riskScore`, `confidenceCode`, `pepType`, `reportedAllegations` levels, `reviewStatus`, `falsePositiveStatus`. D&B-only fields (`matchGrade`, `riskID`, `pepRating`, `dnbCode` values other than the beneficiary types) are not returned. Owner data is partial and is not a verified UBO register.

## Run locally
```bash
npm install
MOCK_API_TOKEN=secret npm start      # http://localhost:3000
npm test                             # service-layer smoke tests
curl -X POST localhost:3000/api/v1/adverse_media -H "Authorization: Bearer secret" -H "Content-Type: application/json" \
  -d '{"requestType":"screen","dataFormat":"unstructured","name":"Glencore PLC"}'
```
Env vars: see `.env.example`. Auth is a shared secret (`MOCK_API_TOKEN`) sent as `Authorization: Bearer <token>` or `X-API-Key`; leave it unset to disable auth (local dev only).

## Deploy to Azure (App Service)
`infra/` provisions a Linux App Service (Node 20, B1) plus Log Analytics, and `azd` zip-deploys the app. It uses no container registry or storage account, which keeps it compliant with locked-down subscriptions. Pick an allowed region (e.g. `eastus`).
```bash
az login && azd auth login
azd env new mock-compliance
azd env set AZURE_LOCATION eastus
azd env set MOCK_API_TOKEN $(openssl rand -hex 24)
azd env set OPENSANCTIONS_API_KEY <rotated key>   # optional (or send X-OpenSanctions-Key)
azd env set NEWSAPI_AI_KEY <key>                  # optional (or send X-NewsApi-Key)
azd up
curl "$(azd env get-value SERVICE_MCP_URL)/health"
```
Outputs: `SERVICE_MCP_URL`, `REST_ENDPOINT` (`.../api/v1`), `MCP_ENDPOINT` (`.../mcp`). The token and sanctions key are stored as App Service app settings; use Key Vault references for production.

### Connect Claude
```bash
claude mcp add --transport http mock-compliance "$(azd env get-value MCP_ENDPOINT)" --header "Authorization: Bearer $(azd env get-value MOCK_API_TOKEN)"
```
Local stdio (Claude Desktop): `{"command": "node", "args": ["/abs/path/src/stdio.js"], "env": {"OPENSANCTIONS_API_KEY": "<local only>"}}`.

## Salesforce setup
The Apex in `salesforce/` calls the service through a Named Credential called **`Mock_Compliance_MCP`** (`callout:Mock_Compliance_MCP/...`). The name must match exactly, and each org has to create it. No URL or token is stored in the code.

**Before you start:** deploy the app to Azure and note two values: the base URL `azd env get-value SERVICE_MCP_URL` (for example `https://app-<env>-<id>.azurewebsites.net`, with no trailing path) and the token `azd env get-value MOCK_API_TOKEN`.

### 1. Create the External Credential
Setup > **Named Credentials** > **External Credentials** tab > **New**.
1. Label `Mock Compliance EC`, Name `Mock_Compliance_EC`, Authentication Protocol **Custom**. Save.
2. Under **Principals**, click **New**: Parameter Name `MockCompliance`, Sequence Number `1`, Identity Type **Named Principal**. Save.
3. On the principal, **Authentication Parameters** > **Add**: Name `token`, Value = your `MOCK_API_TOKEN`. The value is encrypted and cannot be read back.
4. Under **Custom Headers**, click **New**: Name `Authorization`, Value `Bearer {!$Credential.Mock_Compliance_EC.token}`, Sequence Number `1`. (The service also accepts an `X-API-Key` header with the raw token.)
5. Optional live-data keys: add more custom headers `X-OpenSanctions-Key` and `X-NewsApi-Key`, each with its own principal parameter (for example `{!$Credential.Mock_Compliance_EC.osKey}`). Otherwise leave them off and set the keys on the App Service.

### 2. Create the Named Credential
Setup > **Named Credentials** > **Named Credentials** tab > **New**.
1. Label `Mock Compliance MCP`, **Name `Mock_Compliance_MCP`**.
2. URL = `SERVICE_MCP_URL` from above.
3. External Credential = `Mock_Compliance_EC`.
4. Leave **Generate Authorization Header** unchecked (the External Credential sets the header). Leave **Allow Formulas in HTTP Header** and **Allow Formulas in HTTP Body** unchecked unless you need them. Save.

### 3. Grant access
Setup > **Permission Sets** > New (for example `Mock Compliance Access`) > **External Credential Principal Access** > edit > add `Mock_Compliance_EC - MockCompliance` to Enabled. Assign the permission set to every user (and the integration or automation user) who runs the Apex or flow. Without it callouts fail with an "unauthorized" or "no access" error.

### 4. Deploy the Apex and test
1. Deploy `salesforce/` (`MockComplianceClient`, `ComplianceScreeningAction` and the test classes), for example with `sf project deploy start --source-dir salesforce`. Copy the folder into an SFDX project's `force-app` first if needed.
2. Run `salesforce/ExampleUsage.apex` in Anonymous Apex.
3. Troubleshoot: `401` = wrong or missing token, or the permission set is not assigned. `Unable to find named credential` = the name is not `Mock_Compliance_MCP`. `Endpoint not allowed` or `callout` errors = check the URL and that it has no trailing slash.

## Response shape (all services)
`service, requestType, dataFormat, requestId, timestamp, mock, query, resultCount, results[], notice` plus `screeningDecision` and `threshold` for `screen`. Each result carries `matchScore` and, depending on `dataFormat`, `record` (structured), `header/body/raw` (semi-structured) or `documentId/text` (unstructured).
