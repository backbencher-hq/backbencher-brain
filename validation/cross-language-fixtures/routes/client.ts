const BASE = 'http://localhost:5000'
const api = axios.create({ baseURL: BASE })

async function loadA() { return fetch('/api/a') }
async function loadABacktick() { return fetch(`/api/a`) }
async function loadAAbsolute() { return fetch('http://localhost:5000/api/a') }
async function loadABase() { return fetch(BASE + '/api/a') }
async function loadATemplate() { return fetch(`${BASE}/api/a`) }
async function loadB() { return axios.get('/api/b') }
async function loadBInstance() { return api.get('/api/b') }
async function loadUsers5() { return fetch('/api/users/5') }
async function loadUsersTemplate() { return fetch(`/api/users/${id}`) }
async function loadItems() { return fetch('/api/items') }
async function loadUser1() { return fetch('/api/users/1') }
async function loadB2() { return fetch('/api/b') }
async function loadMw() { return fetch('/api/mw') }

async function loadChained() { return fetch('/api/chained') }
async function loadMounted() { return fetch('/api2/mounted') }
async function loadFastifyObj() { return fetch('/fastify/obj') }
