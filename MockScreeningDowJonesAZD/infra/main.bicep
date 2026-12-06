// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
targetScope = 'subscription'

@minLength(1)
@maxLength(40)
@description('Name of the azd environment, used to name resources.')
param environmentName string

@description('Azure region for all resources.')
param location string

@secure()
@description('Shared secret callers send as "Authorization: Bearer <token>" or "X-API-Key". Required.')
param mockApiToken string

@secure()
@description('Optional OpenSanctions API key for live sanctions results.')
param openSanctionsApiKey string = ''

@secure()
@description('Optional NewsAPI.ai key for live adverse media. Callers may instead send X-NewsApi-Key.')
param newsApiKey string = ''

var tags = { 'azd-env-name': environmentName }

resource rg 'Microsoft.Resources/resourceGroups@2022-09-01' = {
  name: 'rg-${environmentName}'
  location: location
  tags: tags
}

module app 'app.bicep' = {
  name: 'app'
  scope: rg
  params: {
    environmentName: environmentName
    location: location
    tags: tags
    mockApiToken: mockApiToken
    openSanctionsApiKey: openSanctionsApiKey
    newsApiKey: newsApiKey
  }
}

output SERVICE_MCP_URL string = app.outputs.url
output MCP_ENDPOINT string = '${app.outputs.url}/mcp'
output REST_ENDPOINT string = '${app.outputs.url}/api/v1'
