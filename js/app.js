// Studio : l'app qui pilote « Tech en 60 » et « Verset du jour » via GitHub (Actions + fichiers du dépôt).
import {creerClient} from './github.js';
import {dateFr, depuis, h, taille, toast, vider} from './dom.js';
import {controles, dureeEstimee, editeur, modeleDepuisTitres, scriptFinal, versModele} from './editeur.js';
import {bandeauNotifications, blocNotifications} from './notifications.js';
import {vueLecture, vueVoix} from './voix.js';

// ---------- Réglages ----------
const CLE_CONFIG = 'studio.config';
const DEFAUT = {token: '', proprietaire: 'awudilaurent', depotTech: 'actu-tech-ia', depotVerset: 'verset-du-jour', workflowVerset: 'quotidien.yml', proprietaireSport: 'blkellylaurent-prog', depotSport: 'coup-denvoi', tokenSport: ''};
let cfg = {...DEFAUT, ...JSON.parse(localStorage.getItem(CLE_CONFIG) || '{}')};
let gh = creerClient(cfg);
// Compte du foot (blkellylaurent-prog) : sa propre clé ; sans elle, la clé du Studio sert à lire le dépôt public
const cfgSport = {get proprietaire() { return cfg.proprietaireSport; }, get token() { return cfg.tokenSport || cfg.token; }};
const ghSport = creerClient(cfgSport);
const ghDe = (depot) => (depot === cfg.depotSport ? ghSport : gh);
const enregistrerConfig = () => { localStorage.setItem(CLE_CONFIG, JSON.stringify(cfg)); gh = creerClient(cfg); };

const main = document.getElementById('contenu');
const aujourdhui = () => new Date().toISOString().slice(0, 10); // Lomé = UTC
let onglet = location.hash.slice(1) || 'tech';
let dateTech = aujourdhui();
let editionTech = null; // édition affichée (choisie par l'onglet), sinon automatique
let minuteries = [];
const arreterSuivis = () => { minuteries.forEach(clearInterval); minuteries = []; };

const local = {
  lire: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  ecrire: (k, v) => localStorage.setItem(k, JSON.stringify(v)),
  effacer: (k) => localStorage.removeItem(k),
};

// ---------- Navigation ----------
const ONGLETS = [['tech', 'Tech en 60'], ['verset', 'Verset du jour'], ['sport', 'Coup d’Envoi'], ['stats', '📊 Stats'], ['voix', '🎙 Voix'], ['reglages', '⚙']];
const nav = () => vider(document.getElementById('onglets'), ONGLETS.map(([id, nom]) =>
  h('a', {href: `#${id}`, class: id === onglet ? 'actif' : ''}, nom)));

window.addEventListener('hashchange', () => { onglet = location.hash.slice(1) || 'tech'; afficher(); });

const afficher = async () => {
  arreterSuivis();
  if (!cfg.token && onglet !== 'reglages') { onglet = 'reglages'; }
  nav();
  try {
    if (onglet === 'tech') await vueTech();
    else if (onglet === 'verset') await vueVerset();
    else if (onglet === 'sport') await vueSport();
    else if (onglet === 'stats') await vueStats();
    else if (onglet === 'voix') await vueVoix({gh, cfg, main, afficher, suivre});
    else if (onglet.startsWith('lire-')) await vueLecture({gh, cfg, main, afficher, suivre, cle: onglet.slice(5)});
    else vueReglages();
  } catch (e) {
    console.error(e);
    vider(main, h('section', {class: 'bloc erreur'}, h('h3', {}, 'Oups'), h('p', {}, e.message),
      e.statut === 401 || e.statut === 403 ? h('a', {href: '#reglages', class: 'bouton'}, 'Vérifier ma clé GitHub') : h('button', {onclick: afficher}, 'Réessayer')));
  }
};

// ---------- Suivi d'une exécution GitHub Actions ----------
const ICONES = {queued: '⏳', in_progress: '⚙️', completed: '✔', waiting: '⏳', pending: '⏳'};
const carteExecution = (run, taches) => {
  const etapes = (taches?.[0]?.steps ?? []).filter((s) => !/^(Set up job|Post |Complete job)/.test(s.name));
  return h('div', {class: 'execution'},
    h('div', {class: 'etat'}, run.status === 'completed' ? (run.conclusion === 'success' ? '✔ Terminé' : `✖ ${run.conclusion === 'cancelled' ? 'Annulé' : 'Échec'}`) : `${ICONES[run.status] ?? '⏳'} En cours… (${depuis(run.run_started_at ?? run.created_at).replace('il y a ', '')})`),
    etapes.length ? h('ol', {class: 'etapes'}, etapes.map((s) => h('li', {class: s.status === 'completed' ? (s.conclusion === 'success' || s.conclusion === 'skipped' ? 'fait' : 'rate') : s.status === 'in_progress' ? 'encours' : ''}, s.name))) : null,
    h('a', {href: run.html_url, target: '_blank', rel: 'noopener', class: 'petit'}, 'Voir le détail sur GitHub ↗'));
};

// Attend qu'une exécution démarre (après un clic) puis suit ses étapes jusqu'à la fin
const suivre = ({depot, workflow, filtre, depuisT, zone, titre, auFini, client = gh, proprio = cfg.proprietaire}) => {
  let idRun = null;
  const tour = async () => {
    try {
      let run;
      if (!idRun) {
        const runs = await client.executions(depot, workflow, 10);
        run = runs.find((r) => filtre(r) && new Date(r.created_at).getTime() >= depuisT - 90_000);
        if (!run) { vider(zone, h('section', {class: 'bloc attente'}, h('h3', {}, titre), h('p', {}, '⏳ Démarrage sur GitHub… (jusqu\'à 1 minute)'))); return; }
        idRun = run.id;
      } else {
        run = await client.api(`/repos/${proprio}/${depot}/actions/runs/${idRun}`);
      }
      const taches = await client.taches(depot, idRun).catch(() => []);
      vider(zone, h('section', {class: 'bloc attente'}, h('h3', {}, titre), carteExecution(run, taches)));
      if (run.status === 'completed') {
        arreterSuivis();
        if (run.conclusion === 'success') toast('C\'est prêt ✔', 'ok'); else toast('La fabrication a échoué : ouvre le détail sur GitHub.', 'erreur');
        setTimeout(() => auFini(run), 1500);
      }
    } catch (e) { console.warn(e); }
  };
  tour();
  minuteries.push(setInterval(tour, 8000));
};

// Vidéos et images du jour (une image .jpg sans vidéo du même nom est une publication « image » ; sinon c'est la miniature)
const medias = (fichiers) => {
  const noms = new Set((fichiers ?? []).map((f) => f.name));
  return (fichiers ?? []).filter((f) => f.name.endsWith('.mp4') || (f.name.endsWith('.jpg') && !noms.has(f.name.replace(/\.jpg$/, '.mp4'))));
};
const sansExt = (nom) => nom.replace(/\.(mp4|jpg)$/, '');
// Éditions mises en pause dans config.json du dépôt (« pause »), par ex. pour économiser les minutes GitHub
const pauseDe = async (depot) => (await gh.lireJson(depot, 'config.json').catch(() => null))?.data?.pause ?? [];
const MOT_PAUSE = 'En pause : elle ne se fait plus toute seule (ni par GitHub, ni par le réveil). Appuie sur « Reprendre » pour la relancer chaque jour.';
// Bouton « ⏸ Mettre en pause » / « ▶ Reprendre » : modifie la liste « pause » de config.json dans le dépôt
const boutonPause = (depot, id, nom, enPause) => h('button', {class: 'mini bouton-pause', onclick: async (e) => {
  const b = e.currentTarget;
  if (!enPause && !confirm(`Mettre « ${nom} » en pause ?

Elle ne se fera plus toute seule. Tu pourras la reprendre ici quand tu veux.`)) return;
  b.disabled = true;
  try {
    const c = await gh.lireJson(depot, 'config.json');
    const liste = c.data.pause ?? [];
    const pause = enPause ? liste.filter((x) => x !== id) : [...new Set([...liste, id])];
    await gh.ecrireJson(depot, 'config.json', {...c.data, pause}, c.sha, `${enPause ? 'Reprise' : 'Pause'} : ${nom} (depuis le Studio)`);
    toast(enPause ? `« ${nom} » reprend : elle se fera de nouveau toute seule.` : `« ${nom} » est en pause.`, 'ok');
    afficher();
  } catch (err) { toast(err.message, 'erreur'); b.disabled = false; }
}}, enPause ? '▶ Reprendre' : '⏸ Mettre en pause');

// ====================================================================================
// TECH EN 60
// ====================================================================================
const cleAttente = (date) => `studio.attente.${date}`;
const cleBrouillonLocal = (date) => `studio.edition.${date}`;
const cleChoix = (date) => `studio.choix.${date}`;
// 3 éditions par jour : matin (3 infos), midi (« Le Zoom »), soir (« Le Flash »)
// Heure de sortie (GMT, comme à Lomé) : valider = programmer pour cette heure, ou publier tout de suite si elle est passée
// (mêmes heures que scripts/heures.mjs dans actu-tech-ia et coup-denvoi)
const heureAVenir = (jour, heure, margeMin = 20) => heure != null && Date.parse(`${jour}T00:00:00Z`) + heure * 3600_000 - Date.now() > margeMin * 60_000;
// 22.5 → « 22 h 30 »
const enHeure = (x) => `${Math.floor(x)} h${x % 1 ? ` ${String(Math.round((x % 1) * 60)).padStart(2, '0')}` : ''}`;
const heureDe = (iso) => { const d = new Date(iso); return enHeure(d.getUTCHours() + d.getUTCMinutes() / 60); };
const EDITIONS = [
  {id: 'matin', onglet: '📰 3 infos', nom: 'Tes 3 infos tech du jour', heure: 5, sortie: 8, prepa: 'vers 5 h', format: '3 infos, dont 1 Afrique'},
  {id: 'choc', onglet: '💥 Choc', nom: 'L’info choc', heure: 10, sortie: 10, prepa: 'vers 9 h 30', format: '1 image forte en musique, 8 s'},
  {id: 'midi', onglet: '🔍 Zoom', nom: 'Le Zoom', heure: 12, sortie: 12, prepa: 'vers 11 h 30', format: '1 info expliquée en profondeur'},
  // samedi et dimanche seulement
  {id: 'vrai', onglet: '😄 En vrai', nom: 'La tech en vrai', heure: 5, sortie: 15, prepa: 'le samedi et le dimanche, vers 5 h', format: '1 petite scène drôle et 1 vraie astuce', jours: [6, 0]},
  {id: 'soir', onglet: '⚡ Flash', nom: 'Le Flash', heure: 17, sortie: 17, prepa: 'vers 16 h 30', format: '4 infos express'},
];
const cleDe = (date, ed) => (ed === 'matin' ? date : `${date}-${ed}`);
const editionsDu = (date) => EDITIONS.filter((e) => !e.jours || e.jours.includes(new Date(`${date}T12:00:00Z`).getUTCDay()));
const editionDeCle = (cle) => EDITIONS.find((e) => cle.endsWith(`-${e.id}`)) ?? EDITIONS[0];
const libelleCle = (cle) => { const e = editionDeCle(cle); return `${dateFr(cle.slice(0, 10))}${e.id === 'matin' ? '' : ` · ${e.nom}`}`; };

