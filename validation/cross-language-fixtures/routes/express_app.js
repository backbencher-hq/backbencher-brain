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
