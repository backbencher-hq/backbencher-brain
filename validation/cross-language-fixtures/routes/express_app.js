const express = require('express')
const app = express()

function listItems(req, res) { res.json([]) }
function getUser(req, res) { res.json({}) }

app.get('/api/items', listItems)
app.get('/api/users/:id', getUser)

function registerRoutes(router) {
  router.get('/api/b', function (req, res) { res.json([]) })
}

function auth(req, res, next) { next() }
function middlewareHandler(req, res) { res.json([]) }
app.get('/api/mw', auth, middlewareHandler)

// router.route chain (JA-B05): the verb is a CHAIN on the builder, not a call of the router.
function chainedHandler(req, res) { res.json([]) }
router.route('/api/chained').get(chainedHandler)

// mounted router: app.use('/api2', mountedRouter) serves its routes under the prefix.
const mountedRouter = express.Router()
function mountedHandler(req, res) { res.json([]) }
mountedRouter.get('/mounted', mountedHandler)
app.use('/api2', mountedRouter)

// Fastify object form (JA-B05): fastify.route({ method, url, handler }).
function fastifyObjHandler(req, reply) { reply.send({}) }
fastify.route({ method: 'GET', url: '/fastify/obj', handler: fastifyObjHandler })