const vueTech = async () => {
  vider(main, h('p', {class: 'chargement'}, 'Chargement…'));
  const D = cfg.depotTech;
  const date = dateTech;
  const editions = editionsDu(date);
  const scripts = await Promise.all(editions.map((e) => gh.lireJson(D, `data/${cleDe(date, e.id)}.json`).catch(() => null)));
  const pause = await pauseDe(D);
  // Édition affichée : celle que tu as choisie, sinon la première qui attend ta validation, sinon celle de l'heure
  const h0 = new Date().getUTCHours();
  const parHeure = date !== aujourdhui() ? 'matin' : h0 < 9 ? 'matin' : h0 < 11 ? 'choc' : h0 < 16 ? 'midi' : 'soir';
  const edId = editionTech ?? editions[scripts.findIndex((x) => x?.data?.statut === 'a_valider')]?.id ?? parHeure;
  const ed = editions.find((e) => e.id === edId) ?? editions[0];
  const cle = cleDe(date, ed.id);
  const script = scripts[editions.indexOf(ed)];
  const [titres, videos, runsRendu, runsMatin, runsPub] = await Promise.all([
    gh.lireJson(D, `brouillons/${cle}.json`),
    gh.liste(D, '', 'videos').catch(() => null),
    gh.executions(D, 'rendu.yml', 20).catch(() => []),
    gh.executions(D, 'brouillon.yml', 5).catch(() => []),
    gh.executions(D, 'publier.yml', 10).catch(() => []),
  ]);
  const video = medias(videos).find((f) => sansExt(f.name) === cle);
  const meta = video ? (await gh.lireJson(D, `${cle}.json`, 'videos').catch(() => null))?.data ?? {} : {};
  const carte = video ? await carteVideo(D, video) : null;
  const pastille = (sc, id) => (!sc ? (pause.includes(id) ? ' ⏸' : '') : sc.data.statut === 'valide' ? ' ✅' : sc.data.statut === 'sans_edition' ? ' ⏸' : sc.data.statut === 'a_valider' ? ' 🟠' : '');
  const ongletsEditions = h('div', {class: 'onglets-editions'}, editions.map((e, i) =>
    h('button', {class: e.id === ed.id ? 'actif' : '', onclick: () => { editionTech = e.id; afficher(); }}, `${e.onglet}${pastille(scripts[i], e.id)}`)));

  const zoneEtat = h('div');
  const zoneJour = h('div');
  const zoneAvance = h('div');
  vider(main,
    h('div', {class: 'barre-date'},
      h('label', {}, '📅 ', h('input', {type: 'date', value: date, max: aujourdhui(), onchange: (e) => { dateTech = e.target.value || aujourdhui(); editionTech = null; afficher(); }})),
      h('span', {class: 'jour'}, dateFr(date)),
      h('button', {class: 'mini', title: 'Actualiser', onclick: afficher}, '↻')),
    ongletsEditions,
    h('p', {class: 'petit centre format-edition'}, `${pause.includes(ed.id) ? '⏸ En pause · ' : ''}${ed.nom} · ${ed.format} `, boutonPause(D, ed.id, ed.nom, pause.includes(ed.id))),
    bandeauNotifications(gh, cfg),
    zoneEtat, zoneJour, zoneAvance,
    h('section', {class: 'bloc'}, h('h3', {}, '🗂 Vidéos des 7 derniers jours'), listeVideos(videos)));

  // Ce qui tourne en ce moment sur GitHub (préparation du matin, fabrication, publication)
  const enCours = (r) => !!r && r.status !== 'completed';
  const duJour = (r) => r.created_at.slice(0, 10) === date;
  // « Vidéo du 2026-12-01 » ne doit pas correspondre à « Vidéo du 2026-12-01-midi »
  const avecDate = (r) => new RegExp(`${cle}(?![-\\w])`).test(r.display_title ?? '');
  const matin = runsMatin.find(duJour);
  const rendu = runsRendu.find(avecDate);
  const pub = runsPub.find(avecDate);
  const TITRES = {'brouillon.yml': '☀️ Préparation de la vidéo du jour (sujets, texte, vidéo)', 'rendu.yml': '🎬 Fabrication de la vidéo', 'publier.yml': '📤 Publication'};
  let attente = local.lire(cleAttente(cle)); // {wf, t} après un clic
  if (typeof attente === 'number') attente = {wf: 'rendu.yml', t: attente};
  const fini = () => { local.effacer(cleAttente(cle)); afficher(); };
  const suivi = (wf, depuisT) => suivre({depot: D, workflow: wf, filtre: wf === 'brouillon.yml' ? () => true : avecDate, depuisT, zone: zoneEtat, titre: TITRES[wf], auFini: fini});
  let occupe = false;
  if (attente?.wf) {
    const dernier = {'brouillon.yml': matin, 'rendu.yml': rendu, 'publier.yml': pub}[attente.wf];
    if (!dernier || enCours(dernier) || new Date(dernier.created_at).getTime() < attente.t - 90_000) { suivi(attente.wf, attente.t); occupe = true; }
    else { local.effacer(cleAttente(cle)); attente = null; }
  }
  if (!occupe) {
    const actif = [[matin, 'brouillon.yml'], [rendu, 'rendu.yml'], [pub, 'publier.yml']].find(([r]) => enCours(r));
    if (actif) { suivi(actif[1], new Date(actif[0].created_at).getTime()); occupe = true; }
  }
  if (!occupe) {
    const recents = [matin, rendu, pub].filter(Boolean).sort((x, y) => y.created_at.localeCompare(x.created_at));
    const dernier = recents[0];
    if (dernier && dernier.conclusion && !['success', 'cancelled', 'skipped'].includes(dernier.conclusion)) {
      zoneEtat.append(h('section', {class: 'bloc erreur'}, h('h3', {}, '✖ Un problème est survenu sur GitHub'),
        h('p', {}, 'Réessaie avec le bouton ci-dessous. Si ça recommence, préviens Claude.'),
        h('a', {href: dernier.html_url, target: '_blank', rel: 'noopener', class: 'petit'}, 'Détail technique ↗')));
    }
  }

  const lancer = async (bouton, wf, inputs) => {
    bouton.disabled = true;
    try {
      await gh.lancer(D, wf, inputs);
      local.ecrire(cleAttente(cle), {wf, t: Date.now()});
      afficher();
    } catch (e) { toast(e.message, 'erreur'); bouton.disabled = false; }
  };

  if (script?.data?.statut === 'sans_edition') {
    vider(zoneJour, h('section', {class: 'bloc'},
      h('h3', {}, `⏸ Pas de vidéo « ${ed.nom} » aujourd’hui`),
      h('p', {}, ed.id === 'vrai' ? script.data.raison : `Pas assez d’infos nouvelles (${script.data.raison}). Rien à valider.`),
      date === aujourdhui() && !occupe ? h('button', {onclick: (e) => lancer(e.currentTarget, 'brouillon.yml', {edition: ed.id, refaire: 'true'})}, '↻ Réessayer quand même') : null));
  } else if (!script && pause.includes(ed.id)) {
    vider(zoneJour, h('section', {class: 'bloc'},
      h('h3', {}, `⏸ ${ed.onglet} · ${ed.nom}`),
      h('p', {}, MOT_PAUSE),
      date === aujourdhui() && !occupe ? h('button', {onclick: (e) => lancer(e.currentTarget, 'brouillon.yml', {edition: ed.id, malgre_pause: 'true'})}, '▶ La faire quand même (une fois)') : null));
  } else if (!script) {
    // Pas encore de script : il se prépare tout seul
    const bouton = h('button', {class: 'principal large', onclick: (e) => lancer(e.currentTarget, 'brouillon.yml', {edition: ed.id})}, '▶ Préparer la vidéo maintenant');
    vider(zoneJour, h('section', {class: 'bloc'},
      h('h3', {}, `${ed.onglet} · ${ed.nom}`),
      h('p', {}, `Elle se prépare toute seule ${ed.prepa} (${ed.format}${ed.id === 'vrai' ? '' : ' : sujets, texte, voix et vidéo'}). GitHub est parfois en retard : si elle n’est pas là, lance-la maintenant.`),
      date === aujourdhui() && !occupe ? bouton : null));
    // Secours : l'heure est passée et GitHub n'a rien lancé → l'app le fait toute seule (une fois toutes les 30 min au plus)
    const cleAuto = `studio.auto.tech.${cle}`;
    const enRetard = date === aujourdhui() && h0 >= ed.heure && h0 < ed.heure + 4 && ed.id === parHeure;
    if (enRetard && !occupe && !runsMatin.some(enCours) && Date.now() - (local.lire(cleAuto) ?? 0) > 30 * 60 * 1000) {
      local.ecrire(cleAuto, Date.now());
      toast('GitHub était en retard : je lance la vidéo maintenant.', 'ok');
      lancer(bouton, 'brouillon.yml', {edition: ed.id});
    }
  } else {
    const s = script.data;
    const infos = [];
    for (const sc of s.scenes) {
      if (!sc.info) continue;
      infos[sc.info - 1] ??= {source: sc.source, afrique: sc.afrique, titre: null, textes: []};
      if (sc.titre && !infos[sc.info - 1].titre) infos[sc.info - 1].titre = sc.titre;
      if (sc.voix) infos[sc.info - 1].textes.push(sc.voix);
    }
    const valide = s.statut === 'valide';
    const pret = !!video && !occupe;
    const valider = async (bouton) => {
      const programme = heureAVenir(date, ed.sortie);
      if (!confirm(`Valider « ${ed.nom} » ?\n\n${programme ? `Elle sortira toute seule à ${ed.sortie} h (heure de Lomé).` : `L’heure prévue (${ed.sortie} h) est passée : elle sera publiée tout de suite.`}`)) return;
      bouton.disabled = true;
      try {
        const frais = await gh.lireJson(D, `data/${cle}.json`);
        await gh.ecrireJson(D, `data/${cle}.json`, {...frais.data, statut: 'valide'}, frais.sha, `Validation : ${cle}`);
        await gh.lancer(D, 'publier.yml', {date: cle});
        local.ecrire(cleAttente(cle), {wf: 'publier.yml', t: Date.now()});
        toast(programme ? `Validé ✔ Elle sortira à ${ed.sortie} h.` : 'Validé ✔ Publication en cours…', 'ok');
        afficher();
      } catch (e) { toast(e.message, 'erreur'); bouton.disabled = false; }
    };
    const liste = infos.filter(Boolean);
    vider(zoneJour,
      scriptModifiable(s, script.sha, {date: cle, valide, publie: !!meta.youtube, occupe, nb: liste.length}),
      carte ?? (occupe ? null : h('section', {class: 'bloc'}, h('p', {}, '🎬 La vidéo n’est pas encore prête.'),
        h('button', {onclick: (e) => lancer(e.currentTarget, 'rendu.yml', {date: cle, publier: 'false'})}, '🎬 Fabriquer la vidéo'))),
      valide
        ? h('section', {class: 'bloc ok-bloc'},
          h('h3', {}, '✔ Validé'),
          meta.youtube ? h('p', {}, '▶ ', h('a', {href: meta.youtube, target: '_blank', rel: 'noopener'}, 'Voir sur YouTube ↗'),
            meta.publication === 'programme' && meta.enLigneA ? h('span', {class: 'petit'}, ` · programmée pour ${heureDe(meta.enLigneA)}`) : null)
            : meta.publication === 'youtube-non-connecte' ? h('p', {}, 'La chaîne YouTube n’est pas encore connectée : télécharge la vidéo ci-dessus pour la publier.')
              : occupe ? h('p', {class: 'petit'}, 'Publication en cours…')
                // validée mais jamais publiée (case « Publier » non cochée) : on propose de publier
                : h('div', {},
                  h('p', {}, 'La vidéo est validée, mais pas encore publiée sur YouTube.'),
                  h('button', {class: 'principal large', onclick: (e) => lancer(e.currentTarget, 'publier.yml', {date: cle})}, '📤 Publier sur YouTube maintenant')))
        : pret ? h('section', {class: 'bloc valider'},
          h('button', {class: 'principal large', onclick: (e) => valider(e.currentTarget)}, heureAVenir(date, ed.sortie) ? `✅ Valider (sortie à ${ed.sortie} h)` : '✅ Valider et publier maintenant'),
          h('p', {class: 'petit centre'}, 'Rien n’est publié tant que tu ne valides pas.')) : null);
  }

  // Modifier à la main : caché, facultatif
  const details = h('details', {class: 'bloc avance'}, h('summary', {}, '✏️ Modifier le texte ou changer un sujet (facultatif)'));
  details.addEventListener('toggle', () => {
    if (!details.open || details.dataset.charge) return;
    details.dataset.charge = '1';
    const zone = h('div');
    details.append(zone);
    const edition = local.lire(cleBrouillonLocal(date));
    if (edition && (!script || edition.sha === script.sha)) rendreEditeur(zone, date, edition.modele, script?.sha ?? null, titres?.data, true);
    else if (script) rendreEditeur(zone, date, versModele(script.data), script.sha, titres?.data, false);
    else if (titres) rendreChoix(zone, date, titres.data);
    else zone.append(h('p', {class: 'petit'}, 'Rien à modifier pour l’instant.'));
  });
  if (ed.id === 'matin') zoneAvance.append(details);
};

