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

// Pages légales (obligatoires pour la connexion Google et les boutiques d'applications)
const LEGAL_CSS = 'body{font-family:system-ui,sans-serif;max-width:720px;margin:0 auto;padding:22px;line-height:1.55;color:#2d2545;background:#fffaf5}h1{color:#ff6f61}h2{margin-top:26px}a{color:#7b5cff}small{color:#7f7799}';
function legal(title, body) {
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + title + '</title><style>' + LEGAL_CSS + '</style></head><body><p><a href="/">← Retour à l\'application</a></p><h1>' + title + '</h1>' + body + '<p><small>Dernière mise à jour : 20 décembre 2026</small></p></body></html>';
}
const CONTACT = 'adminvocalia@gmail.com';
app.get('/confidentialite', (req, res) => res.type('html').send(legal('Politique de confidentialité', `
<p>Cette application (« Vocalia ») est un réseau social vocal avec salons, messages, cadeaux virtuels et familles. Voici les données que nous utilisons et pourquoi.</p>
<h2>Données collectées</h2>
<ul>
<li><b>Compte :</b> adresse e-mail, pseudo, mot de passe (stocké chiffré par notre prestataire d'authentification). Si tu te connectes avec Google, nous recevons ton adresse e-mail et ton nom de profil Google, rien d'autre.</li>
<li><b>Profil :</b> avatar, présentation, date d'anniversaire (si tu la renseignes), amis, famille, badges, pièces et objets virtuels.</li>
<li><b>Contenus :</b> messages de salons, de famille et privés, photos, GIF et courtes vidéos que tu publies.</li>
<li><b>Voix :</b> ta voix est transmise en direct aux autres participants du salon. Elle n'est pas enregistrée.</li>
<li><b>Usage :</b> salons visités, cadeaux envoyés et reçus, signalements, sanctions de modération.</li>
</ul>
<h2>Utilisation</h2>
<p>Ces données servent uniquement à faire fonctionner l'application : te connecter, afficher ton profil, permettre les échanges, la modération et la sécurité. Nous ne vendons pas tes données et ne les utilisons pas pour de la publicité.</p>
<h2>Prestataires</h2>
<p>Authentification et base de données : Supabase. Voix en direct : LiveKit. Hébergement : Render. Connexion Google : Google. Ils traitent les données uniquement pour fournir ce service.</p>
<h2>Durée et suppression</h2>
<p>Tes données sont conservées tant que ton compte existe. Pour supprimer ton compte et tes données, écris-nous à ${CONTACT}.</p>
<h2>Tes droits</h2>
<p>Tu peux demander l'accès, la correction ou la suppression de tes données à tout moment à ${CONTACT}.</p>
<h2>Âge minimum</h2>
<p>L'application est réservée aux personnes de 13 ans et plus.</p>
<h2>Contact</h2>
<p>${CONTACT}</p>`)));
app.get('/conditions', (req, res) => res.type('html').send(legal("Conditions d'utilisation", `
<p>En utilisant Vocalia, tu acceptes ces règles.</p>
<h2>Respect des autres</h2>
<p>Pas d'insultes, de harcèlement, de menaces, de contenus sexuels, violents ou haineux, ni de partage d'informations privées d'autres personnes. Les modérateurs peuvent couper un micro, exclure d'un salon ou suspendre un compte.</p>
<h2>Monnaie virtuelle</h2>
<p>Les pièces et cadeaux sont virtuels, n'ont aucune valeur en argent et ne peuvent pas être échangés contre de l'argent. Les achats de pièces sont définitifs, sauf obligation légale.</p>
<h2>Ton compte</h2>
<p>Tu es responsable de ton compte et de ton mot de passe. Un compte peut être suspendu en cas d'abus, de triche ou de fraude.</p>
<h2>Service</h2>
<p>Le service est fourni tel quel et peut évoluer ou être interrompu.</p>
<h2>Contact</h2>
<p>${CONTACT}</p>`)));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'index.html')));
// Fichiers servis à part (vidéos de cadeaux et fonds de salle), hors du fichier index.html
for (const ext of ['mp4', 'webp']) {
  app.get('/:n.' + ext, (req, res) => {
    if (!/^[a-z0-9_-]{1,40}$/.test(req.params.n)) return res.status(404).end();
    res.sendFile(path.join(__dirname, req.params.n + '.' + ext), (e) => { if (e && !res.headersSent) res.status(404).end(); });
  });
}

const port = process.env.PORT || 3000;
app.listen(port, () => console.log('Vocalia prêt sur le port ' + port));
