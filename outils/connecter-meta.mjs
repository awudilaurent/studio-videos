// Relie les pages Facebook (et plus tard Instagram) aux deux chaînes, pour la publication automatique des Reels.
// À lancer UNE fois sur ton PC :   node "C:\Users\Laurent NW\studio-videos\outils\connecter-meta.mjs"
//
// Ce que fait le programme :
//   1. il te demande la « clé secrète » de l'application Meta « Studio videos » (tu la colles, elle ne s'affiche pas) ;
//   2. il ouvre Facebook dans ton navigateur : tu choisis tes pages et tu cliques « Autoriser » ;
//   3. il récupère les clés des pages (permanentes) et les range directement dans les « secrets » GitHub des deux dépôts.
// Aucune clé n'est affichée ni enregistrée sur le disque.
import http from 'node:http';
import crypto from 'node:crypto';
import readline from 'node:readline';
import {execFileSync, spawn} from 'node:child_process';

const APP_ID = '2485735235681152';
const CONFIG_ID = '1050553691395896'; // configuration « Facebook et Instagram » (pages_show_list, pages_read_engagement, pages_manage_posts, instagram_basic, instagram_content_publish, read_insights, instagram_manage_insights pour les stats)
const PORT = 8765;
const RETOUR = `http://localhost:${PORT}/`;
const V = 'v21.0';
const PAGES = {'Tech en 60': 'awudilaurent/actu-tech-ia', 'Verset du jour': 'awudilaurent/verset-du-jour'};

const demanderCache = (question) => new Promise((resoudre) => {
  const rl = readline.createInterface({input: process.stdin, output: process.stdout, terminal: true});
  rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); };
  rl.question(question, (r) => { rl.close(); process.stdout.write('\n'); resoudre(r.trim()); });
});
const graph = async (chemin, params) => {
  const url = new URL(`https://graph.facebook.com/${V}/${chemin}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const r = await fetch(url);
  const j = await r.json();
  if (!r.ok || j.error) throw new Error(j.error?.message ?? `Erreur ${r.status}`);
  return j;
};
const secret = (depot, nom, valeur) => execFileSync('gh', ['secret', 'set', nom, '-R', depot], {input: valeur, stdio: ['pipe', 'ignore', 'inherit']});

console.log('\n🔗 Connexion des pages Facebook à Tech en 60 et Verset du jour\n');
console.log('La clé secrète se trouve sur : https://developers.facebook.com/apps/2485735235681152/settings/basic/');
console.log('(« Clé secrète » → Afficher → copie-la)\n');
const SECRET = await demanderCache('Colle la clé secrète puis appuie sur Entrée : ');
if (!/^[0-9a-f]{32}$/i.test(SECRET)) { console.error('✖ Ce n’est pas une clé secrète Meta (32 caractères). Recommence.'); process.exit(1); }

const etat = crypto.randomBytes(16).toString('hex');
const code = await new Promise((resoudre, rejeter) => {
  const serveur = http.createServer((req, res) => {
    const u = new URL(req.url, RETOUR);
    if (u.pathname !== '/') { res.writeHead(404).end(); return; }
    res.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'});
    if (u.searchParams.get('state') !== etat || !u.searchParams.get('code')) {
      res.end('<h2>Connexion annulée ou refusée.</h2><p>Tu peux fermer cet onglet et relancer le programme.</p>');
      serveur.close(); rejeter(new Error(u.searchParams.get('error_description') ?? 'connexion refusée')); return;
    }
    res.end('<h2>✔ C’est bon !</h2><p>Tu peux fermer cet onglet et revenir au terminal.</p>');
    serveur.close(); resoudre(u.searchParams.get('code'));
  }).listen(PORT, () => {
    const url = `https://www.facebook.com/${V}/dialog/oauth?client_id=${APP_ID}&redirect_uri=${encodeURIComponent(RETOUR)}&config_id=${CONFIG_ID}&response_type=code&override_default_response_type=true&state=${etat}`;
    console.log('\n🌐 Facebook s’ouvre dans ton navigateur : choisis les pages « Tech en 60 » et « Verset du jour » (et leurs comptes Instagram), puis Autorise.');
    console.log(`   (si rien ne s’ouvre : ${url})\n`);
    spawn('cmd', ['/c', 'start', '', url.replace(/&/g, '^&')], {detached: true, stdio: 'ignore'}).unref();
  });
});

const court = await graph('oauth/access_token', {client_id: APP_ID, client_secret: SECRET, redirect_uri: RETOUR, code});
const long = await graph('oauth/access_token', {grant_type: 'fb_exchange_token', client_id: APP_ID, client_secret: SECRET, fb_exchange_token: court.access_token});
const CHAMPS = 'id,name,access_token,instagram_business_account{id,username}';
const pages = await graph('me/accounts', {access_token: long.access_token, fields: CHAMPS, limit: '100'});
const liste = [...(pages.data ?? [])];
// Pages rangées dans un portefeuille professionnel (c'est le cas dès qu'Instagram est relié) : on les cherche aussi là
if (!liste.some((p) => PAGES[p.name])) {
  const portefeuilles = await graph('me/businesses', {access_token: long.access_token, fields: `name,owned_pages{${CHAMPS}},client_pages{${CHAMPS}}`, limit: '50'}).catch((e) => {
    console.warn(`(portefeuilles illisibles : ${e.message})`); return {data: []};
  });
  for (const b of portefeuilles.data ?? []) liste.push(...(b.owned_pages?.data ?? []), ...(b.client_pages?.data ?? []));
}
const autorisations = await graph('me/permissions', {access_token: long.access_token}).catch(() => ({data: []}));
console.log(`Pages vues par Facebook : ${liste.map((p) => p.name).join(', ') || 'aucune'}`);
console.log(`Autorisations accordées : ${(autorisations.data ?? []).filter((a) => a.status === 'granted').map((a) => a.permission).join(', ') || 'aucune'}\n`);

let ok = 0;
for (const p of liste) {
  if (!p.access_token) continue;
  const depot = PAGES[p.name];
  if (!depot) continue;
  secret(depot, 'FB_PAGE_ID', p.id);
  secret(depot, 'FB_PAGE_TOKEN', p.access_token); // clé de page issue d'un jeton long : elle n'expire pas
  const ig = p.instagram_business_account;
  if (ig?.id) secret(depot, 'IG_USER_ID', ig.id);
  console.log(`✔ ${p.name} → ${depot}${ig?.username ? ` (Instagram @${ig.username} relié aussi)` : ' (pas encore d’Instagram relié)'}`);
  ok++;
}
if (!ok) { console.error('✖ Aucune des pages « Tech en 60 » ou « Verset du jour » n’a été autorisée. Relance et coche-les.'); process.exit(1); }
console.log(`\n🎉 Terminé : ${ok} page(s) reliée(s). Les prochaines vidéos partiront aussi sur Facebook.\n`);
