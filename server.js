// Serveur Vocalia : sert l'appli et fabrique les accès à la voix (LiveKit).
// Les clés viennent des variables d'environnement de Render, jamais du code.
const path = require('path');
const express = require('express');
const { AccessToken } = require('livekit-server-sdk');

const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
  console.error('Variables manquantes : LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET');
}

const app = express();
app.use(express.json({ limit: '4kb' }));

// Anti-abus simple : 30 demandes par minute et par adresse
const hits = new Map();
setInterval(() => hits.clear(), 60 * 1000);
function limiter(req, res, next) {
  const ip = req.headers['x-forwarded-for'] || req.ip;
  const n = (hits.get(ip) || 0) + 1;
  hits.set(ip, n);
  if (n > 30) return res.status(429).json({ error: 'trop de demandes' });
  next();
}

app.get('/health', (req, res) => res.json({ ok: true }));

app.post('/token', limiter, async (req, res) => {
  try {
    const { room, name, identity, meta } = req.body || {};
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(room || '')) return res.status(400).json({ error: 'salon invalide' });
    if (!/^[a-zA-Z0-9_-]{4,40}$/.test(identity || '')) return res.status(400).json({ error: 'identité invalide' });
    const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity,
      name: String(name || 'Joueur').slice(0, 24),
      metadata: String(meta || '').slice(0, 200),
      ttl: '1h',
    });
    at.addGrant({ room, roomJoin: true, canPublish: true, canSubscribe: true, canPublishData: true });
    res.json({ token: await at.toJwt(), url: LIVEKIT_URL });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'erreur serveur' });
  }
});

// L'appli (une seule page)
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log('Vocalia prêt sur le port ' + port));
