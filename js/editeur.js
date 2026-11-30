// Éditeur du script « Tech en 60 » : accroche, infos (chacune avec sa source et ses visuels), fin.
import {h, vider} from './dom.js';

// Gabarits disponibles pour illustrer une info, et leurs champs
export const GABARITS = {
  titreInfo: {nom: 'Titre de l\'info', champs: [['titre', 'Titre affiché à l\'écran', 'long'], ['surtitre', 'Petit texte au-dessus (facultatif)']],
    defaut: () => ({titre: ''})},
  entreprise: {nom: 'Nom d\'entreprise (typo, sans logo)', champs: [['nom', 'Nom de l\'entreprise'], ['titre', 'Ce qu\'elle fait / annonce', 'long']],
    defaut: () => ({nom: '', titre: ''})},
  chiffre: {nom: 'Chiffre animé', champs: [['valeur', 'Nombre', 'nombre'], ['prefixe', 'Avant le nombre (ex. + ou $)'], ['suffixe', 'Unité (ex. millions d\'utilisateurs)'], ['legende', 'Légende sous le chiffre', 'long']],
    defaut: () => ({valeur: 0, suffixe: '', legende: ''})},
  comparaison: {nom: 'Comparaison (2 barres)', champs: [['titre', 'Ce qu\'on compare', 'long'],
    ['gauche.label', 'Gauche : étiquette (ex. 2024)'], ['gauche.valeur', 'Gauche : valeur', 'nombre'], ['gauche.affiche', 'Gauche : texte affiché (ex. 10 $)'],
    ['droite.label', 'Droite : étiquette (ex. 2026)'], ['droite.valeur', 'Droite : valeur', 'nombre'], ['droite.affiche', 'Droite : texte affiché (ex. 0,80 $)'],
    ['ecart', 'Badge (ex. ÷ 12 ou x3), facultatif']],
    defaut: () => ({titre: '', gauche: {label: '', valeur: 0, affiche: ''}, droite: {label: '', valeur: 0, affiche: ''}})},
  chronologie: {nom: 'Chronologie', champs: [['titre', 'Titre (facultatif)'], ['etapes', 'Étapes : une par ligne, sous la forme « date | texte »', 'etapes']],
    defaut: () => ({titre: '', etapes: []})},
  citation: {nom: 'Citation', champs: [['texte', 'Citation EXACTE (vérifie-la dans la source)', 'long'], ['auteur', 'Auteur'], ['role', 'Fonction (facultatif)']],
    defaut: () => ({texte: '', auteur: ''})},
  pointsCles: {nom: 'Points clés / « Pour toi, ça change quoi ? »', champs: [['titre', 'Titre'], ['points', 'Points : un par ligne', 'lignes']],
    defaut: () => ({titre: 'Pour toi, ça change quoi ?', points: []})},
};
const ORDINAUX = ['Première', 'Deuxième', 'Troisième', 'Quatrième'];

// ---------- Conversion script JSON ⇄ modèle de l'éditeur ----------
export const versModele = (script) => {
  const scenes = script.scenes ?? [];
  const accroche = scenes.find((s) => s.gabarit === 'titreChoc' && !s.info) ?? {gabarit: 'titreChoc', surtitre: 'Tes 3 infos tech du jour', lignes: [], voix: ''};
  const fin = scenes.find((s) => s.gabarit === 'fin') ?? {gabarit: 'fin', titre: 'Laquelle te surprend le plus ?', voix: ''};
  const infos = [];
  for (const s of scenes) {
    if (!s.info) continue;
    const k = s.info - 1;
    infos[k] ??= {source: s.source ?? {nom: '', date: '', url: ''}, afrique: !!s.afrique, scenes: []};
    const {info, afrique, source, ...reste} = s;
    infos[k].scenes.push(reste);
  }
  return {date: script.date, statut: script.statut ?? 'brouillon', titreYoutube: script.titreYoutube ?? '', accroche, infos: infos.filter(Boolean), fin};
};

