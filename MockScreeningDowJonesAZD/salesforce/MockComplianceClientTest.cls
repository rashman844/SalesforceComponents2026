// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
@IsTest
private class MockComplianceClientTest {

    private static HttpRequest lastRequest;

    /** Configurable mock that also captures the outgoing request so tests can assert on it. */
    private class Mock implements HttpCalloutMock {
        private Integer status;
        private String contentType;
        private String body;
        Mock(Integer status, String contentType, String body) {
            this.status = status;
            this.contentType = contentType;
            this.body = body;
        }
        public HttpResponse respond(HttpRequest req) {
            lastRequest = req;
            HttpResponse r = new HttpResponse();
            r.setStatusCode(status);
            r.setHeader('Content-Type', contentType);
            r.setBody(body);
            return r;
        }
    }

    private static final String JSON_OK =
        '{"service":"adverse_media","resultCount":1,"results":[{"matchScore":1}]}';

    private static MockComplianceClient.Request request(MockComplianceClient.Service s) {
        MockComplianceClient.Request r = new MockComplianceClient.Request();
        r.service = s;
        r.name = 'Example Holdings Ltd';
        return r;
    }

    private static Map<String, Object> sentBody() {
        return (Map<String, Object>) JSON.deserializeUntyped(lastRequest.getBody());
    }

    @IsTest static void invokeParsesJson() {
        Test.setMock(HttpCalloutMock.class, new Mock(200, 'application/json', JSON_OK));
        MockComplianceClient.Request r = request(MockComplianceClient.Service.ADVERSE_MEDIA);
        r.requestType = MockComplianceClient.RequestType.SCREEN;
        r.dataFormat = MockComplianceClient.DataFormat.UNSTRUCTURED;
        Test.startTest();
        MockComplianceClient.Response res = MockComplianceClient.invoke(r);
        Test.stopTest();
        System.assertEquals(200, res.statusCode);
        System.assertEquals('application/json', res.contentType);
        System.assertEquals(1, (Integer) res.json.get('resultCount'));
        System.assertEquals(null, res.xml);
    }

    @IsTest static void invokeParsesXml() {
        String xml = '<response><screeningDecision>MATCH</screeningDecision><resultCount>2</resultCount></response>';
        Test.setMock(HttpCalloutMock.class, new Mock(200, 'application/xml', xml));
        MockComplianceClient.Request r = request(MockComplianceClient.Service.SANCTIONS);
        r.outputFormat = MockComplianceClient.OutputFormat.XML_FORMAT;
        Test.startTest();
        MockComplianceClient.Response res = MockComplianceClient.invoke(r);
        Test.stopTest();
        System.assertEquals(null, res.json);
        System.assertEquals('response', res.xml.getRootElement().getName());
        System.assertEquals('xml', sentBody().get('outputFormat'));
    }

    @IsTest static void requestDefaults() {
        MockComplianceClient.Request r = new MockComplianceClient.Request();
        System.assertEquals(MockComplianceClient.RequestType.SEARCH, r.requestType);
        System.assertEquals(MockComplianceClient.DataFormat.STRUCTURED, r.dataFormat);
        System.assertEquals(MockComplianceClient.OutputFormat.JSON_FORMAT, r.outputFormat);
    }

    @IsTest static void sendsNamedCredentialEndpointAndPost() {
        Test.setMock(HttpCalloutMock.class, new Mock(200, 'application/json', JSON_OK));
        Test.startTest();
        MockComplianceClient.invoke(request(MockComplianceClient.Service.PEP));
        Test.stopTest();
        System.assertEquals('callout:Mock_Compliance_MCP/api/v1/pep', lastRequest.getEndpoint());
        System.assertEquals('POST', lastRequest.getMethod());
        System.assertEquals('application/json', lastRequest.getHeader('Content-Type'));
    }

    @IsTest static void mapsEveryServiceToItsPath() {
        Map<MockComplianceClient.Service, String> expected = new Map<MockComplianceClient.Service, String>{
            MockComplianceClient.Service.ENTITY_VERIFICATION => 'entity_verification',
            MockComplianceClient.Service.ADVERSE_MEDIA => 'adverse_media',
            MockComplianceClient.Service.PEP => 'pep',
            MockComplianceClient.Service.SANCTIONS => 'sanctions',
            MockComplianceClient.Service.WATCHLIST => 'watchlist'
        };
        Test.setMock(HttpCalloutMock.class, new Mock(200, 'application/json', JSON_OK));
        Test.startTest();
        for (MockComplianceClient.Service s : expected.keySet()) {
            MockComplianceClient.invoke(request(s));
            System.assert(lastRequest.getEndpoint().endsWith('/api/v1/' + expected.get(s)), String.valueOf(s));
        }
        Test.stopTest();
    }

