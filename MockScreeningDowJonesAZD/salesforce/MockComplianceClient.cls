// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
/**
 * Calls the mock compliance service (Heroku or any reachable host) from Apex.
 * Endpoint comes from the Named Credential "Mock_Compliance_MCP"; the shared secret
 * (MOCK_API_TOKEN) is held in the External Credential, never in code.
 */
public with sharing class MockComplianceClient {

    public enum Service { ENTITY_VERIFICATION, ADVERSE_MEDIA, PEP, SANCTIONS, WATCHLIST }
    public enum RequestType { SEARCH, GET_BY_ID, SCREEN }
    public enum DataFormat { STRUCTURED, SEMI_STRUCTURED, UNSTRUCTURED }
    public enum OutputFormat { JSON_FORMAT, XML_FORMAT }

    public class Request {
        public Service service;
        public RequestType requestType;
        public DataFormat dataFormat;       // the structure identifier
        public OutputFormat outputFormat;
        public String name;
        public String entityId;            // required for GET_BY_ID
        public String country;             // ISO-2
        public String dateOfBirth;         // YYYY-MM-DD
        public String registrationNumber;  // ENTITY_VERIFICATION + SCREEN
        public String lei;                 // ENTITY_VERIFICATION: 20-char LEI to verify/fetch
        public String entitySource;        // ENTITY_VERIFICATION: auto (default) | live | mock | both
        public String listName;            // WATCHLIST filter
        public Decimal threshold;
        public Integer pageLimit;

        // Defaults are set here (fully qualified) because field names match enum names,
        // and Apex is case-insensitive, so initializers would be an illegal forward reference.
        public Request() {
            this.requestType = MockComplianceClient.RequestType.SEARCH;
            this.dataFormat = MockComplianceClient.DataFormat.STRUCTURED;
            this.outputFormat = MockComplianceClient.OutputFormat.JSON_FORMAT;
        }
    }

    public class Response {
        public Integer statusCode;
        public String contentType;
        public String body;
        public Map<String, Object> json;   // populated for JSON output
        public Dom.Document xml;           // populated for XML output
    }

    public class ComplianceException extends Exception {}

    public static Response invoke(Request r) {
        if (r == null || r.service == null) throw new ComplianceException('service is required');

        Map<String, Object> body = new Map<String, Object>{
            'requestType'  => requestTypeName(r.requestType),
            'dataFormat'   => dataFormatName(r.dataFormat),
            'outputFormat' => r.outputFormat == OutputFormat.XML_FORMAT ? 'xml' : 'json'
        };
        putIf(body, 'name', r.name);
        putIf(body, 'entityId', r.entityId);
        putIf(body, 'country', r.country);
        putIf(body, 'dateOfBirth', r.dateOfBirth);
        putIf(body, 'registrationNumber', r.registrationNumber);
        putIf(body, 'lei', r.lei);
        putIf(body, 'entitySource', r.entitySource);
        putIf(body, 'listName', r.listName);
        putIf(body, 'threshold', r.threshold);
        putIf(body, 'limit', r.pageLimit);

        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Mock_Compliance_MCP/api/v1/' + serviceName(r.service));
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setTimeout(30000);
        req.setBody(JSON.serialize(body));

        HttpResponse res = new Http().send(req);
        Response out = new Response();
        out.statusCode = res.getStatusCode();
        out.contentType = res.getHeader('Content-Type');
        out.body = res.getBody();
        if (out.statusCode != 200) {
            throw new ComplianceException('Compliance service error ' + out.statusCode + ': ' + out.body);
        }
        if (r.outputFormat == OutputFormat.XML_FORMAT) {
            out.xml = new Dom.Document();
            out.xml.load(out.body);
        } else {
            out.json = (Map<String, Object>) JSON.deserializeUntyped(out.body);
        }
        return out;
    }

    /** Same services over MCP (JSON-RPC tools/call). Server returns JSON, so no SSE parsing is needed. */
    public static String callMcpTool(String toolName, Map<String, Object> arguments) {
        HttpRequest req = new HttpRequest();
        req.setEndpoint('callout:Mock_Compliance_MCP/mcp');
        req.setMethod('POST');
        req.setHeader('Content-Type', 'application/json');
        req.setHeader('Accept', 'application/json, text/event-stream');
        req.setTimeout(30000);
        req.setBody(JSON.serialize(new Map<String, Object>{
            'jsonrpc' => '2.0', 'id' => 1, 'method' => 'tools/call',
            'params' => new Map<String, Object>{ 'name' => toolName, 'arguments' => arguments }
        }));
        HttpResponse res = new Http().send(req);
        if (res.getStatusCode() != 200) throw new ComplianceException('MCP error ' + res.getStatusCode() + ': ' + res.getBody());
        Map<String, Object> rpc = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
        Map<String, Object> result = (Map<String, Object>) rpc.get('result');
        List<Object> content = (List<Object>) result.get('content');
        return (String) ((Map<String, Object>) content[0]).get('text');
    }

    // ---- helpers ----
    private static void putIf(Map<String, Object> m, String k, Object v) { if (v != null) m.put(k, v); }
    private static String serviceName(Service s) {
        if (s == Service.ENTITY_VERIFICATION) return 'entity_verification';
        if (s == Service.ADVERSE_MEDIA) return 'adverse_media';
        if (s == Service.PEP) return 'pep';
        if (s == Service.SANCTIONS) return 'sanctions';
        return 'watchlist';
    }
    private static String requestTypeName(RequestType t) {
        if (t == RequestType.GET_BY_ID) return 'get';
        return t == RequestType.SCREEN ? 'screen' : 'search';
    }
    private static String dataFormatName(DataFormat f) {
        if (f == DataFormat.SEMI_STRUCTURED) return 'semi_structured';
        return f == DataFormat.UNSTRUCTURED ? 'unstructured' : 'structured';
    }
}