// ---------- Le script du jour, lisible ET modifiable directement ----------
// Chaque texte (intro, titres, ce que dit la voix, fin) est un champ : on corrige, puis « Enregistrer et refaire la vidéo ».
// Résultat de la relecture par la 2e IA (vérificatrice)
const verifie = (v) => {
  if (!v) return null;
  const details = v.problemes?.length ? ` : ${v.problemes.join(' ; ')}` : '';
  const [classe, texte] = {
    ok: ['ok', '✅ Vérifié par une 2e IA'],
    corrige: ['corrige', `✎ Corrigé par la 2e IA${details}`],
    signale: ['alerte', `⚠️ La 2e IA signale${details}`],
  }[v.statut] ?? ['neutre', '… 2e IA indisponible, à relire toi-même'];
  return h('p', {class: `verification ${classe}`, title: v.par ? `Modèle vérificateur : ${v.par}` : null}, texte);
};

const scriptModifiable = (s, sha, {date, valide, publie, occupe, nb}) => {
  const copie = structuredClone(s);
  let modifie = false;
  const marquer = () => { modifie = true; bouton.disabled = false; etat.textContent = '● modifications non enregistrées'; };
  const zoneTexte = (valeur, surChangement, lignes = 2, classe = '') => {
    const el = h('textarea', {rows: lignes, value: valeur ?? '', class: classe, disabled: publie});
    el.addEventListener('input', () => { surChangement(el.value); marquer(); });
    return el;
  };
  const accroche = copie.scenes.find((x) => x.gabarit === 'titreChoc');
  const fin = copie.scenes.find((x) => x.gabarit === 'fin');
  const parInfo = [];
  for (const sc of copie.scenes) if (sc.info) (parInfo[sc.info - 1] ??= []).push(sc);
  const vrai = copie.edition === 'vrai';
  const NOMS_ECRANS = {astuce: '💡 L’astuce', question: '🏁 La question de fin'};
  // « La tech en vrai » : prendre une autre scène (celle-ci ne reviendra plus)
  const autreScene = async (b) => {
    if (!confirm('Prendre une autre scène ?\n\nCelle-ci ne reviendra plus, et la vidéo est refaite.')) return;
    b.disabled = true;
    try {
      await gh.lancer(cfg.depotTech, 'brouillon.yml', {edition: 'vrai', refaire: 'true', date: date.slice(0, 10)});
      local.ecrire(cleAttente(date), {wf: 'brouillon.yml', t: Date.now()});
      toast('C’est parti : une autre scène se prépare.', 'ok');
      afficher();
    } catch (e) { toast(e.message, 'erreur'); b.disabled = false; }
  };
  const etat = h('span', {class: 'petit'}, publie ? 'Déjà publiée : le texte n’est plus modifiable.' : '');
  const bouton = h('button', {class: 'principal large', disabled: true, onclick: async () => {
    bouton.disabled = true;
    try {
      const frais = await gh.lireJson(cfg.depotTech, `data/${date}.json`);
      if (frais.sha !== sha) { toast('Le script a changé entre-temps : actualise la page.', 'erreur'); return; }
      await gh.ecrireJson(cfg.depotTech, `data/${date}.json`, copie, sha, `Script du ${date} corrigé dans l’app`);
      await gh.lancer(cfg.depotTech, 'rendu.yml', {date, publier: 'false'});
      local.ecrire(cleAttente(date), {wf: 'rendu.yml', t: Date.now()});
      toast('Enregistré ✔ La vidéo se refait (4 à 5 min).', 'ok');
      afficher();
    } catch (e) { toast(e.message, 'erreur'); bouton.disabled = false; }
  }}, '💾 Enregistrer et refaire la vidéo');
  // Retouche par l'IA d'une seule info : réexpliquer plus clairement (avec ta remarque) ou la remplacer par une autre.
  // GitHub réécrit l'info, la 2e IA la relit, puis la vidéo se refait toute seule (environ 10 à 15 min).
  const retoucher = async (b, numero, mode) => {
    let note = '';
    if (mode === 'clarifier') {
      const r = prompt(`Info ${numero} : qu’est-ce qui n’allait pas ? (facultatif)\nEx. « pas clair, on ne comprend pas ce qui change pour les gens »`, '');
      if (r === null) return;
      note = r.trim();
    } else if (!confirm(`Retirer l’info ${numero} et en mettre une autre à sa place ?\n\nLes autres infos ne bougent pas, puis la vidéo est refaite.`)) return;
    b.disabled = true;
    try {
      await gh.lancer(cfg.depotTech, 'brouillon.yml', {edition: editionDeCle(date).id, retouche: String(numero), mode, note, date: date.slice(0, 10)});
      local.ecrire(cleAttente(date), {wf: 'brouillon.yml', t: Date.now()});
      toast(mode === 'remplacer' ? 'C’est parti : une autre info va prendre sa place.' : 'C’est parti : l’info va être réexpliquée.', 'ok');
      afficher();
    } catch (e) { toast(e.message, 'erreur'); b.disabled = false; }
  };
  return h('section', {class: 'bloc jour script-modifiable'},
    h('h3', {}, vrai ? '📝 La petite scène' : `📝 Le script du jour (${nb} infos)`, valide ? h('span', {class: 'badge statut valide'}, 'VALIDÉ') : null),
    h('p', {class: 'petit'}, vrai ? 'Ce que dit la voix, scène par scène. Tu peux corriger un mot, puis enregistrer : garde le même nombre de phrases, car les images les suivent.' : 'Tout ce qui est écrit et dit dans la vidéo. Corrige directement ici, puis enregistre : la vidéo est refaite avec ton texte.'),
    accroche ? h('div', {class: 'partie'},
      h('div', {class: 'etiquette'}, '⚡ Intro'),
      h('label', {class: 'champ'}, h('span', {}, 'Texte écrit en grand (une ligne par rangée)'),
        zoneTexte((accroche.lignes ?? []).join('\n'), (v) => { accroche.lignes = v.split('\n').map((x) => x.trim()).filter(Boolean); }, 4)),
      h('label', {class: 'champ'}, h('span', {}, '🎙 Ce que dit la voix'), zoneTexte(accroche.voix, (v) => { accroche.voix = v; }, 2, 'voix'))) : null,
    parInfo.filter(Boolean).map((scenes, k) => {
      const t = scenes.find((x) => x.titre) ?? scenes[0];
      return h('div', {class: `partie info-${k + 1}`},
        h('div', {class: 'etiquette'}, `Info ${k + 1}`, t.afrique ? h('span', {class: 'badge afrique'}, 'AFRIQUE') : null,
          t.source?.nom ? h('span', {class: 'petit'}, ` · ${t.source.nom}`) : null,
          t.source?.url ? h('a', {href: t.source.url, target: '_blank', rel: 'noopener', class: 'petit'}, ' · article ↗') : null),
        verifie(scenes.find((x) => x.verification)?.verification),
        publie || occupe ? null : h('div', {class: 'boutons retouche'},
          h('button', {class: 'mini', onclick: (e) => retoucher(e.currentTarget, k + 1, 'clarifier')}, '💡 Réexpliquer plus clairement'),
          h('button', {class: 'mini', onclick: (e) => retoucher(e.currentTarget, k + 1, 'remplacer')}, '🔁 Remplacer cette info')),
        t.titre != null ? h('label', {class: 'champ'}, h('span', {}, t.gabarit === 'choc' ? 'Phrase choc' : 'Titre affiché'), zoneTexte(t.titre, (v) => { t.titre = v; }, 2)) : null,
        t.contexte != null ? h('label', {class: 'champ'}, h('span', {}, 'En clair (l’explication sous la phrase)'), zoneTexte(t.contexte, (v) => { t.contexte = v; }, 3)) : null,
        scenes.map((sc, j) => sc.voix != null ? h('label', {class: 'champ'}, h('span', {}, scenes.length > 1 ? `🎙 Voix (partie ${j + 1})` : '🎙 Ce que dit la voix'),
          zoneTexte(sc.voix, (v) => { sc.voix = v; }, 3, 'voix')) : null));
    }),
    vrai ? copie.scenes.map((sc, k) => h('div', {class: 'partie'},
      h('div', {class: 'etiquette'}, NOMS_ECRANS[sc.ecran] ?? `🎬 Scène ${k + 1}`),
      h('label', {class: 'champ'}, h('span', {}, '🎙 Ce que dit la voix'), zoneTexte(sc.voix, (v) => { sc.voix = v; }, 3, 'voix')))) : null,
    vrai && !publie && !valide && !occupe ? h('div', {class: 'boutons retouche'}, h('button', {class: 'mini', onclick: (e) => autreScene(e.currentTarget)}, '🔁 Une autre scène')) : null,
    fin ? h('div', {class: 'partie'},
      h('div', {class: 'etiquette'}, '🏁 Fin'),
      h('label', {class: 'champ'}, h('span', {}, '🎙 Ce que dit la voix'), zoneTexte(fin.voix, (v) => { fin.voix = v; }, 2, 'voix'))) : null,
    h('div', {class: 'partie'},
      h('div', {class: 'etiquette'}, '📺 Titre sur YouTube (n’apparaît pas dans la vidéo)'),
      zoneTexte(copie.titreYoutube, (v) => { copie.titreYoutube = v; }, 2)),
    publie || occupe ? h('p', {class: 'petit'}, etat) : h('div', {class: 'actions-script'}, etat, bouton));
};

const rendreSansTitres = (zone, date) => {
  const lancer = async (bouton) => {
    bouton.disabled = true;
    try {
      await gh.lancer(cfg.depotTech, 'brouillon.yml');
      suivre({depot: cfg.depotTech, workflow: 'brouillon.yml', filtre: () => true, depuisT: Date.now(), zone, titre: '📰 Récupération des titres',
        auFini: afficher});
    } catch (e) { toast(e.message, 'erreur'); bouton.disabled = false; }
  };
  const b = h('button', {class: 'principal', onclick: (e) => lancer(e.currentTarget)}, '📰 Récupérer les titres maintenant');
  vider(zone, h('section', {class: 'bloc'}, h('h3', {}, 'Pas encore de titres pour ce jour'),
    h('p', {}, 'Chaque matin à 5 h 30, GitHub récupère automatiquement les titres tech et IA des flux RSS. Tu peux aussi le faire maintenant.'),
    date === aujourdhui() ? b : h('p', {class: 'petit'}, 'La récupération ne fonctionne que pour aujourd\'hui.')));
  // Secours : GitHub n'a rien lancé ce matin → l'app le fait toute seule à l'ouverture (une fois toutes les 30 min au plus)
  if (date === aujourdhui() && new Date().getUTCHours() >= 5) {
    const cle = `studio.auto.tech.${date}`;
    if (Date.now() - (local.lire(cle) ?? 0) > 30 * 60 * 1000) {
      gh.executions(cfg.depotTech, 'brouillon.yml', 5).then((runs) => {
        if (runs.some((r) => r.status !== 'completed')) return; // déjà en cours
        local.ecrire(cle, Date.now());
        toast('GitHub était en retard : je lance la vidéo du jour.', 'ok');
        lancer(b);
      }).catch(() => {});
    }
  }
};

