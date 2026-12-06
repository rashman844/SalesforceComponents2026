// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
/**
 * Invocable action so Flow can call the mock compliance service (via MockComplianceClient).
 * Works in Screen Flows and Autolaunched Flows. In a record-triggered flow, add the action on the
 * "Run Asynchronously" path (callouts are not allowed on the immediate path).
 * Each input row makes one callout (Apex limit: 100 callouts per transaction).
 */
public with sharing class ComplianceScreeningAction {

    public class Input {
        @InvocableVariable(label='Service' required=true
            description='ENTITY_VERIFICATION, ADVERSE_MEDIA, PEP, SANCTIONS or WATCHLIST')
        public String service;
        @InvocableVariable(label='Request Type' description='SEARCH, GET_BY_ID or SCREEN (default SCREEN)')
        public String requestType;
        @InvocableVariable(label='Data Format' description='STRUCTURED, SEMI_STRUCTURED or UNSTRUCTURED (default STRUCTURED)')
        public String dataFormat;
        @InvocableVariable(label='Output Format' description='JSON or XML (default JSON)')
        public String outputFormat;
        @InvocableVariable(label='Name') public String name;
        @InvocableVariable(label='Record Id (for GET_BY_ID)') public String entityId;
        @InvocableVariable(label='Country (ISO-2)') public String country;
        @InvocableVariable(label='Date of Birth (YYYY-MM-DD)') public String dateOfBirth;
        @InvocableVariable(label='Registration Number') public String registrationNumber;
        @InvocableVariable(label='LEI (entity verification)') public String lei;
        @InvocableVariable(label='Entity Source' description='AUTO (live GLEIF then mock), LIVE, MOCK or BOTH') public String entitySource;
        @InvocableVariable(label='Watch List Name') public String listName;
        @InvocableVariable(label='Match Threshold (0-1)') public Decimal threshold;
        @InvocableVariable(label='Max Results') public Integer maxResults;
    }

    public class Output {
        @InvocableVariable(label='Success') public Boolean success;
        @InvocableVariable(label='HTTP Status Code') public Integer statusCode;
        @InvocableVariable(label='Screening Decision' description='MATCH, POTENTIAL_MATCH, NO_MATCH (SCREEN requests only)')
        public String screeningDecision;
        @InvocableVariable(label='Result Count') public Integer resultCount;
        @InvocableVariable(label='Top Match Score') public Decimal topMatchScore;
        @InvocableVariable(label='Data Source' description='e.g. opensanctions.org (live) or mock-fallback for sanctions')
        public String dataSource;
        @InvocableVariable(label='Summary') public String summary;
        @InvocableVariable(label='Raw Response (JSON or XML)') public String responseBody;
        @InvocableVariable(label='Error Message') public String errorMessage;
    }

    @InvocableMethod(label='Screen with Compliance Service' category='Compliance' callout=true
        description='Entity verification, adverse media, PEP, sanctions and watch list screening.')
    public static List<Output> run(List<Input> inputs) {
        List<Output> outputs = new List<Output>();
        for (Input i : inputs) {
            outputs.add(runOne(i));
        }
        return outputs;
    }

    private static Output runOne(Input i) {
        Output o = new Output();
        o.success = false;
        try {
            MockComplianceClient.Request r = new MockComplianceClient.Request();
            r.service = MockComplianceClient.Service.valueOf(key(i.service));
            r.requestType = String.isBlank(i.requestType) ? MockComplianceClient.RequestType.SCREEN
                : MockComplianceClient.RequestType.valueOf(key(i.requestType));
            r.dataFormat = String.isBlank(i.dataFormat) ? MockComplianceClient.DataFormat.STRUCTURED
                : MockComplianceClient.DataFormat.valueOf(key(i.dataFormat));
            r.outputFormat = (i.outputFormat != null && i.outputFormat.trim().equalsIgnoreCase('xml'))
                ? MockComplianceClient.OutputFormat.XML_FORMAT : MockComplianceClient.OutputFormat.JSON_FORMAT;
            r.name = i.name;
            r.entityId = i.entityId;
            r.country = i.country;
            r.dateOfBirth = i.dateOfBirth;
            r.registrationNumber = i.registrationNumber;
            r.lei = i.lei;
            r.entitySource = String.isBlank(i.entitySource) ? null : i.entitySource.trim().toLowerCase();
            r.listName = i.listName;
            r.threshold = i.threshold;
            r.pageLimit = i.maxResults;

            MockComplianceClient.Response res = MockComplianceClient.invoke(r);
            o.statusCode = res.statusCode;
            o.responseBody = res.body;

            if (res.json != null) {
                o.screeningDecision = (String) res.json.get('screeningDecision');
                o.dataSource = (String) res.json.get('source');
                Object rc = res.json.get('resultCount');
                o.resultCount = rc == null ? 0 : Integer.valueOf(String.valueOf(rc));
                List<Object> results = (List<Object>) res.json.get('results');
                if (results != null && !results.isEmpty()) {
                    Object s = ((Map<String, Object>) results[0]).get('matchScore');
                    if (s != null) o.topMatchScore = Decimal.valueOf(String.valueOf(s));
                }
            } else if (res.xml != null) {
                Dom.XmlNode root = res.xml.getRootElement();
                o.screeningDecision = childText(root, 'screeningDecision');
                o.dataSource = childText(root, 'source');
                String rc = childText(root, 'resultCount');
                o.resultCount = rc == null ? 0 : Integer.valueOf(rc);
            }
            o.success = true;
            o.summary = String.valueOf(r.service) + ' ' + String.valueOf(r.requestType)
                + (String.isBlank(i.name) ? '' : ' for "' + i.name + '"')
                + ': ' + (o.screeningDecision != null ? o.screeningDecision + ', ' : '')
                + o.resultCount + ' result(s)';
        } catch (Exception e) {
            // Never throw to the Flow; return the error so the Flow can branch on Success.
            o.errorMessage = e.getMessage();
            o.summary = 'Screening failed: ' + e.getMessage();
        }
        return o;
    }

    private static String key(String v) {
        return v == null ? null : v.trim().toUpperCase().replace('-', '_').replace(' ', '_');
    }

    private static String childText(Dom.XmlNode root, String name) {
        for (Dom.XmlNode c : root.getChildElements()) {
            if (c.getName() == name) return c.getText();
        }
        return null;
    }
}
