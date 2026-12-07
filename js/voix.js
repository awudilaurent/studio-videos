// 🎙 Ma voix : tu enregistres quelques débuts et fins de vidéo avec ta propre voix.
// Les enregistrements sont rangés dans la branche « ma-voix » du dépôt (à part : les vidéos habituelles n'y touchent pas).
// « Essayer » fabrique une vidéo d'essai avec ta voix, jamais publiée, rangée dans la branche « essai ».
import {dateFr, h, toast, vider} from './dom.js';

const BRANCHE = 'ma-voix';
const INDEX = 'perso/index.json';
const DUREE_MAX = 15; // secondes

const IDEES = {
  tech: {
    debuts: [
      'Salut ! Voici ce qu’il faut savoir en tech aujourd’hui.',
      'Bonjour à toi ! On fait le point tech en une minute.',
      'Salut ! Prêt pour ton actu tech ? C’est parti.',
    ],
    fins: [
      'Merci d’avoir regardé. Abonne-toi pour ne rien rater, à demain !',
      'C’était Tech en 60. Dis-moi en commentaire ce que tu en penses.',
      'Partage cette vidéo à un ami curieux. À très vite !',
    ],
  },
  verset: {
    debuts: [
      'Bonjour, que la paix de Dieu soit avec toi. Voici ton verset du jour.',
      'Prends une minute avec moi pour la Parole de Dieu.',
      'Bonjour ! Laisse ce verset nourrir ta journée.',
    ],
    fins: [
      'Que Dieu te bénisse. Partage ce verset à quelqu’un qui en a besoin.',
      'Sois béni aujourd’hui. Abonne-toi pour recevoir ton verset chaque jour.',
      'Garde ce verset dans ton cœur. À demain, si Dieu le veut.',
    ],
  },
};

const enBase64 = (blob) => new Promise((ok, ko) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1]);
  r.onerror = () => ko(r.error);
  r.readAsDataURL(blob);
});

const formatMicro = () => {
  for (const [type, ext] of [['audio/webm;codecs=opus', 'webm'], ['audio/webm', 'webm'], ['audio/mp4', 'm4a'], ['audio/ogg;codecs=opus', 'ogg']]) {
    if (window.MediaRecorder?.isTypeSupported?.(type)) return {type, ext};
  }
  return {type: '', ext: 'webm'};
};

let chaine = 'tech';