// ---------- Choix des infos ----------
const rendreChoix = (zone, date, titres) => {
  const items = (titres.items ?? []).filter((i) => i.note !== -99) // bons plans / promos écartés
    .sort((a, b) => (b.note ?? 0) - (a.note ?? 0) || (b.date ?? '').localeCompare(a.date ?? ''));
  const proposes = (titres.selection ?? []).filter((id) => items.some((i) => i.id === id));
  const choisis = new Set(local.lire(cleChoix(date)) ?? proposes);
  let filtre = 'tout';
  const liste = h('div', {class: 'titres'});
  const compteur = h('div', {class: 'compteur-choix'});
  const preparer = (ids) => {
    const sel = ids.map((id) => items.find((i) => i.id === id)).filter(Boolean);
    if (!sel.length) return toast('Choisis au moins une info.');
    const modele = modeleDepuisTitres(date, sel);
    local.ecrire(cleBrouillonLocal(date), {modele, sha: null});
    rendreEditeur(zone, date, modele, null, titres, true);
    window.scrollTo({top: zone.offsetTop - 10, behavior: 'smooth'});
  };
  const bouton = h('button', {class: 'principal', onclick: () => preparer([...choisis])});

  const maj = () => {
    local.ecrire(cleChoix(date), [...choisis]);
    const sel = items.filter((i) => choisis.has(i.id));
    const afrique = sel.some((i) => i.afrique);
    compteur.textContent = `${sel.length}/3 choisie(s) ${sel.length ? (afrique ? '· dont une info Afrique ✔' : '· pense à une info Afrique') : ''}`;
    bouton.textContent = `✍️ Préparer le script (${sel.length})`;
    bouton.disabled = !sel.length;
  };
  const dessiner = () => vider(liste, items
    .filter((i) => filtre === 'tout' || (filtre === 'afrique' && i.afrique) || (filtre === 'ia' && i.ia) || (filtre === 'fr' && i.langue === 'fr') || (filtre === 'choisis' && choisis.has(i.id)))
    .map((i) => {
      const caseC = h('input', {type: 'checkbox', checked: choisis.has(i.id)});
      caseC.addEventListener('change', () => {
        if (caseC.checked) { if (choisis.size >= 4) { caseC.checked = false; return toast('4 infos maximum.'); } choisis.add(i.id); } else choisis.delete(i.id);
        carte.classList.toggle('choisi', caseC.checked);
        maj();
      });
      const carte = h('label', {class: `titre-rss${choisis.has(i.id) ? ' choisi' : ''}`},
        caseC,
        h('div', {},
          h('div', {class: 'meta'}, h('b', {}, i.source), i.langue === 'en' ? h('span', {class: 'badge'}, 'EN') : null,
            i.afrique ? h('span', {class: 'badge afrique'}, 'AFRIQUE') : null, i.ia ? h('span', {class: 'badge ia'}, 'IA') : null,
            i.date ? h('span', {class: 'petit'}, depuis(i.date)) : null),
          h('div', {class: 'titre'}, i.titre),
          i.resume ? h('div', {class: 'resume'}, i.resume) : null,
          i.raisons?.length ? h('div', {class: 'raisons'}, `★ ${i.note} · ${i.raisons.join(' · ')}`) : null,
          i.lien ? h('a', {href: i.lien, target: '_blank', rel: 'noopener', class: 'petit', onclick: (e) => e.stopPropagation()}, 'Lire l\'article ↗') : null));
      return carte;
    }));

  const filtres = h('div', {class: 'filtres'}, [['tout', 'Tout'], ['afrique', 'Afrique'], ['ia', 'IA'], ['fr', 'En français'], ['choisis', 'Choisis']].map(([k, nom]) => {
    const b = h('button', {class: `puce${k === filtre ? ' actif' : ''}`, onclick: () => { filtre = k; [...filtres.children].forEach((x) => x.classList.toggle('actif', x === b)); dessiner(); }}, nom);
    return b;
  }));
  const ko = (titres.flux ?? []).filter((f) => !f.ok);
  const carteSelection = proposes.length ? h('section', {class: 'bloc selection'},
    h('h3', {}, '✨ Sélection du jour'),
    h('p', {class: 'petit'}, 'Choisie automatiquement : sujets repris par plusieurs médias, IA, Afrique, en français, récents. Les bons plans et promos sont écartés.'),
    h('ol', {class: 'proposes'}, proposes.map((id) => {
      const i = items.find((x) => x.id === id);
      return h('li', {},
        h('div', {class: 'meta'}, h('b', {}, i.source), i.langue === 'en' ? h('span', {class: 'badge'}, 'EN') : null, i.afrique ? h('span', {class: 'badge afrique'}, 'AFRIQUE') : null),
        h('div', {class: 'titre'}, i.titre),
        h('div', {class: 'raisons'}, i.raisons.join(' · ')),
        i.lien ? h('a', {href: i.lien, target: '_blank', rel: 'noopener', class: 'petit'}, 'Lire l’article ↗') : null);
    })),
    h('button', {class: 'principal large', onclick: () => preparer(proposes)}, '✅ Utiliser cette sélection'),
    h('p', {class: 'petit centre'}, 'Ou change les infos dans la liste ci-dessous.')) : null;
  vider(zone, carteSelection, h('section', {class: 'bloc'},
    h('h3', {}, `📰 Tous les titres (${items.length})`),
    h('p', {class: 'petit'}, `Récupérés ${depuis(titres.genere)}. Conseil : 2 infos tech/IA + 1 info Afrique. Vérifie toujours dans l'article.`),
    ko.length ? h('p', {class: 'petit avert'}, `Flux indisponibles : ${ko.map((f) => f.source).join(', ')}`) : null,
    filtres, liste,
    h('div', {class: 'barre-action'}, compteur, bouton)));
  dessiner();
  maj();
};

// ---------- Édition du script ----------
const rendreEditeur = (zone, date, modele, shaInitial, titres, nonEnregistre) => {
  let sha = shaInitial;
  const D = cfg.depotTech;
  const etat = h('div', {class: 'etat-script'});
  const listeControles = h('div', {class: 'controles'});
  const publier = h('input', {type: 'checkbox', checked: true}); // cochée par défaut : valider = publier

  const majInfos = (m) => {
    const d = dureeEstimee(m);
    const {bloquants, conseils} = controles(m);
    vider(etat,
      h('span', {class: `badge statut ${m.statut}`}, m.statut === 'valide' ? 'VALIDÉ' : 'BROUILLON'),
      h('span', {class: d > 75 ? 'avert' : ''}, `⏱ ≈ ${d} s`),
      nonEnregistre ? h('span', {class: 'petit avert'}, '● modifications non enregistrées') : h('span', {class: 'petit ok'}, '✔ enregistré'));
    vider(listeControles,
      bloquants.map((b) => h('div', {class: 'ctrl bloquant'}, '✖ ', b)),
      conseils.map((c) => h('div', {class: 'ctrl conseil'}, '💡 ', c)));
  };
  const surChangement = (m) => {
    nonEnregistre = true;
    local.ecrire(cleBrouillonLocal(date), {modele: m, sha});
    majInfos(m);
  };

  const enregistrer = async (statut) => {
    const script = scriptFinal(modele, statut);
    const r = await gh.ecrireJson(D, `data/${date}.json`, script, sha, `Script du ${date} (${statut})`);
    sha = r.content.sha;
    modele.statut = statut;
    nonEnregistre = false;
    local.effacer(cleBrouillonLocal(date));
    majInfos(modele);
  };
  const action = (fn) => async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await fn(); } catch (err) {
      toast(err.statut === 409 ? 'Le fichier a changé sur GitHub entre-temps : actualise la page.' : err.message, 'erreur');
    } finally { b.disabled = false; }
  };
  const fabriquer = async (statut, avecPublication) => {
    await enregistrer(statut);
    await gh.lancer(D, 'rendu.yml', {date, publier: avecPublication ? 'true' : 'false'});
    local.ecrire(cleAttente(date), {wf: "rendu.yml", t: Date.now()});
    toast('Fabrication lancée sur GitHub (5 à 10 min).', 'ok');
    afficher();
  };

  vider(zone, h('section', {class: 'bloc entete-script'},
    h('h3', {}, '✍️ Script du jour'),
    etat,
    h('p', {class: 'petit'}, 'Reformule avec tes mots, vérifie chaque chiffre dans la source, puis valide.'),
    listeControles),
  editeur(modele, {surChangement}),
  h('section', {class: 'bloc actions'},
    h('button', {onclick: action(async () => { await enregistrer('brouillon'); toast('Enregistré ✔', 'ok'); })}, '💾 Enregistrer'),
    h('button', {onclick: action(() => fabriquer('brouillon', false))}, '🎬 Vidéo test (avec bandeau rouge)'),
    h('label', {class: 'case'}, publier, ' Publier sur YouTube dès qu\'elle est prête'),
    h('button', {class: 'principal', onclick: action(async () => {
      const {bloquants} = controles(modele);
      if (bloquants.length) { toast(`À corriger d'abord : ${bloquants[0]}`, 'erreur'); return; }
      if (!confirm('As-tu vérifié chaque fait, chiffre et citation dans les sources ?\n\nLa vidéo sera fabriquée sans bandeau' + (publier.checked ? ' puis publiée sur YouTube.' : '.'))) return;
      if (!publier.checked && confirm('La case « Publier sur YouTube » n’est pas cochée.\n\nVeux-tu aussi publier la vidéo sur YouTube dès qu’elle est prête ?')) publier.checked = true;
      await fabriquer('valide', publier.checked);
    })}, '✅ Valider et fabriquer la vidéo'),
    titres ? h('button', {class: 'discret', onclick: () => {
      if (!confirm('Revenir au choix des infos ? Tes modifications non enregistrées seront perdues.')) return;
      local.effacer(cleBrouillonLocal(date));
      rendreChoix(zone, date, titres);
    }}, '↺ Changer les infos choisies') : null));
  majInfos(modele);
};

