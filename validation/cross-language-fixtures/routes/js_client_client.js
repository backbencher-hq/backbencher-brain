// A JS CLIENT call `api.get('/api/a')` is a REQUEST, never a route DEFINITION. This file
// must produce NO http-contract row where it is the DEFINED side (the JA-B05 receiver
// broadening once listed `api` among the routers and made the Python client's
// `requests.get('/api/a')` pair with it — a python→javascript "hand-off" from one HTTP
// client to another).
const api = makeApi()
async function loadAFromJsClient() { return api.get('/api/a') }
