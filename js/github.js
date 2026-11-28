// Petit client pour l'API GitHub, utilisé directement depuis le navigateur avec ta clé (token).
// La clé reste dans ce navigateur (localStorage) : elle n'est envoyée qu'à api.github.com.

const enBase64 = (texte) => {
  const octets = new TextEncoder().encode(texte);
  let bin = '';
  for (let i = 0; i < octets.length; i += 0x8000) bin += String.fromCharCode(...octets.subarray(i, i + 0x8000));
  return btoa(bin);
};
const depuisBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export class ErreurGitHub extends Error {
  constructor(message, statut) { super(message); this.statut = statut; }
}

export const creerClient = (cfg) => {
  const racine = (depot) => `/repos/${encodeURIComponent(cfg.proprietaire)}/${encodeURIComponent(depot)}`;

  const api = async (chemin, {methode = 'GET', corps, accept = 'application/vnd.github+json', brut = false} = {}) => {
    const r = await fetch(`https://api.github.com${chemin}`, {
      method: methode,
      cache: 'no-store',
      headers: {
        Accept: accept,
        Authorization: `Bearer ${cfg.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(corps ? {'Content-Type': 'application/json'} : {}),
      },
      body: corps ? JSON.stringify(corps) : undefined,
    });
    if (!r.ok) {
      let detail = '';
      try { detail = (await r.json()).message ?? ''; } catch { /* rien */ }
      const messages = {401: 'Clé GitHub refusée (expirée ou mal copiée).', 403: 'Accès refusé : la clé n\'a pas les bonnes permissions.', 404: 'Introuvable.'};
      throw new ErreurGitHub(`${messages[r.status] ?? `Erreur GitHub ${r.status}`} ${detail}`.trim(), r.status);
    }
    if (brut) return r;
    return r.status === 204 ? null : r.json();
  };

  const chemin = (p) => p.split('/').map(encodeURIComponent).join('/');

  return {
    api,
    utilisateur: () => api('/user'),
    depot: (depot) => api(racine(depot)),

    // Lit un fichier JSON du dépôt. Renvoie {data, sha}, ou null s'il n'existe pas.
    lireJson: async (depot, fichier, ref) => {
      try {
        const r = await api(`${racine(depot)}/contents/${chemin(fichier)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`);
        let texte;
        if (r.content) texte = depuisBase64(r.content);
        else texte = await (await api(`${racine(depot)}/contents/${chemin(fichier)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, {accept: 'application/vnd.github.raw', brut: true})).text();
        return {data: JSON.parse(texte), sha: r.sha};
      } catch (e) {
        if (e.statut === 404) return null;
        throw e;
      }
    },

    // Crée ou remplace un fichier JSON (un commit dans le dépôt)
    ecrireJson: (depot, fichier, data, sha, message) =>
      api(`${racine(depot)}/contents/${chemin(fichier)}`, {
        methode: 'PUT',
        corps: {message, content: enBase64(`${JSON.stringify(data, null, 2)}\n`), ...(sha ? {sha} : {})},
      }),

    // Contenu d'un dossier (ou null si la branche / le dossier n'existe pas)
    liste: async (depot, dossier = '', ref) => {
      try {
        return await api(`${racine(depot)}/contents/${chemin(dossier)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`);
      } catch (e) {
        if (e.statut === 404) return null;
        throw e;
      }
    },

    // Télécharge un fichier (vidéo) en mémoire
    blob: async (depot, fichier, ref) => {
      const r = await api(`${racine(depot)}/contents/${chemin(fichier)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, {accept: 'application/vnd.github.raw', brut: true});
      return r.blob();
    },

    // GitHub Actions
    lancer: (depot, workflow, inputs = {}, ref = 'main') =>
      api(`${racine(depot)}/actions/workflows/${workflow}/dispatches`, {methode: 'POST', corps: {ref, inputs}}),
    executions: async (depot, workflow, n = 10) =>
      (await api(`${racine(depot)}/actions/workflows/${workflow}/runs?per_page=${n}`)).workflow_runs,
    taches: async (depot, idExecution) => (await api(`${racine(depot)}/actions/runs/${idExecution}/jobs`)).jobs,
    artefacts: async (depot, idExecution) => (await api(`${racine(depot)}/actions/runs/${idExecution}/artifacts`)).artifacts,
  };
};