// ---------- Vidéos ----------
const carteVideo = async (depot, fichier, prefixe = 'tech-en-60', titre = null) => {
  const gh = ghDe(depot);
  const date = sansExt(fichier.name);
  const estImage = fichier.name.endsWith('.jpg');
  const meta = (await gh.lireJson(depot, `${date}.json`, 'videos').catch(() => null))?.data ?? {};
  const lecteur = h('div', {class: 'lecteur'});
  // Légende TikTok : le titre, puis la ligne de hashtags de la description (+ #fyp)
  const hashtags = (meta.description ?? '').split('\n').filter((l) => l.trim().startsWith('#')).pop() ?? '';
  const legendeTikTok = `${meta.titre ?? ''}\n\n${hashtags} #fyp`.trim();
  const cleTikTok = `studio.tiktok.${depot}.${date}`;
  const dejaTikTok = local.lire(cleTikTok);
  const charger = async (b) => {
    b.disabled = true;
    b.textContent = '⏳ Téléchargement…';
    try {
      const blob = await gh.blob(depot, fichier.name, 'videos');
      const type = estImage ? 'image/jpeg' : 'video/mp4';
      const url = URL.createObjectURL(new Blob([blob], {type}));
      const nom = `${prefixe}-${date}.${estImage ? 'jpg' : 'mp4'}`;
      const fichierPartage = new File([blob], nom, {type});
      const partageFichier = navigator.canShare?.({files: [fichierPartage]});
      // TikTok : la description (titre + hashtags) est copiée, puis la vidéo est envoyée à l'app TikTok du téléphone.
      // Sur ordinateur : description copiée, vidéo téléchargée et page d'envoi de TikTok ouverte.
      const tiktok = async () => {
        await navigator.clipboard.writeText(legendeTikTok).catch(() => {});
        if (partageFichier) {
          try { await navigator.share({files: [fichierPartage]}); } catch { return; }
        } else {
          const a = h('a', {href: url, download: nom}); document.body.append(a); a.click(); a.remove();
          window.open('https://www.tiktok.com/tiktokstudio/upload', '_blank', 'noopener');
        }
        local.ecrire(cleTikTok, Date.now());
        toast('Description copiée : dans TikTok, colle-la puis publie.', 'ok');
      };
      const lecteurVideo = estImage ? null : h('video', {src: url, controls: true, playsInline: true, preload: 'metadata'});
      if (lecteurVideo) zoneApercu.append(boutonsApercu(lecteurVideo));
      vider(lecteur,
        estImage ? h('img', {src: url, alt: meta.titre ?? nom, style: {width: '100%', borderRadius: '12px'}}) : lecteurVideo,
        h('div', {class: 'boutons'},
          h('button', {class: 'principal tiktok', onclick: tiktok}, '🎵 Publier sur TikTok'),
          h('a', {href: url, download: nom, class: 'bouton'}, '⬇ Télécharger'),
          partageFichier ? h('button', {onclick: () => navigator.share({files: [fichierPartage], title: meta.titre ?? nom}).catch(() => {})}, '📤 Partager (WhatsApp…)') : null),
        h('p', {class: 'petit'}, partageFichier
          ? 'TikTok : choisis l’app TikTok dans la liste, puis colle la description (déjà copiée) et publie.'
          : 'TikTok : la vidéo se télécharge et la page d’envoi de TikTok s’ouvre ; colle la description (déjà copiée).'));
    } catch (e) { toast(e.message, 'erreur'); b.disabled = false; b.textContent = '▶ Réessayer'; }
  };
  const copier = (texte) => navigator.clipboard.writeText(texte).then(() => toast('Copié ✔', 'ok'));

  // Aperçu (miniature YouTube, couverture Instagram) : l'image actuelle, et le choix d'une autre image de la vidéo
  const zoneApercu = h('div', {class: 'apercu'});
  const imageApercu = h('img', {class: 'apercu-image', alt: 'Aperçu actuel'});
  const racineDepot = `/repos/${encodeURIComponent(depot === cfg.depotSport ? cfg.proprietaireSport : cfg.proprietaire)}/${encodeURIComponent(depot)}`;
  const montrerApercu = async () => {
    try { imageApercu.src = URL.createObjectURL(await gh.blob(depot, `${date}.jpg`, 'videos')); imageApercu.hidden = false; } catch { imageApercu.hidden = true; }
  };
  const enBase64 = (blob) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = ko; r.readAsDataURL(blob); });
  const shaDe = (fichier) => gh.api(`${racineDepot}/contents/${encodeURIComponent(fichier)}?ref=videos`).then((x) => x.sha).catch(() => undefined);
  const prendreApercu = async (b, v) => {
    b.disabled = true;
    try {
      v.pause();
      const toile = document.createElement('canvas');
      toile.width = v.videoWidth; toile.height = v.videoHeight;
      toile.getContext('2d').drawImage(v, 0, 0);
      const jpg = await new Promise((ok) => toile.toBlob(ok, 'image/jpeg', 0.9));
      const sec = Math.round(v.currentTime * 10) / 10;
      await gh.api(`${racineDepot}/contents/${encodeURIComponent(`${date}.jpg`)}`, {methode: 'PUT',
        corps: {message: `Aperçu choisi dans le Studio : ${date} (${sec} s)`, branch: 'videos', content: await enBase64(jpg), sha: await shaDe(`${date}.jpg`)}});
      const frais = (await gh.lireJson(depot, `${date}.json`, 'videos').catch(() => null)) ?? {data: {...meta}};
      const nouveau = {...frais.data, apercuSec: sec, apercuChoisi: true};
      await gh.api(`${racineDepot}/contents/${encodeURIComponent(`${date}.json`)}`, {methode: 'PUT',
        corps: {message: `Aperçu : ${date}`, branch: 'videos', content: btoa(unescape(encodeURIComponent(`${JSON.stringify(nouveau, null, 2)}\n`))), sha: frais.sha ?? await shaDe(`${date}.json`)}});
      if (nouveau.youtube) {
        await gh.lancer(depot, 'miniature.yml', {date});
        toast('Aperçu enregistré : la miniature YouTube change dans 1 à 2 minutes.', 'ok');
      } else toast('Aperçu enregistré : il sera utilisé à la publication.', 'ok');
      montrerApercu();
    } catch (e) { toast(e.message, 'erreur'); }
    b.disabled = false;
  };
  const allerA = (v, sec) => { v.currentTime = sec; v.pause(); };
  const boutonsApercu = (v) => h('div', {},
    h('p', {class: 'petit'}, 'Pour changer l’aperçu : mets la vidéo en pause sur la bonne image, puis appuie sur « Prendre cette image ».'),
    h('div', {class: 'boutons'},
      meta.apercuQuestion != null ? h('button', {class: 'mini', onclick: () => allerA(v, meta.apercuQuestion)}, '❓ La question') : null,
      meta.apercuVerset != null ? h('button', {class: 'mini', onclick: () => allerA(v, meta.apercuVerset)}, '📖 Le verset') : null,
      h('button', {class: 'principal', onclick: (e) => prendreApercu(e.currentTarget, v)}, '📸 Prendre cette image comme aperçu')),
    meta.youtube || meta.instagram ? h('p', {class: 'petit'}, 'Déjà publiée : seule la miniature YouTube peut encore changer (Instagram et Facebook gardent la leur).') : null);
  if (!estImage) {
    imageApercu.hidden = true;
    zoneApercu.append(h('div', {class: 'etiquette'}, '🖼 Aperçu (miniature)'), imageApercu);
    montrerApercu();
  }

  return h('section', {class: 'bloc video'},
    h('h3', {}, titre ?? `🎬 ${libelleCle(date)}`, ['brouillon', 'exemple'].includes(meta.statut) ? h('span', {class: 'badge statut brouillon'}, 'TEST') : null),
    meta.titre ? h('p', {}, h('b', {}, meta.titre)) : null,
    meta.enLigneA && new Date(meta.enLigneA) > new Date() ? h('p', {class: 'petit'}, `⏰ Programmée : elle sort à ${heureDe(meta.enLigneA)} (heure de Lomé) sur YouTube, Facebook et Instagram.`) : null,
    meta.youtube || meta.facebook || meta.instagram || dejaTikTok ? h('p', {class: 'reseaux'},
      meta.youtube ? h('a', {href: meta.youtube, target: '_blank', rel: 'noopener'}, '▶ YouTube ↗') : null,
      meta.facebook ? h('a', {href: meta.facebook, target: '_blank', rel: 'noopener'}, 'Facebook ↗') : null,
      meta.instagram ? h('a', {href: meta.instagram, target: '_blank', rel: 'noopener'}, 'Instagram ↗') : null,
      dejaTikTok ? h('span', {class: 'petit'}, `✔ envoyée sur TikTok ${depuis(new Date(dejaTikTok).toISOString())}`) : null) : null,
    lecteur.appendChild(h('button', {class: 'principal', onclick: (e) => charger(e.currentTarget)}, `${estImage ? '🖼 Afficher l’image' : '▶ Afficher la vidéo'} (${taille(fichier.size)})`)) && lecteur,
    estImage ? null : zoneApercu,
    meta.description ? h('div', {class: 'boutons'},
      h('button', {class: 'mini', onclick: () => copier(meta.titre ?? '')}, '📋 Copier le titre'),
      h('button', {class: 'mini', onclick: () => copier(meta.description)}, '📋 Copier la description')) : null,
    depot === cfg.depotTech && !estImage && !date.endsWith('-vrai') ? h('div', {class: 'boutons'}, h('a', {href: `#lire-${date}`, class: 'bouton'}, '🎙 Refaire avec ma voix')) : null);
};

const listeVideos = (videos, surChoix = (d) => { dateTech = d.slice(0, 10); editionTech = editionDeCle(d).id; afficher(); }, libelle = libelleCle) => {
  const ordre = (n) => `${n.slice(0, 10)}${{matin: 0, choc: 1, midi: 2, vrai: 3, soir: 4}[editionDeCle(sansExt(n)).id]}`;
  const mp4 = medias(videos).filter((f) => /^\d{4}-\d{2}-\d{2}(-midi|-soir|-choc|-vrai|-carte|-serie|-moment)?\.(mp4|jpg)$/.test(f.name)).sort((a, b) => ordre(b.name).localeCompare(ordre(a.name)));
  if (!mp4.length) return h('p', {class: 'petit'}, 'Aucune vidéo pour l\'instant.');
  return h('ul', {class: 'liste-videos'}, mp4.map((f) => {
    const d = sansExt(f.name);
    return h('li', {}, h('a', {href: '#', onclick: (e) => { e.preventDefault(); surChoix(d); window.scrollTo({top: 0}); }}, libelle(d)), h('span', {class: 'petit'}, taille(f.size)));
  }));
};