    @IsTest static void mapsRequestTypeAndDataFormat() {
        Test.setMock(HttpCalloutMock.class, new Mock(200, 'application/json', JSON_OK));
        Test.startTest();

        MockComplianceClient.Request r = request(MockComplianceClient.Service.PEP);
        r.requestType = MockComplianceClient.RequestType.GET_BY_ID;
        r.dataFormat = MockComplianceClient.DataFormat.SEMI_STRUCTURED;
        MockComplianceClient.invoke(r);
        System.assertEquals('get', sentBody().get('requestType'));
        System.assertEquals('semi_structured', sentBody().get('dataFormat'));

        r.requestType = MockComplianceClient.RequestType.SCREEN;
        r.dataFormat = MockComplianceClient.DataFormat.UNSTRUCTURED;
        MockComplianceClient.invoke(r);
        System.assertEquals('screen', sentBody().get('requestType'));
        System.assertEquals('unstructured', sentBody().get('dataFormat'));

        r.requestType = MockComplianceClient.RequestType.SEARCH;
        r.dataFormat = MockComplianceClient.DataFormat.STRUCTURED;
        MockComplianceClient.invoke(r);
        System.assertEquals('search', sentBody().get('requestType'));
        System.assertEquals('structured', sentBody().get('dataFormat'));
        System.assertEquals('json', sentBody().get('outputFormat'));
        Test.stopTest();
    }

    @IsTest static void sendsOptionalFieldsOnlyWhenSet() {
        Test.setMock(HttpCalloutMock.class, new Mock(200, 'application/json', JSON_OK));
        MockComplianceClient.Request r = request(MockComplianceClient.Service.ENTITY_VERIFICATION);
        r.entityId = 'E-1';
        r.country = 'GB';
        r.dateOfBirth = '1980-01-31';
        r.registrationNumber = '12345678';
        r.lei = '5493001KJTIIGC8Y1R12';
        r.entitySource = 'mock';
        r.listName = 'internal';
        r.threshold = 0.8;
        r.pageLimit = 5;
        Test.startTest();
        MockComplianceClient.invoke(r);
        Map<String, Object> full = sentBody();
        MockComplianceClient.invoke(request(MockComplianceClient.Service.ENTITY_VERIFICATION));
        Map<String, Object> minimal = sentBody();
        Test.stopTest();

        System.assertEquals('Example Holdings Ltd', full.get('name'));
        System.assertEquals('E-1', full.get('entityId'));
        System.assertEquals('GB', full.get('country'));
        System.assertEquals('1980-01-31', full.get('dateOfBirth'));
        System.assertEquals('12345678', full.get('registrationNumber'));
        System.assertEquals('5493001KJTIIGC8Y1R12', full.get('lei'));
        System.assertEquals('mock', full.get('entitySource'));
        System.assertEquals('internal', full.get('listName'));
        System.assertEquals(0.8, (Decimal) full.get('threshold'));
        System.assertEquals(5, (Integer) full.get('limit'));

        System.assertEquals(false, minimal.containsKey('entityId'));
        System.assertEquals(false, minimal.containsKey('country'));
        System.assertEquals(false, minimal.containsKey('threshold'));
        System.assertEquals(false, minimal.containsKey('limit'));
    }

    @IsTest static void nullRequestThrows() {
        try {
            MockComplianceClient.invoke(null);
            System.assert(false, 'expected ComplianceException');
        } catch (MockComplianceClient.ComplianceException e) {
            System.assert(e.getMessage().contains('service is required'));
        }
    }

    @IsTest static void missingServiceThrows() {
        try {
            MockComplianceClient.invoke(new MockComplianceClient.Request());
            System.assert(false, 'expected ComplianceException');
        } catch (MockComplianceClient.ComplianceException e) {
            System.assert(e.getMessage().contains('service is required'));
        }
    }

    @IsTest static void non200ThrowsWithStatusAndBody() {
        Test.setMock(HttpCalloutMock.class, new Mock(401, 'application/json', '{"error":"Unauthorized"}'));
        Test.startTest();
        try {
            MockComplianceClient.invoke(request(MockComplianceClient.Service.SANCTIONS));
            System.assert(false, 'expected ComplianceException');
        } catch (MockComplianceClient.ComplianceException e) {
            System.assert(e.getMessage().contains('401'));
            System.assert(e.getMessage().contains('Unauthorized'));
        }
        Test.stopTest();
    }

    @IsTest static void callMcpToolReturnsTextContent() {
        String rpc = '{"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"{\\"ok\\":true}"}]}}';
        Test.setMock(HttpCalloutMock.class, new Mock(200, 'application/json', rpc));
        Test.startTest();
        String text = MockComplianceClient.callMcpTool('pep', new Map<String, Object>{ 'name' => 'Test Name' });
        Test.stopTest();
        System.assertEquals('{"ok":true}', text);
        System.assertEquals('callout:Mock_Compliance_MCP/mcp', lastRequest.getEndpoint());
        System.assertEquals('POST', lastRequest.getMethod());
        Map<String, Object> sent = sentBody();
        System.assertEquals('tools/call', sent.get('method'));
        Map<String, Object> params = (Map<String, Object>) sent.get('params');
        System.assertEquals('pep', params.get('name'));
        System.assertEquals('Test Name', ((Map<String, Object>) params.get('arguments')).get('name'));
    }

    @IsTest static void callMcpToolNon200Throws() {
        Test.setMock(HttpCalloutMock.class, new Mock(500, 'text/plain', 'boom'));
        Test.startTest();
        try {
            MockComplianceClient.callMcpTool('pep', new Map<String, Object>());
            System.assert(false, 'expected ComplianceException');
        } catch (MockComplianceClient.ComplianceException e) {
            System.assert(e.getMessage().contains('MCP error 500'));
        }
        Test.stopTest();
    }
}