export const versScript = (m, statut = m.statut) => ({
  date: m.date,
  statut,
  titreYoutube: m.titreYoutube || undefined,
  scenes: [
    m.accroche,
    ...m.infos.flatMap((inf, k) => inf.scenes.map((s) => ({...s, info: k + 1, ...(inf.afrique ? {afrique: true} : {}), source: inf.source}))),
    m.fin,
  ],
});

// Premier jet à partir des titres choisis (à reformuler : les résumés RSS ne sont pas notre texte !)
export const modeleDepuisTitres = (date, items) => {
  const jj = date.slice(8, 10), mm = date.slice(5, 7);
  const coupeLignes = (t) => {
    const mots = t.split(/\s+/);
    const lignes = [];
    for (let i = 0; i < mots.length && lignes.length < 4; i += 2) lignes.push(mots.slice(i, i + 2).join(' '));
    return lignes;
  };
  return {
    date, statut: 'brouillon', titreYoutube: `${items[0]?.titre ?? ''} | ${items.length} infos tech du jour`.slice(0, 100),
    accroche: {gabarit: 'titreChoc', surtitre: `Tes ${items.length} infos tech du jour`, lignes: coupeLignes(items[0]?.titre ?? ''), surligne: 2,
      voix: `${items[0]?.titre ?? ''} ? Voici tes ${items.length} infos tech du jour.`},
    infos: items.map((it, k) => ({
      source: {nom: it.source, date: it.date ? `${it.date.slice(8, 10)}/${it.date.slice(5, 7)}` : `${jj}/${mm}`, url: it.lien},
      afrique: !!it.afrique,
      origine: {titre: it.titre, resume: it.resume, langue: it.langue},
      scenes: [{gabarit: 'titreInfo', titre: it.titre, voix: `${ORDINAUX[k] ?? 'Autre'} info${it.afrique ? ', chez nous' : ''} : ${it.titre}.`}],
    })),
    fin: {gabarit: 'fin', titre: 'Laquelle te surprend le plus ?', voix: 'Laquelle te surprend le plus ? Dis-le en commentaire, et abonne-toi pour tes infos tech de demain.'},
  };
};

// ---------- Contrôles avant validation ----------
const nbMots = (t) => (t ?? '').trim().split(/\s+/).filter(Boolean).length;
export const dureeEstimee = (m) => {
  const scenes = versScript(m).scenes;
  return Math.round(scenes.reduce((a, s) => a + Math.max(3, nbMots(s.voix) * 0.36 + 0.7), 0));
};
export const controles = (m) => {
  const bloquants = [], conseils = [];
  if (!m.accroche.voix?.trim()) bloquants.push('L\'accroche n\'a pas de texte de voix.');
  if (!m.accroche.lignes?.length) bloquants.push('L\'accroche n\'a pas de texte à l\'écran.');
  if (!m.infos.length) bloquants.push('Il faut au moins une info.');
  m.infos.forEach((inf, k) => {
    if (!inf.source?.nom?.trim()) bloquants.push(`Info ${k + 1} : la source est obligatoire.`);
    if (!inf.source?.url?.trim()) conseils.push(`Info ${k + 1} : ajoute le lien de l'article (il ira dans la description).`);
    if (!inf.scenes.length) bloquants.push(`Info ${k + 1} : ajoute au moins un visuel.`);
    inf.scenes.forEach((s, j) => { if (!s.voix?.trim()) bloquants.push(`Info ${k + 1}, visuel ${j + 1} : pas de texte de voix.`); });
    if (inf.origine?.langue === 'en' && inf.scenes.some((s) => s.voix?.includes(inf.origine.titre))) conseils.push(`Info ${k + 1} : le titre anglais est encore dans la voix, traduis-le.`);
    else if (inf.origine && inf.scenes.some((s) => s.voix?.includes(inf.origine.titre))) conseils.push(`Info ${k + 1} : reformule le titre avec tes mots (ne recopie pas l'article).`);
  });
  if (m.infos.length && !m.infos.some((i) => i.afrique)) conseils.push('Aucune info Afrique aujourd\'hui : c\'est ce qui rend ta chaîne unique.');
  const d = dureeEstimee(m);
  if (d > 75) conseils.push(`Durée estimée ≈ ${d} s : raccourcis un peu les textes (objectif 60 s).`);
  if (!m.fin.voix?.trim()) bloquants.push('L\'écran de fin n\'a pas de texte de voix.');
  return {bloquants, conseils};
};

