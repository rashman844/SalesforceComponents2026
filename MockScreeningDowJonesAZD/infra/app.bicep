// DISCLAIMER: Component is provided as is and is not provided with any maintenance support or warranty either implied or given, component is not an official salesforce component.
param environmentName string
param location string
param tags object
@secure()
param mockApiToken string
@secure()
param openSanctionsApiKey string
@secure()
param newsApiKey string = ''
@description('App Service plan SKU')
param skuName string = 'B1'

var token = toLower(uniqueString(subscription().id, resourceGroup().id, environmentName))

resource logs 'Microsoft.OperationalInsights/workspaces@2022-10-01' = {
  name: 'log-${token}'
  location: location
  tags: tags
  properties: { sku: { name: 'PerGB2018' }, retentionInDays: 30 }
}

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: 'plan-${token}'
  location: location
  tags: tags
  kind: 'linux'
  sku: { name: skuName }
  properties: { reserved: true }
}

resource site 'Microsoft.Web/sites@2023-12-01' = {
  name: 'app-${environmentName}-${take(token, 6)}'
  location: location
  // azd-service-name lets `azd deploy` find this app for the "api" service
  tags: union(tags, { 'azd-service-name': 'api' })
  kind: 'app,linux'
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      linuxFxVersion: 'NODE|20-lts'
      appCommandLine: 'node src/http.js'
      alwaysOn: true
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      healthCheckPath: '/health'
      appSettings: [
        { name: 'SCM_DO_BUILD_DURING_DEPLOYMENT', value: 'true' }
        { name: 'MOCK_API_TOKEN', value: mockApiToken }
        { name: 'OPENSANCTIONS_API_KEY', value: openSanctionsApiKey }
        { name: 'NEWSAPI_AI_KEY', value: newsApiKey }
        { name: 'OPENSANCTIONS_DATASET', value: 'sanctions' }
        { name: 'OPENSANCTIONS_WATCHLIST_DATASET', value: 'default' }
        { name: 'OPENSANCTIONS_PEP_DATASET', value: 'peps' }
        { name: 'OPENSANCTIONS_ENTITY_DATASET', value: 'default' }
        { name: 'MOCK_FALLBACK', value: 'true' }
        { name: 'ENTITY_SOURCE', value: 'auto' }
      ]
    }
  }
}

resource diag 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'to-log-analytics'
  scope: site
  properties: {
    workspaceId: logs.id
    logs: [ { category: 'AppServiceConsoleLogs', enabled: true }, { category: 'AppServiceHTTPLogs', enabled: true } ]
  }
}

output url string = 'https://${site.properties.defaultHostName}'
