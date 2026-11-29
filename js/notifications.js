// Notifications sur le téléphone : l'app s'abonne auprès du navigateur, puis range l'« adresse de notification »
// (aucune donnée personnelle) dans les dépôts GitHub. GitHub Actions s'en sert pour prévenir quand une vidéo
// est prête, publiée, ou en cas de problème.
import {h, toast} from './dom.js';

export const VAPID_PUBLIC = 'BATcpLlpsATkNXnnIbnBGEfJjPMi_MbylRQSPHB447S48RLWXCojwkoYz-CP8TuUvJ7efn6Q19SHCSXNiJ92bX8';
const FICHIER = 'notifications/abonnements.json';

const versOctets = (b64) => {
  const s = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
};
const appareil = () => (/iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : /Android/.test(navigator.userAgent) ? 'Android' : 'Ordinateur');
const estIOS = () => /iPhone|iPad/.test(navigator.userAgent);
const installee = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

export const notifPossible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export const etatNotif = async () => {
  if (!notifPossible()) return estIOS() && !installee() ? 'installer' : 'impossible';
  if (Notification.permission === 'denied') return 'refusee';
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'active' : 'inactive';
};

const majDepots = async (gh, cfg, modifier, message) => {
  for (const depot of [cfg.depotTech, cfg.depotVerset]) {
    const actuel = await gh.lireJson(depot, FICHIER);
    const liste = modifier(Array.isArray(actuel?.data) ? actuel.data : []);
    await gh.ecrireJson(depot, FICHIER, liste, actuel?.sha, message);
  }
};

export const activerNotif = async (gh, cfg) => {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications refusées. Autorise-les dans les réglages du téléphone pour cette app.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: versOctets(VAPID_PUBLIC)});
  const json = sub.toJSON();
  await majDepots(gh, cfg, (liste) => [
    ...liste.filter((a) => (a.abonnement?.endpoint ?? a.endpoint) !== json.endpoint),
    {appareil: appareil(), date: new Date().toISOString(), abonnement: json},
  ], `Notifications : appareil ajouté (${appareil()})`);
};

export const desactiverNotif = async (gh, cfg) => {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  await majDepots(gh, cfg, (liste) => liste.filter((a) => (a.abonnement?.endpoint ?? a.endpoint) !== endpoint), 'Notifications : appareil retiré');
};

export const testerNotif = (gh, cfg) => gh.lancer(cfg.depotTech, 'notifier.yml', {});

// Bloc pour les réglages
export const blocNotifications = (gh, cfg) => {
  const zone = h('div');
  const dessiner = async () => {
    const etat = await etatNotif().catch(() => 'impossible');
    const action = (texte, fn, principal = false) => h('button', {class: principal ? 'principal' : '', onclick: async (e) => {
      e.currentTarget.disabled = true;
      try { await fn(); } catch (err) { toast(err.message, 'erreur'); }
      dessiner();
    }}, texte);
    const textes = {
      active: '✔ Activées sur cet appareil : tu seras prévenu quand la vidéo est prête, publiée, ou en cas de problème.',
      inactive: 'Pas encore activées sur cet appareil.',
      refusee: 'Bloquées : autorise les notifications pour cette app dans les réglages du téléphone, puis reviens ici.',
      installer: 'Sur iPhone, installe d’abord l’app (Partager → « Sur l’écran d’accueil »), puis ouvre-la depuis l’écran d’accueil.',
      impossible: 'Ce navigateur ne permet pas les notifications.',
    };
    zone.replaceChildren(
      h('p', {}, textes[etat]),
      h('div', {class: 'boutons'},
        etat === 'inactive' ? action('🔔 Activer les notifications', async () => { await activerNotif(gh, cfg); toast('Notifications activées ✔', 'ok'); }, true) : null,
        etat === 'active' ? action('📨 Envoyer une notification de test', async () => { await testerNotif(gh, cfg); toast('Test lancé : la notification arrive dans 1 minute environ.', 'ok'); }, true) : null,
        etat === 'active' ? action('Désactiver', async () => { await desactiverNotif(gh, cfg); toast('Notifications désactivées.'); }) : null));
  };
  dessiner();
  return zone;
};

// Petit bandeau d'invitation (onglet Tech en 60), seulement si on peut activer et que ce n'est pas fait
export const bandeauNotifications = (gh, cfg) => {
  const zone = h('div');
  etatNotif().then((etat) => {
    if (etat !== 'inactive' || localStorage.getItem('studio.notif.ignore')) return;
    zone.append(h('section', {class: 'bloc invitation'},
      h('p', {}, '🔔 Veux-tu être prévenu sur ce téléphone quand la vidéo du jour est prête ?'),
      h('div', {class: 'boutons'},
        h('button', {class: 'principal', onclick: async () => {
          try { await activerNotif(gh, cfg); toast('Notifications activées ✔', 'ok'); zone.replaceChildren(); } catch (e) { toast(e.message, 'erreur'); }
        }}, 'Oui, activer'),
        h('button', {class: 'discret', onclick: () => { localStorage.setItem('studio.notif.ignore', '1'); zone.replaceChildren(); }}, 'Plus tard'))));
  }).catch(() => {});
  return zone;
};