// ====================================================================================
// COUP D'ENVOI (foot) : dépôt public, lu sans clé
// ====================================================================================
const EDITIONS_SPORT = [
  {id: 'matin', nom: '🌅 Matin', cle: (d) => d, prepa: '5 h 17', sortie: '8 h', heure: 8, contenu: 'Le point foot : grand résultat, gros match, chiffre, Afrique, insolite'},
  {id: 'midi', nom: '☀️ Midi', cle: (d) => `${d}-midi`, prepa: '11 h 17', sortie: '12 h', heure: 12, contenu: 'Le gros match : affiche, enjeu, chiffre'},
  {id: 'soir', nom: '🌙 Soir', cle: (d) => `${d}-soir`, prepa: 'dès la fin des matchs (vers 22 h)', sortie: '22 h 30', heure: 22.5, contenu: 'Les résultats de la journée (version longue quand les grands clubs ont joué ou s’il y a une surprise)'},
  {id: 'flash', nom: '🎯 À la demande', cache: true},
];
// Tri chronologique : matin 06h, midi 12h, soir 22h30, vidéo à la demande à son heure de lancement
const cleTri = (n) => `${n.slice(0, 10)}${{'': '0600', midi: '1200', soir: '2230'}[n.slice(11)] ?? n.slice(17, 21)}`;
const editionSport = (cle) => (/-flash-/.test(cle) ? 'flash' : cle.slice(11) || 'matin');
const vueSport = async () => {
  vider(main, h('p', {class: 'chargement'}, 'Chargement…'));
  const D = cfg.depotSport;
  const base = `https://raw.githubusercontent.com/${cfg.proprietaireSport}/${D}/main`;
  const [rp, reglages, fichiers] = await Promise.all([
    fetch(`${base}/data/publications.json`, {cache: 'no-store'}).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    fetch(`${base}/data/reglages.json`, {cache: 'no-store'}).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ghSport.liste(D, '', 'videos').catch(() => null),
  ]);
  const pub = rp ?? {chaine: {}, videos: []};
  const auto = reglages?.publication_auto === true;
  const toutes = medias(fichiers).filter((f) => /^\d{4}-\d{2}-\d{2}(-midi|-soir|-flash-\d{4})?\.(mp4|jpg)$/.test(f.name))
    .sort((a, b) => cleTri(sansExt(b.name)).localeCompare(cleTri(sansExt(a.name))));
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const avecCle = !!cfg.tokenSport;
  const besoinCle = () => { toast('Ajoute d’abord la clé du compte foot dans ⚙ Réglages.', 'erreur'); location.hash = '#reglages'; };

  const basculer = async (b) => {
    if (!avecCle) return besoinCle();
    const nouveau = !auto;
    if (!confirm(nouveau ? 'Activer la publication automatique ?\n\nChaque vidéo (matin, midi, soir) sera publiée sur YouTube toute seule, sans que tu la regardes avant.' : 'Arrêter la publication automatique ?\n\nLes vidéos seront toujours fabriquées, mais resteront « à valider » : tu les publies toi-même d’ici.')) return;
    b.disabled = true;
    try {
      const cur = await ghSport.lireJson(D, 'data/reglages.json');
      await ghSport.ecrireJson(D, 'data/reglages.json', {...(cur?.data ?? {}), publication_auto: nouveau}, cur?.sha, `Publication automatique : ${nouveau ? 'activée' : 'arrêtée'} depuis le Studio`);
      toast(nouveau ? 'Publication automatique activée ✔' : 'Publication automatique arrêtée ✔', 'ok');
      vueSport();
    } catch (e) { toast(e.message, 'erreur'); b.disabled = false; }
  };
  const fabriquer = async (b, e) => {
    if (!avecCle) return besoinCle();
    if (!confirm(`Fabriquer maintenant l’édition « ${e.nom} » d’aujourd’hui ?\n\n${auto ? 'Elle sera ensuite publiée sur YouTube automatiquement.' : 'Elle restera à valider.'}`)) return;
    b.disabled = true;
    try {
      const t0 = Date.now();
      await ghSport.lancer(D, 'quotidien.yml', {date: aujourdhui, edition: e.id, refaire: 'true'});
      toast('C’est parti : la vidéo arrive dans 3 à 5 min.', 'ok');
      suivreSport('quotidien.yml', t0, `⚙️ ${e.nom} en fabrication (3 à 5 min)`);
    } catch (er) { toast(er.message, 'erreur'); }
    b.disabled = false;
  };
  const champSujet = h('input', {type: 'text', placeholder: 'ex. le Barça de ce soir, le Real, le PSG…', maxlength: 80});
  const casePublier = h('input', {type: 'checkbox', checked: true});
  const aLaDemande = async (b) => {
    if (!avecCle) return besoinCle();
    const sujet = champSujet.value.trim();
    if (sujet.length < 2) { toast('Écris d’abord le club ou le match (ex. « le Barça de ce soir »).', 'erreur'); champSujet.focus(); return; }
    if (!confirm(`Fabriquer une vidéo sur « ${sujet} » ?\n\n${casePublier.checked ? 'Elle sera publiée toute seule sur YouTube, Facebook et Instagram.' : 'Elle restera ici, à regarder avant de la publier.'}`)) return;
    b.disabled = true;
    try {
      const t0 = Date.now();
      await ghSport.lancer(D, 'flash.yml', {sujet, publier: casePublier.checked ? 'true' : 'false'});
      toast('C’est parti : la vidéo arrive dans 10 à 15 min.', 'ok');
      champSujet.value = '';
      suivreSport('flash.yml', t0, `🎯 Vidéo « ${sujet} » en fabrication (10 à 15 min)`);
    } catch (er) { toast(er.message, 'erreur'); }
    b.disabled = false;
  };
  const publier = async (b, cle) => {
    if (!avecCle) return besoinCle();
    const heure = EDITIONS_SPORT.find((x) => x.id === editionSport(cle))?.heure;
    const programme = heureAVenir(cle.slice(0, 10), heure, 1);
    if (!confirm(`Valider la vidéo « ${cle} » ?\n\n${programme ? `Elle sortira toute seule à ${enHeure(heure)} (heure de Lomé).` : 'Elle sera publiée tout de suite.'}\n\nTu confirmes l’avoir regardée.`)) return;
    b.disabled = true;
    try {
      const t0 = Date.now();
      await ghSport.lancer(D, 'publier.yml', {date: cle, valide: 'true'}); toast(programme ? `Validée ✔ Elle sortira à ${enHeure(heure)}.` : 'Publication lancée : elle est en ligne dans 1 à 2 min.', 'ok');
      suivreSport('publier.yml', t0, programme ? '⏰ Programmation en cours (1 à 2 min)' : '🚀 Publication en cours (1 à 2 min)');
    }
    catch (er) { toast(er.message, 'erreur'); }
    b.disabled = false;
  };

  const cartes = h('div');
  const zoneSuivi = h('div');
  const suivreSport = (workflow, depuisT, titre, recharger = true) => suivre({depot: D, workflow, filtre: () => true, depuisT, zone: zoneSuivi, titre, client: ghSport, proprio: cfg.proprietaireSport, auFini: () => { if (recharger) vueSport(); }});
  const nomsDuJour = new Set(toutes.map((f) => sansExt(f.name)));
  vider(main,
    zoneSuivi,
    h('section', {class: 'bloc'},
      h('h3', {}, '⚽ Coup d’Envoi'),
      h('p', {}, 'Tout le foot, 3 vidéos par jour, plus des vidéos à la demande. Sources toujours citées.'),
      h('div', {class: 'boutons'},
        pub.chaine?.youtube ? h('a', {href: pub.chaine.youtube, target: '_blank', rel: 'noopener', class: 'bouton'}, '▶ Ma chaîne YouTube') : null,
        h('a', {href: `https://github.com/${cfg.proprietaireSport}/${D}`, target: '_blank', rel: 'noopener', class: 'bouton'}, 'Le dépôt GitHub ↗'))),
    h('section', {class: 'bloc'},
      h('h3', {}, '🎯 Vidéo à la demande'),
      h('p', {class: 'petit'}, 'Une vidéo complète sur un club ou un match : score, buteurs, passeurs, tournant, stats, classement, prochain match et mon analyse (75 à 88 s).'),
      champSujet,
      h('label', {class: 'petit'}, casePublier, ' Publier toute seule une fois prête'),
      h('div', {class: 'boutons'}, h('button', {class: 'principal', onclick: (e) => aLaDemande(e.currentTarget)}, '🎬 Fabriquer la vidéo')),
      avecCle ? null : h('p', {class: 'petit'}, '⚠ Ajoute d’abord la clé du compte foot dans ⚙ Réglages.')),
    h('section', {class: 'bloc'},
      h('h3', {}, auto ? '🟢 Publication automatique : activée' : '🟠 Publication automatique : arrêtée'),
      h('p', {class: 'petit'}, auto
        ? 'Chaque vidéo est publiée sur YouTube toute seule une fois fabriquée. Tu peux l’arrêter à tout moment : les vidéos restent alors à valider ici.'
        : 'Les vidéos sont fabriquées mais ne partent pas toutes seules : tu les publies avec le bouton « Publier » de chaque vidéo.'),
      h('div', {class: 'boutons'}, h('button', {class: auto ? 'discret' : 'principal', onclick: (e) => basculer(e.currentTarget)}, auto ? '⏸ Arrêter la publication automatique' : '▶ Reprendre la publication automatique')),
      avecCle ? null : h('p', {class: 'petit'}, '⚠ Pour la changer d’ici, ajoute la clé du compte foot dans ⚙ Réglages.')),
    h('section', {class: 'bloc'},
      h('h3', {}, '🗓 Fréquence : 3 vidéos par jour (heure GMT)'),
      EDITIONS_SPORT.filter((e) => !e.cache).map((e) => {
        const cle = e.cle(aujourdhui);
        const prete = nomsDuJour.has(cle);
        return h('div', {class: 'ligne'},
          h('p', {}, h('b', {}, e.nom), ` · fabriquée ${/^dès/.test(e.prepa) ? '' : 'vers '}${e.prepa}, en ligne vers ${e.sortie} · `, prete ? '✔ prête aujourd’hui' : '⏳ pas encore faite aujourd’hui'),
          h('p', {class: 'petit'}, e.contenu),
          h('div', {class: 'boutons'}, h('button', {class: 'mini', onclick: (ev) => fabriquer(ev.currentTarget, e)}, prete ? '🔁 La refaire maintenant' : '⚡ La faire maintenant')));
      })),
    h('section', {class: 'bloc'}, h('h3', {}, 'Dernières vidéos'), cartes),
    h('section', {class: 'bloc'},
      h('h3', {}, 'Déjà publiées sur YouTube'),
      (pub.videos ?? []).length ? [...pub.videos].sort((a, b) => b.date.localeCompare(a.date)).map((v) => h('div', {class: 'ligne'},
        h('p', {}, h('b', {}, dateFr(v.date.slice(0, 10))), ' · ', v.titre),
        h('p', {class: 'petit'}, `Sources : ${(v.sources ?? []).join(', ')}`),
        v.youtube ? h('a', {href: v.youtube, target: '_blank', rel: 'noopener', class: 'petit'}, 'Voir sur YouTube ↗') : null))
        : h('p', {class: 'petit'}, 'Aucune vidéo publiée pour l’instant.')));

  // Une fabrication ou une publication en cours : on suit sa progression.
  // Un échec récent : simple encadré fixe, sans suivi (avant, le suivi d'un échec rechargeait la page, qui retrouvait l'échec et recommençait : l'écran redémarrait en boucle)
  if (avecCle) {
    const il = Date.now() - 45 * 60_000;
    const masques = new Set(local.lire('studio.sport.echecsMasques') ?? []);
    for (const [wf, titre] of [['quotidien.yml', '⚙️ Fabrication en cours'], ['flash.yml', '🎯 Vidéo à la demande en cours'], ['publier.yml', '🚀 Publication en cours']]) {
      ghSport.executions(D, wf, 3).then((runs) => {
        const r = runs.find((x) => new Date(x.created_at).getTime() > il && (x.status !== 'completed' || x.conclusion === 'failure'));
        if (!r || zoneSuivi.childNodes.length) return;
        if (r.status !== 'completed') { suivreSport(wf, new Date(r.created_at).getTime() - 60_000, titre); return; }
        if (masques.has(r.id)) return;
        const quoi = wf === 'publier.yml' ? 'La dernière publication' : 'La dernière fabrication';
        const encadre = h('section', {class: 'bloc erreur'},
          h('h3', {}, `⚠️ ${quoi} a échoué (${depuis(r.updated_at ?? r.created_at)})`),
          h('p', {}, wf === 'publier.yml' ? 'Rien n’a été publié. Tu peux réessayer depuis la carte de la vidéo.' : 'Rien n’a été publié. Causes les plus fréquentes : quota Gemini épuisé pour la journée, données de matchs indisponibles, ou aucun script assez juste. La prochaine édition se fera normalement.'),
          h('div', {class: 'boutons'},
            h('a', {href: r.html_url, target: '_blank', rel: 'noopener', class: 'bouton'}, 'Voir le détail sur GitHub ↗'),
            h('button', {class: 'discret', onclick: () => { masques.add(r.id); local.ecrire('studio.sport.echecsMasques', [...masques].slice(-20)); encadre.remove(); }}, 'Masquer')));
        vider(zoneSuivi, encadre);
      }).catch(() => {});
    }
  }

  // Cartes vidéo (lecteur, titre, liens), avec le bouton « Publier » quand elle n'est pas encore en ligne
  if (!toutes.length) { vider(cartes, h('p', {class: 'petit'}, 'Aucune vidéo prête pour l’instant : la prochaine arrive à l’heure indiquée ci-dessus.')); return; }
  vider(cartes);
  for (const f of toutes.slice(0, 6)) {
    const cle = sansExt(f.name);
    const e = EDITIONS_SPORT.find((x) => x.id === editionSport(cle));
    const carte = await carteVideo(D, f, 'coup-denvoi', `🎬 ${dateFr(cle.slice(0, 10))} · ${e?.nom ?? ''}${e?.id === 'flash' ? ` ${cle.slice(17, 19)}h${cle.slice(19, 21)}` : ''}`);
    const dejaEnLigne = carte.querySelector('a[href*="youtube.com"]');
    if (!dejaEnLigne) carte.append(h('div', {class: 'boutons'}, h('button', {class: 'principal', onclick: (ev) => publier(ev.currentTarget, cle)}, heureAVenir(cle.slice(0, 10), e?.heure, 1) ? `✅ Valider (sortie à ${enHeure(e.heure)})` : '🚀 Publier maintenant')));
    cartes.append(carte);
  }
};