export const vueVoix = async ({gh, cfg, main, afficher, suivre}) => {
  vider(main, h('p', {class: 'chargement'}, 'Chargement…'));
  const depot = chaine === 'tech' ? cfg.depotTech : cfg.depotVerset;
  const racine = `/repos/${cfg.proprietaire}/${depot}`;
  const chemin = (p) => p.split('/').map(encodeURIComponent).join('/');

  // Branche « ma-voix » : créée à partir de main la première fois
  const assurerBranche = async () => {
    try { await gh.api(`${racine}/git/ref/heads/${BRANCHE}`); } catch (e) {
      if (e.statut !== 404) throw e;
      const base = await gh.api(`${racine}/git/ref/heads/main`);
      await gh.api(`${racine}/git/refs`, {methode: 'POST', corps: {ref: `refs/heads/${BRANCHE}`, sha: base.object.sha}});
    }
  };
  const lireIndex = async () => (await gh.lireJson(depot, INDEX, BRANCHE).catch(() => null)) ?? {data: {debuts: [], fins: []}, sha: null};
  const ecrireIndex = (data, sha, message) => gh.api(`${racine}/contents/${chemin(INDEX)}`, {methode: 'PUT',
    corps: {message, branch: BRANCHE, content: btoa(unescape(encodeURIComponent(`${JSON.stringify(data, null, 2)}\n`))), ...(sha ? {sha} : {})}});

  const index = (await lireIndex()).data;
  index.debuts ??= []; index.fins ??= [];
  // Essais déjà faits (un par sorte : ma voix, Gemini, les deux) dans la branche « essai »
  const videosEssai = ((await gh.liste(depot, '', 'essai').catch(() => null)) ?? []).filter((f) => /^essai-.+\.mp4$/.test(f.name));
  const essais = await Promise.all(videosEssai.map(async (f) => ({fichier: f.name, ...((await gh.lireJson(depot, f.name.replace(/\.mp4$/, '.json'), 'essai').catch(() => null))?.data ?? {})})));
  essais.sort((a, b) => String(b.quand).localeCompare(String(a.quand)));
  const zoneSuivi = h('div');

  const choix = h('div', {class: 'onglets-editions'}, [['tech', '📰 Tech en 60'], ['verset', '📖 Verset du jour']].map(([id, nom]) =>
    h('button', {class: id === chaine ? 'actif' : '', onclick: () => { chaine = id; afficher(); }}, nom)));

  // ---------- Un enregistrement déjà fait : écouter / supprimer ----------
  const ligneClip = (sorte, clip) => {
    const lecteur = h('span');
    return h('li', {},
      h('div', {}, `« ${clip.texte} »`),
      h('div', {class: 'boutons'},
        h('button', {onclick: async (e) => {
          e.target.disabled = true;
          try {
            const blob = await gh.blob(depot, `perso/${clip.fichier}`, BRANCHE);
            vider(lecteur, h('audio', {controls: true, autoplay: true, src: URL.createObjectURL(blob)}));
          } catch (err) { toast(err.message, 'erreur'); }
          e.target.disabled = false;
        }}, '▶ Écouter'),
        h('button', {class: 'discret', onclick: async (e) => {
          if (!confirm('Supprimer cet enregistrement ?')) return;
          e.target.disabled = true;
          try {
            const {data, sha} = await lireIndex();
            data[sorte] = (data[sorte] ?? []).filter((x) => x.fichier !== clip.fichier);
            await ecrireIndex(data, sha, `Ma voix : enregistrement retiré (${clip.fichier})`);
            const f = await gh.api(`${racine}/contents/perso/${chemin(clip.fichier)}?ref=${BRANCHE}`).catch(() => null);
            if (f?.sha) await gh.api(`${racine}/contents/perso/${chemin(clip.fichier)}`, {methode: 'DELETE', corps: {message: `Ma voix : ${clip.fichier} supprimé`, sha: f.sha, branch: BRANCHE}});
            toast('Supprimé', 'ok');
            afficher();
          } catch (err) { toast(err.message, 'erreur'); e.target.disabled = false; }
        }}, '🗑 Supprimer')),
      lecteur);
  };

  // ---------- Enregistrer une nouvelle phrase ----------
  const enregistreur = (sorte) => {
    const idees = IDEES[chaine][sorte];
    const texte = h('textarea', {rows: 2, value: idees[(index[sorte].length) % idees.length]});
    const zone = h('div');
    const etat = h('p', {class: 'petit'});
    let rec = null, morceaux = [], minuterie = null, flux = null;

    const arreterFlux = () => { flux?.getTracks().forEach((t) => t.stop()); flux = null; clearTimeout(minuterie); };
    const boutonRec = h('button', {class: 'principal', onclick: async () => {
      if (rec?.state === 'recording') { rec.stop(); return; }
      try {
        flux = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true}});
      } catch { toast('Micro refusé : autorise le micro pour cette app dans le navigateur.', 'erreur'); return; }
      const {type, ext} = formatMicro();
      rec = new MediaRecorder(flux, type ? {mimeType: type} : undefined);
      morceaux = [];
      rec.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data); };
      rec.onstop = () => {
        arreterFlux();
        boutonRec.textContent = '🔴 Recommencer';
        const blob = new Blob(morceaux, {type: rec.mimeType || type || 'audio/webm'});
        etat.textContent = 'Écoute-toi. Si ça te plaît, garde-le.';
        const garder = h('button', {class: 'principal', onclick: async () => {
          garder.disabled = true; garder.textContent = '⏳ Envoi…';
          try {
            await assurerBranche();
            const fichier = `${sorte === 'debuts' ? 'debut' : 'fin'}-${Date.now()}.${ext}`;
            await gh.api(`${racine}/contents/perso/${chemin(fichier)}`, {methode: 'PUT',
              corps: {message: `Ma voix : nouvel enregistrement (${fichier})`, branch: BRANCHE, content: await enBase64(blob)}});
            const {data, sha} = await lireIndex();
            data.debuts ??= []; data.fins ??= [];
            data[sorte].push({texte: texte.value.trim(), fichier});
            await ecrireIndex(data, sha, `Ma voix : ${fichier} ajouté`);
            toast('Enregistrement gardé ✔', 'ok');
            afficher();
          } catch (err) { toast(err.message, 'erreur'); garder.disabled = false; garder.textContent = '✔ Garder'; }
        }}, '✔ Garder');
        vider(zone, h('audio', {controls: true, src: URL.createObjectURL(blob)}), h('div', {class: 'boutons'}, garder));
      };
      rec.start();
      boutonRec.textContent = '⏹ Arrêter';
      etat.textContent = `🔴 Enregistrement… lis la phrase calmement (${DUREE_MAX} s maximum).`;
      vider(zone);
      minuterie = setTimeout(() => rec?.state === 'recording' && rec.stop(), DUREE_MAX * 1000);
    }}, '🔴 Enregistrer');

    return h('div', {class: 'enregistreur'},
      h('label', {class: 'petit'}, 'Phrase à lire (tu peux la changer) :'), texte,
      h('div', {class: 'boutons'}, boutonRec), etat, zone);
  };

  const blocSorte = (sorte, titre, aide) => h('section', {class: 'bloc'},
    h('h3', {}, titre), h('p', {class: 'petit'}, aide),
    index[sorte].length ? h('ul', {class: 'liste-voix'}, index[sorte].map((c) => ligneClip(sorte, c))) : h('p', {}, 'Aucun pour l’instant.'),
    enregistreur(sorte));

  // ---------- Vidéos d'essai (jamais publiées) ----------
  const pret = index.debuts.length || index.fins.length;
  const lancerEssai = async (e, maVoix, gemini, photos = false) => {
    e.target.disabled = true;
    const t = Date.now();
    try {
      await gh.lancer(depot, 'essai-voix.yml', {ma_voix: String(maVoix), gemini: String(gemini), photos: String(photos)});
      suivre({depot, workflow: 'essai-voix.yml', filtre: () => true, depuisT: t, zone: zoneSuivi,
        titre: `🎬 Vidéo d’essai : ${[gemini ? 'voix Gemini' : 'voix habituelle', maVoix ? 'ta voix' : null, photos ? 'vraies photos' : null].filter(Boolean).join(' + ')}`, auFini: () => afficher()});
    } catch (err) { toast(err.message, 'erreur'); e.target.disabled = false; }
  };
  const nomEssai = (e) => e.sorte ? [
    /gemini|les-deux/.test(e.sorte) ? 'Voix Gemini' : 'Voix habituelle',
    /ma-voix|les-deux/.test(e.sorte) ? 'ta voix' : null,
    /photos/.test(e.sorte) ? 'vraies photos' : null,
  ].filter(Boolean).join(' + ') : [e.gemini ? 'Voix Gemini' : 'Voix habituelle', e.maVoix !== false ? 'ta voix' : null].filter(Boolean).join(' + ');
  const carteEssai = (e) => {
    const lecteur = h('div');
    return h('li', {},
      h('div', {}, h('strong', {}, nomEssai(e)), h('span', {class: 'petit'}, ` · ${dateFr(e.quand, true)} (${e.script ?? ''})`)),
      h('div', {class: 'boutons'}, h('button', {onclick: async (ev) => {
        ev.target.disabled = true; ev.target.textContent = '⏳ Téléchargement…';
        try {
          const blob = await gh.blob(depot, e.fichier, 'essai');
          vider(lecteur, h('video', {controls: true, autoplay: true, playsInline: true, src: URL.createObjectURL(new Blob([blob], {type: 'video/mp4'})), style: {width: '100%', maxWidth: '360px'}}));
          ev.target.remove();
        } catch (err) { toast(err.message, 'erreur'); ev.target.disabled = false; ev.target.textContent = '▶ Voir'; }
      }}, '▶ Voir')),
      lecteur);
  };
  const blocEssai = h('section', {class: 'bloc'},
    h('h3', {}, '🎬 Vidéos d’essai'),
    h('p', {class: 'petit'}, 'Chaque essai fabrique une vidéo qui n’est publiée nulle part : elle reste ici pour que tu la regardes (environ 5 minutes). Tes vidéos habituelles ne changent pas.'),
    h('div', {class: 'boutons', style: {flexWrap: 'wrap'}},
      h('button', {class: 'principal', disabled: !pret, onclick: (e) => lancerEssai(e, true, false)}, pret ? '🎙 Essai avec ma voix' : '🎙 Ma voix : enregistre d’abord'),
      h('button', {onclick: (e) => lancerEssai(e, false, true)}, '🗣 Essai voix Gemini'),
      pret ? h('button', {onclick: (e) => lancerEssai(e, true, true)}, '🎙+🗣 Les deux') : null,
      h('button', {onclick: (e) => lancerEssai(e, false, false, true)}, '📷 Essai vraies photos')),
    essais.length ? h('ul', {class: 'liste-voix'}, essais.map(carteEssai)) : h('p', {class: 'petit'}, 'Aucun essai pour l’instant.'),
    h('p', {class: 'petit'}, 'Quand un résultat te plaît, dis-le-moi : je le mettrai dans les vraies vidéos.'));

  vider(main, choix,
    h('section', {class: 'bloc'}, h('h3', {}, '🎙 Voix'),
      h('p', {}, 'Deux essais possibles : ta propre voix (quelques phrases de début et de fin, prises à tour de rôle) et la voix Gemini, plus naturelle que la voix actuelle.'),
      h('p', {class: 'petit'}, 'Conseils : endroit calme, téléphone à 20 cm de la bouche, parle naturellement. Le bruit et les silences sont nettoyés automatiquement.')),
    blocSorte('debuts', '▶ Débuts de vidéo', 'Dit juste avant la vidéo (2 ou 3 secondes).'),
    blocSorte('fins', '⏹ Fins de vidéo', 'Dit à la toute fin de la vidéo.'),
    blocEssai, zoneSuivi);
};

