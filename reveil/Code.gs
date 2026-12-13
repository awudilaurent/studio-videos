// Réveil des vidéos (Tech en 60 et Verset du jour)
// GitHub oublie souvent ses tâches programmées. Ce script Google, lui, part à l'heure : toutes les 30 minutes,
// il regarde si l'édition en cours est déjà prête et, sinon, demande à GitHub de la préparer.
// Il ne lance jamais rien en double : il vérifie d'abord sur GitHub, et GitHub vérifie aussi de son côté.
//
// Installation (une seule fois) :
//   1. Paramètres du projet (roue dentée) → Propriétés du script → ajouter GITHUB_TOKEN = ta clé GitHub (celle de l'app Studio)
//   2. Choisir la fonction « installer » en haut, puis ▶ Exécuter, et autoriser le script
// Heures : celles de Lomé (UTC).

const PROPRIETAIRE = 'awudilaurent';

// [première heure, dernière heure] pendant lesquelles on surveille chaque édition
const TECH = [
  {edition: 'matin', debut: 5, fin: 8, fichier: (j) => `data/${j}.json`},
  {edition: 'choc', debut: 9, fin: 10, fichier: (j) => `data/${j}-choc.json`},
  {edition: 'midi', debut: 11, fin: 15, fichier: (j) => `data/${j}-midi.json`},
  {edition: 'soir', debut: 16, fin: 20, fichier: (j) => `data/${j}-soir.json`},
];
const VERSET = [
  {edition: 'matin', debut: 5, fin: 10, cle: (j) => j},
  {edition: 'midi', debut: 11, fin: 13, cle: (j) => `${j}-midi`},
  {edition: 'carte', debut: 14, fin: 16, cle: (j) => `${j}-carte`},
  {edition: 'soir', debut: 19, fin: 22, cle: (j) => `${j}-soir`},
];

function reveiller() {
  const jeton = PropertiesService.getScriptProperties().getProperty('GITHUB_TOKEN');
  if (!jeton) throw new Error('Ajoute la propriété du script GITHUB_TOKEN (ta clé GitHub).');
  const maintenant = new Date();
  const heure = maintenant.getUTCHours();
  const jour = maintenant.toISOString().slice(0, 10);
  const api = (chemin, options) => UrlFetchApp.fetch(`https://api.github.com/repos/${PROPRIETAIRE}/${chemin}`, Object.assign({
    headers: {Authorization: `Bearer ${jeton}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'},
    muteHttpExceptions: true,
  }, options || {}));
  const lancer = (depot, workflow, inputs) => {
    const r = api(`${depot}/actions/workflows/${workflow}/dispatches`, {
      method: 'post', contentType: 'application/json', payload: JSON.stringify({ref: 'main', inputs}),
    });
    console.log(`${depot} ${JSON.stringify(inputs)} → ${r.getResponseCode() === 204 ? 'lancé' : `erreur ${r.getResponseCode()} ${r.getContentText().slice(0, 200)}`}`);
  };
  // Éditions mises en pause dans l'app Studio (config.json → pause) : on ne les réveille pas, pour ne pas gaspiller de minutes GitHub
  const enPause = (depot) => {
    const r = api(`${depot}/contents/config.json`, {headers: {Authorization: `Bearer ${jeton}`, Accept: 'application/vnd.github.raw+json'}});
    try { return r.getResponseCode() === 200 ? (JSON.parse(r.getContentText()).pause || []) : []; } catch (e) { return []; }
  };
  const enCours = (depot, workflow) => {
    const r = api(`${depot}/actions/workflows/${workflow}/runs?per_page=5`);
    if (r.getResponseCode() !== 200) return false;
    return JSON.parse(r.getContentText()).workflow_runs.some((x) => x.status !== 'completed');
  };

  // Tech en 60 : l'édition est prête si son script existe
  const tech = TECH.find((e) => heure >= e.debut && heure <= e.fin);
  if (tech && enPause('actu-tech-ia').includes(tech.edition)) console.log(`Tech en 60 (${tech.edition}) : en pause`);
  else if (tech) {
    const existe = api(`actu-tech-ia/contents/${tech.fichier(jour)}`).getResponseCode() === 200;
    if (existe) console.log(`Tech en 60 (${tech.edition}) : déjà prête`);
    else if (enCours('actu-tech-ia', 'brouillon.yml')) console.log('Tech en 60 : préparation déjà en cours');
    else lancer('actu-tech-ia', 'brouillon.yml', {edition: tech.edition, auto: 'true'});
  }

  // Verset du jour : l'édition est faite si elle figure dans historique.txt
  const verset = VERSET.find((e) => heure >= e.debut && heure <= e.fin);
  if (verset && enPause('verset-du-jour').includes(verset.edition)) console.log(`Verset (${verset.edition}) : en pause`);
  else if (verset) {
    const r = api('verset-du-jour/contents/historique.txt', {headers: {Authorization: `Bearer ${jeton}`, Accept: 'application/vnd.github.raw+json'}});
    const fait = r.getResponseCode() === 200 && r.getContentText().split('\n').some((l) => l.startsWith(`${verset.cle(jour)} `));
    if (fait) console.log(`Verset (${verset.edition}) : déjà fait`);
    else if (enCours('verset-du-jour', 'quotidien.yml')) console.log('Verset : fabrication déjà en cours');
    else lancer('verset-du-jour', 'quotidien.yml', {edition: verset.edition, bonus: 'false'});
  }
}

// À exécuter une seule fois : installe le réveil toutes les 30 minutes (et teste tout de suite)
function installer() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('reveiller').timeBased().everyMinutes(30).create();
  reveiller();
}
