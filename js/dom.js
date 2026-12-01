// Mini-outil pour fabriquer l'interface. Les textes sont toujours insérés comme du texte (jamais comme du HTML) :
// un titre RSS piégé ne peut donc pas exécuter de code dans l'app.
export const h = (tag, attrs = {}, ...enfants) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v; // textarea et champs : le contenu doit être posé par la propriété, pas l'attribut
    else if (k === 'href') el.setAttribute('href', /^(https?:|blob:|#)/.test(String(v)) ? v : '#');
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const e of enfants.flat(Infinity)) {
    if (e == null || e === false) continue;
    el.append(e instanceof Node ? e : document.createTextNode(String(e)));
  }
  return el;
};

export const vider = (el, ...enfants) => { el.replaceChildren(...enfants.flat(Infinity).filter((e) => e != null && e !== false)); return el; };

let minuterieToast;
export const toast = (message, type = 'info') => {
  let el = document.getElementById('toast');
  if (!el) { el = h('div', {id: 'toast'}); document.body.append(el); }
  el.className = `toast ${type} visible`;
  el.textContent = message;
  clearTimeout(minuterieToast);
  minuterieToast = setTimeout(() => el.classList.remove('visible'), type === 'erreur' ? 7000 : 3500);
};

export const dateFr = (iso, avecHeure = false) => {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return d.toLocaleString('fr-FR', avecHeure
    ? {weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC'}
    : {weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC'});
};

export const depuis = (iso) => {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `il y a ${s} s`;
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return `il y a ${Math.round(s / 86400)} j`;
};

export const taille = (octets) => (octets > 1e6 ? `${(octets / 1e6).toFixed(1)} Mo` : `${Math.round(octets / 1e3)} Ko`);
