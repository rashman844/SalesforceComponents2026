// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
// Anonymous Apex examples
MockComplianceClient.Request r = new MockComplianceClient.Request();
r.service      = MockComplianceClient.Service.ADVERSE_MEDIA;
r.requestType  = MockComplianceClient.RequestType.SCREEN;
r.dataFormat   = MockComplianceClient.DataFormat.SEMI_STRUCTURED;   // STRUCTURED | SEMI_STRUCTURED | UNSTRUCTURED
r.outputFormat = MockComplianceClient.OutputFormat.JSON_FORMAT;     // or XML_FORMAT
r.name         = 'Glencore PLC';
MockComplianceClient.Response res = MockComplianceClient.invoke(r);
System.debug(res.json.get('screeningDecision'));

// Sanctions via OpenSanctions (live if the server has OPENSANCTIONS_API_KEY set)
MockComplianceClient.Request s = new MockComplianceClient.Request();
s.service = MockComplianceClient.Service.SANCTIONS;
s.requestType = MockComplianceClient.RequestType.SCREEN;
s.name = 'Test Name';
s.country = 'RU';
System.debug(MockComplianceClient.invoke(s).body);

// Through MCP instead of REST
System.debug(MockComplianceClient.callMcpTool('pep', new Map<String, Object>{ 'requestType' => 'screen', 'name' => 'Mateus Braga-Whitfield' }));
