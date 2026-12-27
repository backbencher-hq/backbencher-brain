// JA-B06 client vocabulary: got / ofetch / $fetch / superagent / request / window.location.
async function loadGot() { return got.get('/api/a') }
async function loadOfetch() { return ofetch('/api/a') }
async function loadDollarFetch() { return $fetch('/api/a') }
async function loadSuperagent() { return superagent.get('/api/a') }
async function loadRequest() { return request.get('/api/a') }
function loadLocation() { window.location = '/api/a' }
