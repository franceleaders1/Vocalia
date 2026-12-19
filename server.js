// Serveur Vocalia : sert l'appli et fabrique les accès à la voix (LiveKit).
// Les clés viennent des variables d'environnement de Render, jamais du code.
const path = require('path');
const express = require('express');
const { AccessToken } = require('livekit-server-sdk');

const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = process.env;
if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
  console.error('Variables manquantes : LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET');
}

// Comptes : Supabase (adresse et clé publique, sans danger d'être dans le code)
const SUPABASE_URL = process.env.SUPABASE_URL || 'https://vkeixnqshcduyjxkjqen.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_KEY || 'sb_publishable_cnlg5eHGMj7dqtkln4JOkw_9Fyo8DOF';

// Vérifie le compte du joueur avec Supabase : renvoie { id, pseudo } ou null
async function whoIs(req) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!t) return null;
  try {
    const r = await fetch(SUPABASE_URL + '/auth/v1/user', { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + t } });
    if (!r.ok) return null;
    const u = await r.json();
    if (!u || !u.id) return null;
    let pseudo = (u.user_metadata && u.user_metadata.pseudo) || '';
    try {
      const p = await fetch(SUPABASE_URL + '/rest/v1/profiles?select=pseudo&id=eq.' + encodeURIComponent(u.id), { headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + t } });
      if (p.ok) { const rows = await p.json(); if (rows[0] && rows[0].pseudo) pseudo = rows[0].pseudo; }
    } catch (e) {}
    let banned = false;
    try {
      const m = await fetch(SUPABASE_URL + '/rest/v1/rpc/my_mod_state', { method: 'POST', headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: '{}' });
      if (m.ok) { const st = await m.json(); banned = !!(st && st.ban); }
    } catch (e) {}
    return { id: u.id, pseudo: pseudo || 'Joueur', banned };
  } catch (e) { return null; }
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
    const { room, meta } = req.body || {};
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(room || '')) return res.status(400).json({ error: 'salon invalide' });
    const user = await whoIs(req);
    if (!user) return res.status(401).json({ error: 'connexion requise' });
    if (user.banned) return res.status(403).json({ error: 'compte suspendu' });
    const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, {
      identity: user.id,
      name: String(user.pseudo).slice(0, 24),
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