// ====================================================================================
// VERSET DU JOUR
// ====================================================================================
const vueVerset = async () => {
  vider(main, h('p', {class: 'chargement'}, 'Chargement…'));
  const V = cfg.depotVerset;
  const [runs, videos] = await Promise.all([gh.executions(V, cfg.workflowVerset, 12), gh.liste(V, '', 'videos').catch(() => null)]);
  const zoneSuivi = h('div');
  const zoneVideo = h('div');
  const zoneBonus = h('div');
  const estBonus = (r) => /autre verset/i.test(r.display_title ?? '');
  const quotidiens = runs.filter((r) => !estBonus(r));
  const bonusRuns = runs.filter(estBonus);
  const dernier = quotidiens[0];
  const tous = medias(videos).filter((f) => /^\d{4}-\d{2}-\d{2}(-midi|-soir|-choc|-carte|-serie|-moment)?\.(mp4|jpg)$/.test(f.name));
  const mp4 = tous.filter((f) => /^\d{4}-\d{2}-\d{2}\.mp4$/.test(f.name)).sort((a, b) => b.name.localeCompare(a.name));
  const bonus = (videos ?? []).filter((f) => /^\d{4}-\d{2}-\d{2}-bonus\.mp4$/.test(f.name)).sort((a, b) => b.name.localeCompare(a.name))[0];
  const montrer = async (d) => {
    const f = tous.find((x) => sansExt(x.name) === d);
    vider(zoneVideo, f ? await carteVideo(V, f, 'verset-du-jour') : null);
  };
  const artefacts = !mp4.length && dernier ? await gh.artefacts(V, dernier.id).catch(() => []) : [];
  const cleBonus = 'studio.attente.verset-bonus';

  // « Un autre verset » : vidéo bonus, ne remplace pas celle du jour, jamais publiée
  const autreVerset = async (b) => {
    b.disabled = true;
    try {
      await gh.lancer(V, cfg.workflowVerset, {bonus: 'true'});
      local.ecrire(cleBonus, Date.now());
      suivre({depot: V, workflow: cfg.workflowVerset, filtre: estBonus, depuisT: Date.now(), zone: zoneSuivi, titre: '✨ Un autre verset se prépare (2 à 5 min)',
        auFini: () => { local.effacer(cleBonus); afficher(); }});
      toast('C\'est parti : ta vidéo bonus arrive dans quelques minutes.', 'ok');
    } catch (e) { toast(e.message, 'erreur'); b.disabled = false; }
  };
  // Refaire la vidéo du jour : seulement si la fabrication du matin a échoué
  const refaire = async (b) => {
    if (!confirm('Refaire la vidéo du jour ?\n\nElle sera fabriquée à nouveau (et publiée sur YouTube si la chaîne est reliée).')) return;
    b.disabled = true;
    try {
      await gh.lancer(V, cfg.workflowVerset, {bonus: 'false', forcer: 'true'});
      suivre({depot: V, workflow: cfg.workflowVerset, filtre: (r) => !estBonus(r), depuisT: Date.now(), zone: zoneSuivi, titre: '🙏 Verset du jour', auFini: afficher});
    } catch (e) { toast(e.message, 'erreur'); b.disabled = false; }
  };
  const echecDuJour = dernier?.status === 'completed' && dernier.conclusion !== 'success';
  // Vidéo du jour pas encore là (GitHub en retard) : bouton pour la lancer tout de suite
  const jour = aujourdhui();
  const videoDuJour = mp4.some((f) => f.name === `${jour}.mp4`);
  const quotidienEnCours = quotidiens.some((r) => r.status !== 'completed');
  const lancerDuJour = async (b) => {
    b.disabled = true;
    try {
      await gh.lancer(V, cfg.workflowVerset, {bonus: 'false'});
      suivre({depot: V, workflow: cfg.workflowVerset, filtre: (r) => !estBonus(r), depuisT: Date.now(), zone: zoneSuivi,
        titre: '🙏 La vidéo du jour se prépare (2 à 4 min)', auFini: afficher});
      toast('C’est parti : fabrication puis publication sur YouTube.', 'ok');
    } catch (e) { toast(e.message, 'erreur'); b.disabled = false; }
  };

  // Secours : après 6 h, si GitHub n'a toujours rien fait, l'app lance la vidéo du jour toute seule (sans risque de doublon :
  // GitHub vérifie qu'elle n'est pas déjà publiée)
  const boutonDuJour = h('button', {class: 'principal large', onclick: (e) => lancerDuJour(e.currentTarget)}, '▶ Lancer la vidéo du jour');
  const cleAuto = `studio.auto.verset.${jour}`;
  const lancerSeule = !videoDuJour && !quotidienEnCours && new Date().getUTCHours() >= 6
    && Date.now() - (local.lire(cleAuto) ?? 0) > 30 * 60 * 1000;

  // Éditions de midi (exhortation, déclaration, promesse) et du soir (bénédiction, prière, méditation), en alternance
  const EDITIONS_V = [
    {id: 'midi', titre: '☀️ Message de midi', detail: 'Exhortation, déclaration ou promesse, en alternance', prepa: 11, enLigne: 12},
    {id: 'carte', titre: '🕊 La carte du jour', detail: 'Un verset et une courte méditation, en image et en musique (le mercredi : la série)', prepa: 14, enLigne: 15, jours: [0, 1, 2, 4, 5, 6]},
    {id: 'serie', titre: '📖 La série', detail: 'Un verset d’une série par thème (Paix, Courage…) : mercredi 15 h, samedi et dimanche 9 h', prepa: 8, enLigne: new Date().getUTCDay() === 3 ? 15 : 9, jours: [0, 3, 6]},
    {id: 'soir', titre: '🌙 Message du soir', detail: 'Bénédiction, prière ou méditation, en alternance', prepa: 19, enLigne: 20},
  ];
  const h0 = new Date().getUTCHours();
  const zonesEditions = EDITIONS_V.map(() => h('div'));
  const lancerEdition = async (b, ed) => {
    b.disabled = true;
    try {
      await gh.lancer(V, cfg.workflowVerset, {bonus: 'false', edition: ed.id, ...(pauseV.includes(ed.id) ? {malgre_pause: 'true'} : {})});
      suivre({depot: V, workflow: cfg.workflowVerset, filtre: (r) => !estBonus(r), depuisT: Date.now(), zone: zoneSuivi,
        titre: `${ed.titre} se prépare (2 à 4 min)`, auFini: afficher});
      toast(`C’est parti : il sera en ligne à ${ed.enLigne} h (ou tout de suite si l’heure est passée).`, 'ok');
    } catch (e) { toast(e.message, 'erreur'); b.disabled = false; }
  };
  const pauseV = await pauseDe(V);
  const boutonsEditions = EDITIONS_V.map((ed) => h('button', {onclick: (e) => lancerEdition(e.currentTarget, ed)}, pauseV.includes(ed.id) ? '▶ La faire quand même (une fois)' : '▶ Préparer maintenant'));
  const sectionEditions = h('section', {class: 'bloc'},
    h('h3', {}, '🕊 Midi et soir'),
    EDITIONS_V.map((ed, k) => {
      const f = tous.find((x) => sansExt(x.name) === `${jour}-${ed.id}`);
      return h('div', {class: 'partie'},
        h('div', {class: 'etiquette'}, `${pauseV.includes(ed.id) ? '⏸ ' : ''}${ed.titre} `, boutonPause(V, ed.id, ed.titre.replace(/^S+s/, ''), pauseV.includes(ed.id))),
        h('p', {class: 'petit'}, `${ed.detail}. En ligne à ${ed.enLigne} h.`),
        f ? zonesEditions[k] : h('div', {}, h('p', {class: 'petit'}, pauseV.includes(ed.id) ? `⏸ ${MOT_PAUSE}` : `Pas encore prêt : il se prépare tout seul vers ${ed.prepa} h.`), quotidienEnCours ? null : boutonsEditions[k]));
    }));
  // Secours : l'heure de mise en ligne est passée et rien n'est prêt → l'app lance la fabrication (une fois toutes les 30 min au plus)
  const editionEnRetard = !lancerSeule && !quotidienEnCours
    ? EDITIONS_V.findIndex((ed) => !pauseV.includes(ed.id) && (!ed.jours || ed.jours.includes(new Date().getUTCDay())) && h0 >= ed.enLigne && h0 < ed.enLigne + 4 && !tous.some((x) => sansExt(x.name) === `${jour}-${ed.id}`)
      && Date.now() - (local.lire(`studio.auto.verset.${jour}-${ed.id}`) ?? 0) > 30 * 60 * 1000)
    : -1;

  vider(main,
    zoneSuivi,
    !videoDuJour && !quotidienEnCours ? h('section', {class: 'bloc invitation'},
      h('h3', {}, '⏰ La vidéo d’aujourd’hui n’est pas encore là'),
      h('p', {class: 'petit'}, 'GitHub est parfois en retard le matin. Lance-la maintenant : elle sera fabriquée puis publiée sur YouTube.'),
      boutonDuJour) : null,
    zoneVideo,
    h('section', {class: 'bloc'},
      h('h3', {}, '🙏 Verset du jour'),
      h('p', {class: 'petit'}, 'Fabriqué automatiquement, en ligne chaque jour à 8 h (heure de Lomé).'),
      dernier ? carteExecution(dernier, null) : h('p', {}, 'Aucune exécution pour l\'instant.'),
      artefacts.filter((a) => !a.expired).length
        ? h('p', {}, h('a', {href: dernier.html_url, target: '_blank', rel: 'noopener', class: 'bouton principal'}, '⬇ Télécharger la vidéo (sur GitHub)'))
        : null,
      echecDuJour ? h('button', {onclick: (e) => refaire(e.currentTarget)}, '🔁 Refaire la vidéo du jour') : null),
    sectionEditions,
    h('section', {class: 'bloc bonus'},
      h('h3', {}, '✨ Un autre verset'),
      h('p', {class: 'petit'}, 'Une vidéo bonus avec un autre verset, un autre thème, un autre décor et une autre voix. Elle ne remplace pas la vidéo du jour et n\'est jamais publiée sur YouTube : à toi de la partager si tu veux.'),
      zoneBonus,
      h('button', {class: 'principal large', onclick: (e) => autreVerset(e.currentTarget)}, bonus ? '✨ Encore un autre verset' : '✨ Proposer un autre verset')),
    h('section', {class: 'bloc'},
      h('h3', {}, 'Historique'),
      h('ul', {class: 'historique'}, runs.map((r) => h('li', {},
        h('span', {}, r.status !== 'completed' ? '⏳' : r.conclusion === 'success' ? '✔' : '✖'),
        h('a', {href: r.html_url, target: '_blank', rel: 'noopener'}, dateFr(r.created_at, true)),
        h('span', {class: 'petit'}, estBonus(r) ? 'bonus' : r.event === 'schedule' ? 'auto' : 'manuel'))))),
    tous.length ? h('section', {class: 'bloc'}, h('h3', {}, '🗂 Vidéos des 7 derniers jours'), listeVideos(videos, montrer, (d) => `${dateFr(d.slice(0, 10))}${d.endsWith('-midi') ? ' · midi' : d.endsWith('-carte') ? ' · carte' : d.endsWith('-moment') ? ' · moment clé' : d.endsWith('-serie') ? ' · série' : d.endsWith('-soir') ? ' · soir' : ''}`)) : null);
  if (editionEnRetard >= 0) {
    const ed = EDITIONS_V[editionEnRetard];
    local.ecrire(`studio.auto.verset.${jour}-${ed.id}`, Date.now());
    toast(`GitHub était en retard : je lance le ${ed.titre.slice(2).toLowerCase()}.`, 'ok');
    lancerEdition(boutonsEditions[editionEnRetard], ed);
  }
  for (const [k, ed] of EDITIONS_V.entries()) {
    const f = tous.find((x) => sansExt(x.name) === `${jour}-${ed.id}`);
    if (f) zonesEditions[k].append(await carteVideo(V, f, `verset-${ed.id}`, ed.titre));
  }
  if (lancerSeule) { local.ecrire(cleAuto, Date.now()); toast('GitHub était en retard : je lance la vidéo du jour.', 'ok'); lancerDuJour(boutonDuJour); }
  if (mp4.length) await montrer(sansExt(mp4[0].name));
  if (bonus) zoneBonus.append(await carteVideo(V, bonus, 'autre-verset', '✨ Ton autre verset'));

  const bonusEnCours = bonusRuns.find((r) => r.status !== 'completed');
  const attente = local.lire(cleBonus);
  if (bonusEnCours || (attente && Date.now() - attente < 15 * 60_000 && !(bonusRuns[0] && new Date(bonusRuns[0].created_at).getTime() >= attente - 90_000 && bonusRuns[0].status === 'completed'))) {
    suivre({depot: V, workflow: cfg.workflowVerset, filtre: estBonus, depuisT: bonusEnCours ? new Date(bonusEnCours.created_at).getTime() : attente,
      zone: zoneSuivi, titre: '✨ Un autre verset se prépare (2 à 5 min)', auFini: () => { local.effacer(cleBonus); afficher(); }});
  } else if (dernier && dernier.status !== 'completed') {
    suivre({depot: V, workflow: cfg.workflowVerset, filtre: (r) => r.id === dernier.id, depuisT: new Date(dernier.created_at).getTime(), zone: zoneSuivi, titre: '🙏 En cours', auFini: afficher});
  }
};