// ---------- Champs ----------
const lire = (o, k) => k.split('.').reduce((a, p) => a?.[p], o);
const ecrire = (o, k, v) => { const p = k.split('.'); const der = p.pop(); p.reduce((a, x) => (a[x] ??= {}), o)[der] = v; };

const champ = (objet, [cle, libelle, type = 'court'], surChangement) => {
  const id = `c${Math.random().toString(36).slice(2, 9)}`;
  let valeur = lire(objet, cle);
  let el;
  if (type === 'long') el = h('textarea', {id, rows: 2, value: valeur ?? ''});
  else if (type === 'lignes') el = h('textarea', {id, rows: 3, value: (valeur ?? []).join('\n')});
  else if (type === 'etapes') el = h('textarea', {id, rows: 3, value: (valeur ?? []).map((e) => `${e.date} | ${e.texte}`).join('\n')});
  else if (type === 'nombre') el = h('input', {id, type: 'number', step: 'any', inputMode: 'decimal', value: valeur ?? ''});
  else el = h('input', {id, type: 'text', value: valeur ?? ''});
  el.addEventListener('input', () => {
    const v = el.value;
    if (type === 'lignes') valeur = v.split('\n').map((x) => x.trim()).filter(Boolean);
    else if (type === 'etapes') valeur = v.split('\n').map((x) => x.split('|')).filter((x) => x[0]?.trim()).map(([d, ...t]) => ({date: d.trim(), texte: t.join('|').trim()}));
    else if (type === 'nombre') valeur = v === '' ? 0 : Number(v);
    else valeur = v;
    ecrire(objet, cle, valeur);
    surChangement();
  });
  return h('label', {class: 'champ', for: id}, h('span', {}, libelle), el);
};

const champVoix = (scene, surChangement) => {
  const compteur = h('small', {class: 'compteur'});
  const maj = () => { const n = nbMots(scene.voix); compteur.textContent = `${n} mots ≈ ${Math.round(n * 0.36)} s`; };
  const el = h('textarea', {rows: 3, value: scene.voix ?? '', class: 'voix', placeholder: 'Texte lu par la voix off (et affiché en sous-titres)'});
  el.addEventListener('input', () => { scene.voix = el.value; maj(); surChangement(); });
  maj();
  return h('label', {class: 'champ'}, h('span', {}, '🎙 Voix off ', compteur), el);
};