// ====================================================================================
// 🎙 REFAIRE UNE VIDÉO AVEC TA VOIX : tu lis le script partie par partie, tes lectures remplacent la voix de synthèse.
// Les parties que tu ne lis pas gardent la voix habituelle. La vidéo obtenue est un essai (jamais publiée).
// ====================================================================================

// Enregistreur réutilisable : 🔴 Enregistrer → ⏹ Arrêter → écoute → ✔ Garder
const micro = ({dureeMax = 90, garder}) => {
  const zone = h('div');
  const etat = h('p', {class: 'petit'});
  let rec = null, morceaux = [], minuterie = null, flux = null;
  const arreterFlux = () => { flux?.getTracks().forEach((t) => t.stop()); flux = null; clearTimeout(minuterie); };
  const bouton = h('button', {class: 'principal', onclick: async () => {
    if (rec?.state === 'recording') { rec.stop(); return; }
    try {
      flux = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true, autoGainControl: true}});
    } catch { toast('Micro refusé : autorise le micro pour cette app dans le navigateur.', 'erreur'); return; }
    const {type, ext} = formatMicro();
    rec = new MediaRecorder(flux, type ? {mimeType: type} : undefined);
    morceaux = [];
    rec.ondataavailable = (e) => { if (e.data.size) morceaux.push(e.data); };
    rec.onstop = () => {
      arreterFlux();
      bouton.textContent = '🔴 Recommencer';
      const blob = new Blob(morceaux, {type: rec.mimeType || type || 'audio/webm'});
      etat.textContent = 'Écoute-toi. Si ça te plaît, garde-le.';
      const ok = h('button', {class: 'principal', onclick: async () => {
        ok.disabled = true; ok.textContent = '⏳ Envoi…';
        try { await garder(blob, ext); } catch (err) { toast(err.message, 'erreur'); ok.disabled = false; ok.textContent = '✔ Garder'; }
      }}, '✔ Garder');
      vider(zone, h('audio', {controls: true, src: URL.createObjectURL(blob)}), h('div', {class: 'boutons'}, ok));
    };
    rec.start();
    bouton.textContent = '⏹ Arrêter';
    etat.textContent = `🔴 Enregistrement… lis calmement (${dureeMax} s maximum).`;
    vider(zone);
    minuterie = setTimeout(() => rec?.state === 'recording' && rec.stop(), dureeMax * 1000);
  }}, '🔴 Enregistrer');
  return h('div', {class: 'enregistreur'}, h('div', {class: 'boutons'}, bouton), etat, zone);
};