// ====================================================================================
// RÉGLAGES
// ====================================================================================
// ====================================================================================
// STATS : abonnés des pages et chiffres de chaque publication (collectés toutes les 3 h par GitHub)
let chaineStats = 'tech';
const vueStats = async () => {
  vider(main, h('p', {class: 'chargement'}, 'Chargement…'));
  const depot = chaineStats === 'tech' ? cfg.depotTech : cfg.depotVerset;
  const s = (await gh.lireJson(depot, 'stats.json', 'stats').catch(() => null))?.data;
  const zoneSuivi = h('div');
  const nb = (x) => (x === undefined || x === null ? '–' : Number(x).toLocaleString('fr-FR'));
  const choix = h('div', {class: 'onglets-editions'}, [['tech', '📰 Tech en 60'], ['verset', '📖 Verset du jour']].map(([id, nom]) =>
    h('button', {class: id === chaineStats ? 'actif' : '', onclick: () => { chaineStats = id; afficher(); }}, nom)));
  const actualiser = h('button', {onclick: async (e) => {
    e.target.disabled = true;
    const t = Date.now();
    try {
      await gh.lancer(depot, 'stats.yml');
      suivre({depot, workflow: 'stats.yml', filtre: () => true, depuisT: t, zone: zoneSuivi, titre: '📊 Mise à jour des chiffres', auFini: () => afficher()});
    } catch (err) { toast(err.message, 'erreur'); e.target.disabled = false; }
  }}, '🔄 Actualiser maintenant');

  if (!s) {
    vider(main, choix, h('section', {class: 'bloc'}, h('h3', {}, '📊 Pas encore de chiffres'),
      h('p', {}, 'Les chiffres sont collectés toutes les 3 heures. Appuie pour les chercher tout de suite.'), actualiser), zoneSuivi);
    return;
  }

  // Évolution des abonnés sur 7 jours
  const histo = s.historique ?? [];
  const il7 = histo.find((x) => x.jour >= new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)) ?? histo[0];
  const hausse = (r) => {
    const a = s.pages?.[r]?.abonnes, b = il7?.[r];
    if (a === undefined || b === undefined || il7 === histo.at(-1)) return null;
    const d = a - b;
    return h('div', {class: 'hausse', style: d < 0 ? {color: 'var(--rouge)'} : {}}, `${d >= 0 ? '+' : ''}${d} en 7 jours`);
  };
  const carte = (r, nom, p, autres) => h('div', {class: `stat-page ${r}`},
    h('div', {class: 'reseau'}, nom), h('div', {class: 'gros'}, nb(p?.abonnes)), h('div', {class: 'petit'}, 'abonnés'),
    hausse(r), h('div', {class: 'petit'}, autres));
  const pages = h('div', {class: 'stats-pages'},
    carte('youtube', '▶ YouTube', s.pages?.youtube, `${nb(s.pages?.youtube?.vues)} vues en tout`),
    carte('facebook', 'f Facebook', s.pages?.facebook, `${nb(s.pages?.facebook?.jaime)} j’aime la page`),
    carte('instagram', '◎ Instagram', s.pages?.instagram, `${nb(s.pages?.instagram?.publications)} publications`),
    h('div', {class: 'stat-page tiktok'}, h('div', {class: 'reseau'}, '♪ TikTok'), h('div', {class: 'gros'}, '–'),
      h('div', {class: 'petit'}, 'TikTok ne donne pas ses chiffres aux applis : regarde-les dans TikTok.')));

  // Publications, de la plus récente à la plus ancienne
  const pubs = Object.entries(s.publications ?? {}).sort((a, b) => b[0].localeCompare(a[0]));
  const somme = (champ) => pubs.reduce((t, [, p]) => t + ['youtube', 'facebook', 'instagram'].reduce((u, r) => u + (Number(p[r]?.[champ]) || 0), 0), 0);
  const vuesDe = (p) => ['youtube', 'facebook', 'instagram'].reduce((u, r) => u + (Number(p[r]?.vues) || 0), 0);
  const meilleure = pubs.reduce((m, x) => (!m || vuesDe(x[1]) > vuesDe(m[1]) ? x : m), null)?.[0];
  const libelle = chaineStats === 'tech' ? libelleCle : (c) => `${dateFr(c.slice(0, 10))}${c.length > 10 ? ` · ${{midi: 'Midi', soir: 'Soir', carte: 'Carte du jour', serie: 'Série', moment: 'Moment clé'}[c.slice(11)] ?? c.slice(11)}` : ''}`;
  const ligne = (r, nom, st, lien) => {
    if (!st && !lien) return null;
    const bouts = [];
    if (st?.vues !== undefined) bouts.push(`👁 ${nb(st.vues)} vues`);
    if (st?.jaime !== undefined) bouts.push(`❤ ${nb(st.jaime)}`);
    if (st?.commentaires !== undefined) bouts.push(`💬 ${nb(st.commentaires)}`);
    if (st?.partages !== undefined) bouts.push(`↗ ${nb(st.partages)} partages`);
    if (st?.enregistrements !== undefined) bouts.push(`🔖 ${nb(st.enregistrements)}`);
    return h('div', {class: 'stat-ligne'}, lien ? h('a', {href: lien, target: '_blank', rel: 'noopener'}, nom) : h('b', {}, nom),
      bouts.length ? bouts.map((b) => h('span', {}, b)) : h('span', {class: 'petit'}, 'pas encore de chiffres'));
  };
  const listePubs = pubs.map(([cle, p]) => h('section', {class: `bloc stat-pub${cle === meilleure && vuesDe(p) ? ' meilleure' : ''}`},
    h('h4', {}, `${cle === meilleure && vuesDe(p) ? '🏆 ' : ''}${p.titre ?? cle}`),
    h('p', {class: 'petit', style: {margin: '0 0 4px'}}, `${libelle(cle)}${p.format === 'image' ? ' · image' : ''}`),
    ligne('youtube', '▶ YouTube', p.youtube, p.liens?.youtube),
    ligne('facebook', 'f Facebook', p.facebook, p.liens?.facebook),
    ligne('instagram', '◎ Instagram', p.instagram, p.liens?.instagram)));

  const manque = (s.manquant ?? []).some((m) => /read_insights|Vues et partages Instagram/i.test(m));
  vider(main, choix,
    h('p', {class: 'petit'}, `Chiffres ${depuis(s.maj)} · mis à jour tout seul toutes les 3 h`),
    pages,
    h('section', {class: 'bloc'}, h('h3', {}, `Tes ${pubs.length} dernières publications, tous réseaux`),
      h('div', {class: 'totaux'},
        h('span', {}, h('b', {}, nb(somme('vues'))), ' vues'),
        h('span', {}, h('b', {}, nb(somme('jaime'))), ' j’aime'),
        h('span', {}, h('b', {}, nb(somme('commentaires'))), ' commentaires'),
        manque ? null : h('span', {}, h('b', {}, nb(somme('partages'))), ' partages')),
      manque ? h('p', {class: 'petit'}, 'Les vues et partages de Facebook et Instagram ne sont pas encore comptés : il faut une autorisation de plus chez Meta. Pour l’instant ces totaux viennent surtout de YouTube.') : null,
      actualiser),
    zoneSuivi,
    listePubs);
};

const vueReglages = () => {
  const champ = (cle, libelle, type = 'text') => {
    const el = h('input', {type, value: cfg[cle] ?? '', autocomplete: 'off', spellcheck: false});
    el.addEventListener('change', () => { cfg[cle] = el.value.trim(); enregistrerConfig(); });
    return h('label', {class: 'champ'}, h('span', {}, libelle), el);
  };
  const resultat = h('div', {class: 'controles'});
  const tester = async () => {
    vider(resultat, h('p', {}, 'Test en cours…'));
    const lignes = [];
    const essai = async (nom, fn) => { try { await fn(); lignes.push(h('div', {class: 'ctrl ok'}, '✔ ', nom)); } catch (e) { lignes.push(h('div', {class: 'ctrl bloquant'}, '✖ ', nom, ' : ', e.message)); } };
    await essai(`Dépôt ${cfg.depotTech} (lecture)`, () => gh.depot(cfg.depotTech));
    await essai(`Actions de ${cfg.depotTech}`, () => gh.executions(cfg.depotTech, 'rendu.yml', 1));
    await essai(`Dépôt ${cfg.depotVerset} (lecture)`, () => gh.depot(cfg.depotVerset));
    await essai(`Actions de ${cfg.depotVerset}`, () => gh.executions(cfg.depotVerset, cfg.workflowVerset, 1));
    vider(resultat, lignes);
  };
  vider(main,
    h('section', {class: 'bloc'},
      h('h3', {}, '🔑 Ta clé GitHub'),
      h('p', {}, 'L\'app parle directement à GitHub avec une clé personnelle. Elle reste enregistrée uniquement sur cet appareil.'),
      h('ol', {class: 'aide'},
        h('li', {}, 'Ouvre ', h('a', {href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener'}, 'github.com → Nouvelle clé (fine-grained) ↗')),
        h('li', {}, 'Nom : « Studio » (ou un autre nom s’il est déjà pris). Expiration : choisis « 90 days » (si tu choisis « Custom », il faut remplir la date).'),
        h('li', {}, 'Repository access : « Only select repositories » → ', h('b', {}, `${cfg.depotTech}`), ' et ', h('b', {}, `${cfg.depotVerset}`), '.'),
        h('li', {}, 'Permissions : clique sur ', h('b', {}, '« Add permissions »'), ' et ajoute ', h('b', {}, 'Actions'), ' et ', h('b', {}, 'Contents'), ', chacune en ', h('b', {}, 'Read and write'), '.'),
        h('li', {}, 'Clique « Generate token », copie la clé et colle-la ci-dessous.')),
      champ('token', 'Clé GitHub (commence par github_pat_)', 'password'),
      h('h3', {}, '⚽ Clé du compte foot'),
      h('p', {class: 'petit'}, 'Pour Coup d’Envoi (compte blkellylaurent-prog) : même chose, en choisissant le dépôt coup-denvoi (Actions et Contents en Read and write). Sert à lancer et publier les vidéos de foot, et à couper la publication automatique.'),
      champ('tokenSport', 'Clé GitHub du compte foot', 'password'),
      h('div', {class: 'boutons'},
        h('button', {class: 'principal', onclick: async () => { enregistrerConfig(); await tester(); }}, 'Enregistrer et tester'),
        h('button', {class: 'discret', onclick: () => { if (confirm('Effacer la clé de cet appareil ?')) { cfg.token = ''; enregistrerConfig(); vueReglages(); } }}, 'Effacer la clé')),
      resultat),
    cfg.token ? h('section', {class: 'bloc'}, h('h3', {}, '🔔 Notifications'), blocNotifications(gh, cfg)) : null,
    h('section', {class: 'bloc'},
      h('h3', {}, 'Dépôts'),
      champ('proprietaire', 'Compte GitHub'),
      champ('depotTech', 'Dépôt Tech en 60'),
      champ('depotVerset', 'Dépôt Verset du jour'),
      champ('workflowVerset', 'Workflow du Verset')),
    h('section', {class: 'bloc'},
      h('h3', {}, '📲 Installer l\'app'),
      boutonInstaller ?? h('p', {class: 'petit'}, 'Android / Chrome : menu ⋮ → « Installer l\'application ». iPhone : bouton Partager → « Sur l\'écran d\'accueil ».')),
    h('p', {class: 'petit centre'}, 'Studio · version 3.24'));
};

// ---------- Installation (PWA) ----------
let boutonInstaller = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  boutonInstaller = h('button', {class: 'principal', onclick: async () => { await e.prompt(); boutonInstaller = null; if (onglet === 'reglages') vueReglages(); }}, '📲 Installer Studio sur cet appareil');
  if (onglet === 'reglages') vueReglages();
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

afficher();
