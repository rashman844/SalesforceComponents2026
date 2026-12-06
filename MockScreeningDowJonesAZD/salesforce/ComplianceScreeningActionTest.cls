// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
@IsTest
private class ComplianceScreeningActionTest {

    private static HttpRequest lastRequest;

    private class FixedMock implements HttpCalloutMock {
        private Integer status;
        private String contentType;
        private String body;
        FixedMock(Integer status, String contentType, String body) {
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

    private static final String JSON_MATCH =
        '{"screeningDecision":"MATCH","resultCount":1,"source":"mock-fallback","results":[{"matchScore":1}]}';

    private static void mockOk() {
        Test.setMock(HttpCalloutMock.class, new FixedMock(200, 'application/json', JSON_MATCH));
    }

    private static ComplianceScreeningAction.Input input() {
        ComplianceScreeningAction.Input i = new ComplianceScreeningAction.Input();
        i.service = 'adverse media';
        i.requestType = 'screen';
        i.dataFormat = 'semi-structured';
        i.name = 'Glencore PLC';
        return i;
    }

    private static ComplianceScreeningAction.Output runOne(ComplianceScreeningAction.Input i) {
        return ComplianceScreeningAction.run(new List<ComplianceScreeningAction.Input>{ i })[0];
    }

    private static Map<String, Object> sentBody() {
        return (Map<String, Object>) JSON.deserializeUntyped(lastRequest.getBody());
    }

    @IsTest static void successPath() {
        mockOk();
        Test.startTest();
        ComplianceScreeningAction.Output o = runOne(input());
        Test.stopTest();
        System.assert(o.success);
        System.assertEquals(200, o.statusCode);
        System.assertEquals('MATCH', o.screeningDecision);
        System.assertEquals('mock-fallback', o.dataSource);
        System.assertEquals(1, o.resultCount);
        System.assertEquals(1, o.topMatchScore);
        System.assertNotEquals(null, o.responseBody);
        System.assert(o.summary.contains('Glencore PLC'));
        System.assert(o.summary.contains('MATCH'));
    }

    @IsTest static void defaultsApplyWhenOptionalInputsBlank() {
        mockOk();
        ComplianceScreeningAction.Input i = new ComplianceScreeningAction.Input();
        i.service = 'PEP';
        Test.startTest();
        ComplianceScreeningAction.Output o = runOne(i);
        Test.stopTest();
        System.assert(o.success);
        System.assertEquals('screen', sentBody().get('requestType'));
        System.assertEquals('structured', sentBody().get('dataFormat'));
        System.assertEquals('json', sentBody().get('outputFormat'));
        System.assert(lastRequest.getEndpoint().endsWith('/api/v1/pep'));
    }

    @IsTest static void inputsAreMappedToTheRequest() {
        mockOk();
        ComplianceScreeningAction.Input i = new ComplianceScreeningAction.Input();
        i.service = 'entity-verification';
        i.requestType = 'get_by_id';
        i.dataFormat = 'unstructured';
        i.entityId = 'E-1';
        i.name = 'Example Holdings Ltd';
        i.country = 'GB';
        i.dateOfBirth = '1980-01-31';
        i.registrationNumber = '12345678';
        i.lei = '5493001KJTIIGC8Y1R12';
        i.entitySource = ' MOCK ';
        i.listName = 'internal';
        i.threshold = 0.9;
        i.maxResults = 7;
        Test.startTest();
        ComplianceScreeningAction.Output o = runOne(i);
        Test.stopTest();
        System.assert(o.success);
        Map<String, Object> b = sentBody();
        System.assertEquals('get', b.get('requestType'));
        System.assertEquals('unstructured', b.get('dataFormat'));
        System.assertEquals('E-1', b.get('entityId'));
        System.assertEquals('GB', b.get('country'));
        System.assertEquals('1980-01-31', b.get('dateOfBirth'));
        System.assertEquals('12345678', b.get('registrationNumber'));
        System.assertEquals('5493001KJTIIGC8Y1R12', b.get('lei'));
        System.assertEquals('mock', b.get('entitySource'));
        System.assertEquals('internal', b.get('listName'));
        System.assertEquals(0.9, (Decimal) b.get('threshold'));
        System.assertEquals(7, (Integer) b.get('limit'));
        System.assert(lastRequest.getEndpoint().endsWith('/api/v1/entity_verification'));
    }

    @IsTest static void allServicesAreAccepted() {
        mockOk();
        Test.startTest();
        for (String s : new List<String>{ 'ENTITY_VERIFICATION', 'ADVERSE_MEDIA', 'PEP', 'SANCTIONS', 'WATCHLIST' }) {
            ComplianceScreeningAction.Input i = input();
            i.service = s;
            System.assert(runOne(i).success, s);
        }
        Test.stopTest();
    }

    @IsTest static void xmlOutputIsParsed() {
        String xml = '<response><screeningDecision>POTENTIAL_MATCH</screeningDecision>'
            + '<source>mock</source><resultCount>3</resultCount></response>';
        Test.setMock(HttpCalloutMock.class, new FixedMock(200, 'application/xml', xml));
        ComplianceScreeningAction.Input i = input();
        i.outputFormat = 'xml';
        Test.startTest();
        ComplianceScreeningAction.Output o = runOne(i);
        Test.stopTest();
        System.assert(o.success);
        System.assertEquals('POTENTIAL_MATCH', o.screeningDecision);
        System.assertEquals('mock', o.dataSource);
        System.assertEquals(3, o.resultCount);
        System.assertEquals('xml', sentBody().get('outputFormat'));
    }

    @IsTest static void xmlWithoutResultCountDefaultsToZero() {
        Test.setMock(HttpCalloutMock.class, new FixedMock(200, 'application/xml', '<response></response>'));
        ComplianceScreeningAction.Input i = input();
        i.outputFormat = 'XML';
        Test.startTest();
        ComplianceScreeningAction.Output o = runOne(i);
        Test.stopTest();
        System.assert(o.success);
        System.assertEquals(0, o.resultCount);
        System.assertEquals(null, o.screeningDecision);
    }

    @IsTest static void jsonWithoutResultsLeavesScoreNull() {
        Test.setMock(HttpCalloutMock.class, new FixedMock(200, 'application/json', '{"results":[]}'));
        Test.startTest();
        ComplianceScreeningAction.Output o = runOne(input());
        Test.stopTest();
        System.assert(o.success);
        System.assertEquals(0, o.resultCount);
        System.assertEquals(null, o.topMatchScore);
        System.assertEquals(null, o.screeningDecision);
    }

    @IsTest static void multipleInputsReturnOneOutputEach() {
        mockOk();
        ComplianceScreeningAction.Input bad = input();
        bad.service = 'nope';
        Test.startTest();
        List<ComplianceScreeningAction.Output> out = ComplianceScreeningAction.run(
            new List<ComplianceScreeningAction.Input>{ input(), bad, input() });
        Test.stopTest();
        System.assertEquals(3, out.size());
        System.assert(out[0].success);
        System.assertEquals(false, out[1].success);
        System.assert(out[2].success);
    }

    @IsTest static void emptyInputListReturnsEmptyOutput() {
        System.assertEquals(0, ComplianceScreeningAction.run(new List<ComplianceScreeningAction.Input>()).size());
    }

    @IsTest static void httpErrorReturnsFailureNotException() {
        Test.setMock(HttpCalloutMock.class, new FixedMock(401, 'application/json', '{"error":"Unauthorized"}'));
        Test.startTest();
        ComplianceScreeningAction.Output o = runOne(input());
        Test.stopTest();
        System.assertEquals(false, o.success);
        System.assert(o.errorMessage.contains('401'));
        System.assert(o.summary.startsWith('Screening failed'));
    }

    @IsTest static void badServiceReturnsFailure() {
        ComplianceScreeningAction.Input i = input();
        i.service = 'not_a_service';
        ComplianceScreeningAction.Output o = runOne(i);
        System.assertEquals(false, o.success);
        System.assertNotEquals(null, o.errorMessage);
    }

    @IsTest static void blankServiceReturnsFailure() {
        ComplianceScreeningAction.Input i = input();
        i.service = null;
        ComplianceScreeningAction.Output o = runOne(i);
        System.assertEquals(false, o.success);
    }

    @IsTest static void badRequestTypeReturnsFailure() {
        ComplianceScreeningAction.Input i = input();
        i.requestType = 'delete';
        System.assertEquals(false, runOne(i).success);
    }
}