// ---------- Éditeur ----------
export const editeur = (m, {surChangement}) => {
  const racine = h('div', {class: 'editeur'});
  const changer = () => surChangement(m);
  const refaire = () => { vider(racine, construire()); changer(); };

  const carteScene = (inf, s, j) => {
    const g = GABARITS[s.gabarit];
    const choix = h('select', {class: 'choix-gabarit'}, Object.entries(GABARITS).map(([k, v]) => h('option', {value: k, selected: k === s.gabarit}, v.nom)));
    choix.addEventListener('change', () => {
      inf.scenes[j] = {gabarit: choix.value, ...GABARITS[choix.value].defaut(), voix: s.voix};
      refaire();
    });
    const bouton = (texte, titre, action, desactive) => h('button', {class: 'mini', title: titre, disabled: desactive, onclick: (e) => { e.preventDefault(); action(); refaire(); }}, texte);
    return h('div', {class: 'scene'},
      h('div', {class: 'scene-tete'}, h('b', {}, `Visuel ${j + 1}`), choix,
        bouton('↑', 'Monter', () => inf.scenes.splice(j - 1, 0, inf.scenes.splice(j, 1)[0]), j === 0),
        bouton('↓', 'Descendre', () => inf.scenes.splice(j + 1, 0, inf.scenes.splice(j, 1)[0]), j === inf.scenes.length - 1),
        bouton('✕', 'Supprimer', () => inf.scenes.splice(j, 1), inf.scenes.length === 1)),
      (g?.champs ?? []).map((c) => champ(s, c, changer)),
      champVoix(s, changer));
  };

  const construire = () => [
    h('section', {class: 'bloc accroche'},
      h('h3', {}, '⚡ Intro de la vidéo (3 premières secondes)'),
      h('p', {class: 'petit'}, 'Ce qui est écrit en grand au début de la vidéo, et ce que dit la voix.'),
      champ(m.accroche, ['surtitre', 'Petit texte au-dessus'], changer),
      champ(m.accroche, ['lignes', 'Titre choc : une ligne par rangée (4 max, 2-3 mots chacune)', 'lignes'], changer),
      champ(m.accroche, ['surligne', 'Numéro de la ligne surlignée (1 = première)', 'nombre'], changer),
      champVoix(m.accroche, changer)),

    m.infos.map((inf, k) => h('section', {class: `bloc info info-${k + 1}${inf.afrique ? ' afrique' : ''}`},
      h('h3', {}, `Info ${k + 1}`, inf.afrique ? h('span', {class: 'badge afrique'}, 'AFRIQUE') : null),
      inf.origine ? h('details', {class: 'origine'},
        h('summary', {}, `Article d'origine (${inf.origine.langue === 'en' ? 'en anglais' : 'en français'})`),
        h('p', {}, h('b', {}, inf.origine.titre)), h('p', {}, inf.origine.resume),
        inf.source.url ? h('a', {href: inf.source.url, target: '_blank', rel: 'noopener'}, 'Lire l\'article complet ↗') : null) : null,
      h('div', {class: 'ligne'},
        champ(inf.source, ['nom', 'Source'], changer),
        champ(inf.source, ['date', 'Date (jj/mm)'], changer)),
      champ(inf.source, ['url', 'Lien de l\'article'], changer),
      h('label', {class: 'case'}, h('input', {type: 'checkbox', checked: inf.afrique, onchange: (e) => { inf.afrique = e.target.checked; refaire(); }}), ' Info Afrique (badge orange)'),
      inf.scenes.map((s, j) => carteScene(inf, s, j)),
      h('div', {class: 'ajout'},
        h('span', {}, '+ Ajouter un visuel :'),
        Object.entries(GABARITS).filter(([k2]) => k2 !== 'titreInfo').map(([k2, v]) =>
          h('button', {class: 'mini', onclick: (e) => { e.preventDefault(); inf.scenes.push({gabarit: k2, ...v.defaut(), voix: ''}); refaire(); }}, v.nom.split(' (')[0]))))),

    h('section', {class: 'bloc fin'},
      h('h3', {}, '🏁 Fin'),
      champ(m.fin, ['titre', 'Question au public'], changer),
      champVoix(m.fin, changer)),

    h('section', {class: 'bloc'},
      h('h3', {}, '📺 Titre sur YouTube'),
      h('p', {class: 'petit avert'}, 'Ce titre apparaît seulement sur YouTube, sous la vidéo. Il ne change pas ce qui est écrit ou dit dans la vidéo : pour ça, modifie l’accroche et les infos plus haut.'),
      champ(m, ['titreYoutube', 'Titre de la vidéo sur YouTube (100 caractères max)'], changer)),
  ];

  // L'accroche affiche la ligne surlignée à partir de 1 ; le script la compte à partir de 0
  if (m.accroche.surligne != null && !m.accroche._base1) { m.accroche.surligne += 1; m.accroche._base1 = true; }
  vider(racine, construire());
  return racine;
};

// Le modèle stocke « surligne » à partir de 1 pour l'utilisateur : on le remet à partir de 0 pour le rendu
export const scriptFinal = (m, statut) => {
  const s = versScript(structuredClone(m), statut);
  const a = s.scenes[0];
  if (a._base1) { a.surligne = Math.max(0, (a.surligne ?? 1) - 1); delete a._base1; }
  return s;
};