export const vueLecture = async ({gh, cfg, main, afficher, suivre, cle}) => {
  vider(main, h('p', {class: 'chargement'}, 'Chargement…'));
  const depot = cfg.depotTech;
  const racine = `/repos/${cfg.proprietaire}/${depot}`;
  const chemin = (p) => p.split('/').map(encodeURIComponent).join('/');
  const dossier = `perso/lecture/${cle}`;
  const INDEX_LECTURE = `${dossier}/index.json`;
  const retour = h('a', {href: '#tech', class: 'bouton'}, '← Retour');

  const script = (await gh.lireJson(depot, `data/${cle}.json`))?.data;
  if (!script) { vider(main, h('section', {class: 'bloc'}, h('h3', {}, 'Script introuvable'), h('p', {}, cle), retour)); return; }
  const parties = (script.scenes ?? []).map((s, i) => ({n: String(i + 1), titre: s.titre, texte: s.voix?.trim()})).filter((x) => x.texte);
  const lireIndex = async () => (await gh.lireJson(depot, INDEX_LECTURE, BRANCHE).catch(() => null)) ?? {data: {parties: {}}, sha: null};
  const {data: index} = await lireIndex();
  index.parties ??= {};
  const essai = (await gh.lireJson(depot, `essai-lecture-${cle}.json`, 'essai').catch(() => null))?.data;
  const zoneSuivi = h('div');

  const assurerBranche = async () => {
    try { await gh.api(`${racine}/git/ref/heads/${BRANCHE}`); } catch (e) {
      if (e.statut !== 404) throw e;
      const base = await gh.api(`${racine}/git/ref/heads/main`);
      await gh.api(`${racine}/git/refs`, {methode: 'POST', corps: {ref: `refs/heads/${BRANCHE}`, sha: base.object.sha}});
    }
  };
  const ecrireIndex = (data, sha, message) => gh.api(`${racine}/contents/${chemin(INDEX_LECTURE)}`, {methode: 'PUT',
    corps: {message, branch: BRANCHE, content: btoa(unescape(encodeURIComponent(`${JSON.stringify(data, null, 2)}\n`))), ...(sha ? {sha} : {})}});
  const supprimerFichier = async (fichier) => {
    const f = await gh.api(`${racine}/contents/${chemin(`${dossier}/${fichier}`)}?ref=${BRANCHE}`).catch(() => null);
    if (f?.sha) await gh.api(`${racine}/contents/${chemin(`${dossier}/${fichier}`)}`, {methode: 'DELETE', corps: {message: `Lecture : ${fichier} remplacé`, sha: f.sha, branch: BRANCHE}});
  };

  const blocPartie = (p, k) => {
    const deja = index.parties[p.n];
    const ecoute = h('div');
    return h('section', {class: 'bloc'},
      h('h3', {}, `${deja ? '✅' : '▫️'} Partie ${k + 1} / ${parties.length}`),
      p.titre ? h('p', {class: 'petit'}, p.titre) : null,
      h('p', {class: 'prompteur'}, p.texte),
      deja ? h('div', {class: 'boutons'},
        h('button', {onclick: async (e) => {
          e.target.disabled = true;
          try { vider(ecoute, h('audio', {controls: true, autoplay: true, src: URL.createObjectURL(await gh.blob(depot, `${dossier}/${deja}`, BRANCHE))})); } catch (err) { toast(err.message, 'erreur'); }
          e.target.disabled = false;
        }}, '▶ Écouter ma lecture'),
        h('button', {class: 'discret', onclick: async (e) => {
          if (!confirm('Retirer ta lecture de cette partie ? (la voix habituelle reviendra)')) return;
          e.target.disabled = true;
          try {
            const {data, sha} = await lireIndex();
            delete data.parties[p.n];
            await ecrireIndex(data, sha, `Lecture ${cle} : partie ${p.n} retirée`);
            await supprimerFichier(deja);
            afficher();
          } catch (err) { toast(err.message, 'erreur'); e.target.disabled = false; }
        }}, '🗑 Retirer')) : null,
      ecoute,
      micro({dureeMax: 90, garder: async (blob, ext) => {
        await assurerBranche();
        const fichier = `partie-${p.n}-${Date.now()}.${ext}`;
        await gh.api(`${racine}/contents/${chemin(`${dossier}/${fichier}`)}`, {methode: 'PUT',
          corps: {message: `Lecture ${cle} : partie ${p.n}`, branch: BRANCHE, content: await enBase64(blob)}});
        const {data, sha} = await lireIndex();
        data.parties ??= {};
        const ancien = data.parties[p.n];
        data.parties[p.n] = fichier;
        await ecrireIndex(data, sha, `Lecture ${cle} : partie ${p.n} enregistrée`);
        if (ancien) await supprimerFichier(ancien).catch(() => {});
        toast(`Partie ${k + 1} gardée ✔`, 'ok');
        afficher();
      }}));
  };

  const nbLues = parties.filter((p) => index.parties[p.n]).length;
  const lecteurEssai = h('div');
  const fabriquer = h('section', {class: 'bloc'},
    h('h3', {}, '🎬 Fabriquer la vidéo avec ma voix'),
    h('p', {class: 'petit'}, `${nbLues} partie(s) lue(s) sur ${parties.length}. Les parties non lues gardent la voix habituelle. La vidéo est un essai : elle n’est publiée nulle part (environ 5 minutes).`),
    h('div', {class: 'boutons'},
      h('button', {class: 'principal', disabled: !nbLues, onclick: async (e) => {
        e.target.disabled = true;
        const t = Date.now();
        try {
          await gh.lancer(depot, 'essai-voix.yml', {ma_voix: 'false', gemini: 'false', photos: 'false', lecture: cle});
          suivre({depot, workflow: 'essai-voix.yml', filtre: () => true, depuisT: t, zone: zoneSuivi, titre: '🎙 Vidéo avec ta voix', auFini: () => afficher()});
        } catch (err) { toast(err.message, 'erreur'); e.target.disabled = false; }
      }}, nbLues ? '🎬 Fabriquer avec ma voix' : 'Lis au moins une partie'),
      essai ? h('button', {onclick: async (e) => {
        e.target.disabled = true; e.target.textContent = '⏳ Téléchargement…';
        try {
          const blob = await gh.blob(depot, `essai-lecture-${cle}.mp4`, 'essai');
          vider(lecteurEssai, h('video', {controls: true, autoplay: true, playsInline: true, src: URL.createObjectURL(new Blob([blob], {type: 'video/mp4'})), style: {width: '100%', maxWidth: '360px'}}));
          e.target.remove();
        } catch (err) { toast(err.message, 'erreur'); e.target.disabled = false; e.target.textContent = '▶ Voir la vidéo avec ma voix'; }
      }}, '▶ Voir la vidéo avec ma voix') : null),
    essai ? h('p', {class: 'petit'}, `Dernière fabrication : ${dateFr(essai.quand, true)}.`) : null,
    lecteurEssai,
    h('p', {class: 'petit'}, 'Si elle te plaît, dis-le-moi : j’ajouterai la publication de cette version.'));

  vider(main, retour,
    h('section', {class: 'bloc'}, h('h3', {}, '🎙 Refaire avec ma voix'),
      h('p', {}, `${script.titre ?? cle}`),
      h('p', {class: 'petit'}, 'Lis chaque partie à voix haute, à ton rythme. Endroit calme, téléphone à 20 cm. Tu peux ne lire qu’une partie : le reste garde la voix habituelle.')),
    parties.map(blocPartie), fabriquer, zoneSuivi);
};
