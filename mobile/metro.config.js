// Aperçu dans le navigateur : le serveur ONIRIQUE n'autorise pas les appels venus d'une autre adresse, donc les
// /api/… de la page passent par Metro, qui les relaie au serveur choisi (le serveur local par défaut).
const { getDefaultConfig } = require('expo/metro-config');
const http = require('node:http');
const https = require('node:https');

const config = getDefaultConfig(__dirname);
const target = new URL(process.env.ONIRIQUE_API || 'http://localhost:4850');

config.server.enhanceMiddleware = (middleware) => (req, res, next) => {
  if (!req.url.startsWith('/api/')) return middleware(req, res, next);
  const lib = target.protocol === 'https:' ? https : http;
  const out = lib.request(new URL(req.url, target), { method: req.method, headers: { ...req.headers, host: target.host } }, (answer) => {
    res.writeHead(answer.statusCode, answer.headers);
    answer.pipe(res);
  });
  out.on('error', () => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: `Serveur injoignable : ${target.origin}` })); });
  req.pipe(out);
};

module.exports = config;
