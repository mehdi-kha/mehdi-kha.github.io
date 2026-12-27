// =============================================================================
//  LE DÉMÉNAGEMENT : de mehdi-kha.github.io/kutcho/ (l'ancienne adresse) à kutcho.web.app (la nouvelle).
// -----------------------------------------------------------------------------
//  Un navigateur range les données par adresse : la nouvelle ne voit rien de ce que l'ancienne a gardé sur l'appareil.
//  L'ancienne ne laisse donc partir la personne que si TOUT est déjà en ligne : chaque version, chaque création, chaque projet.
//  Sinon elle s'ouvre comme avant, envoie ce qui manque, et part ensuite. Au moindre doute, on reste : rien n'est jamais effacé ici.
//  Les réglages et un dessin de plan en cours, qui ne vont pas en ligne, voyagent dans le lien (« #demenagement=… »).
//  Pour ouvrir l'ancienne adresse sans partir : ajouter « ?rester ».
// =============================================================================
import { clean } from './clean.js?v=c18a952a';

const OLD = 'https://mehdi-kha.github.io', NEW = 'https://kutcho.web.app/';
const MAX_LINK = 1_500_000; // Chrome refuse les adresses de plus de 2 Mo
const WAITING = 'sajun-home:maison', TRIED = 'sajun-home:demenagement-essai', FROM_APP = 'sajun-home:vient-de-l-appli';
const DRAFT = 'sajun-home:plan-brouillon';
const SETTINGS = [DRAFT, ...['langue', 'walls', 'snap', 'style', 'seen2', 'claude', 'maisons', 'maisons-attendues'].map(k => 'sajun-home:' + k)];

export const isOld = globalThis.location?.origin === OLD && !/[?&]rester\b/.test(location.search);

// --- Tout est-il en ligne ? ---
// La même empreinte que sync.js (tests/moving.test.mjs vérifie qu'elles ne se séparent pas)
function hash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const print = (type, o) => hash(JSON.stringify(type === 'versions' ? { ...o, updated: 0 } : o, (k, v) =>
  k === 'photo' && typeof v === 'string' && v.startsWith('data:') ? 'photo-' + hash(v) + v.length.toString(36) : v));

/** Les projets de cet appareil qui ont quelque chose de pas encore en ligne : leurs identifiants. [] : on peut partir. */
export function unsent(storage) {
  let index; try { index = JSON.parse(storage.getItem('sajun-home:projets')); } catch { return ['?']; }
  const list = index?.list;
  // des versions d'avant les projets, que projects.js n'a pas encore rangées
  if (storage.getItem('sajun-home:v1') && !list?.some(p => p.key === 'sajun-home:v1')) return ['?'];
  return (list || []).filter(p => {
    const raw = storage.getItem(p.key);
    if (!p.rev && p.plan || p.pending?.length) return true;
    if (!raw) return false;
    let st; try { st = JSON.parse(raw); } catch { return true; }
    if (!Array.isArray(st?.versions)) return true;
    // d'avant les comptes, et jamais modifié : rien à garder (même règle que hasWork dans projects.js)
    if (!p.rev && !p.plan) return st.versions.length > 1 || !!st.customTypes?.length || st.versions.some(v => v.updated - v.created > 50);
    const marks = st.sync || {}, online = (type, o) => { const m = marks[type]?.[o.id]; return m?.rev > 0 && m.hash === print(type, o); };
    return !st.versions.every(v => online('versions', v)) || !(st.customTypes || []).every(c => online('creations', c))
      || Object.values(marks.deleted || {}).some(d => Object.keys(d).length);
  }).map(p => p.id);
}

// --- Le lien ---
const pack = o => encodeURIComponent(JSON.stringify(o));
/** Le lien vers la nouvelle adresse, avec ce qui n'est gardé que sur l'appareil. null : trop gros pour un lien. */
export function link(storage, { home, app } = {}) {
  const kept = {};
  for (const k of SETTINGS) { const v = storage.getItem(k); if (v !== null) kept[k] = v; }
  let known = !!storage.getItem('sajun-home:compte'); // quelqu'un qui utilise déjà Kutcho : on lui explique la nouvelle adresse
  try { known ||= JSON.parse(storage.getItem('sajun-home:projets')).list.length > 0; } catch {}
  const url = `${NEW}#demenagement=${pack({ kept, home, app, known })}`;
  return url.length > MAX_LINK ? null : url;
}
/** Ce que contient un lien reçu : { kept, home, app, known }, null si ce n'en est pas un ou s'il ne vient pas de l'ancienne adresse. */
export function open(hashText, referrer) {
  const text = hashText.match(/^#demenagement=(.+)$/)?.[1];
  if (!text || !(referrer + '/').startsWith(OLD + '/')) return null;
  try {
    const { kept = {}, home, app, known } = JSON.parse(decodeURIComponent(text)), out = {};
    for (const k of SETTINGS) {
      if (typeof kept[k] !== 'string') continue;
      try { out[k] = JSON.stringify(clean(JSON.parse(kept[k]))); } catch { out[k] = clean(kept[k]); } // un mot seul : « fr »
    }
    return { kept: out, home: /^[a-z2-7]+$/.test(home) ? home : undefined, app: app === true, known: known === true };
  } catch { return null; }
}

// --- À l'ancienne adresse ---
const installed = () => navigator.standalone === true || ['standalone', 'fullscreen', 'minimal-ui'].some(m => matchMedia(`(display-mode: ${m})`).matches);
/** Part vers la nouvelle adresse si rien ne peut se perdre. Renvoie true si on part. */
export function leave() {
  if (!isOld) return false;
  try {
    if (unsent(localStorage).length) return false;
    // iPhone : la nouvelle app aura sa propre mémoire, un dessin en cours ne la suivrait pas. On le laisse finir ici.
    if (navigator.standalone === true && localStorage.getItem(DRAFT)) return false;
    const home = location.hash.match(/^#maison=([a-z2-7]+)$/)?.[1] || sessionStorage.getItem(WAITING) || undefined;
    const url = link(localStorage, { home, app: installed() });
    if (!url) return false;
    location.replace(url);
    return true;
  } catch (e) { console.warn('déménagement', e); return false; }
}
/** L'app est ouverte parce qu'il reste des choses à envoyer : partir dès que c'est fait, sans déranger. */
export function watch({ calm, flush, current, open }) {
  if (!isOld) return;
  let wait = 2000; // de plus en plus espacé : relire tout l'appareil a un coût
  const later = () => { setTimeout(look, wait); wait = Math.min(wait * 1.5, 60e3); };
  async function look() {
    if (document.visibilityState !== 'visible' || navigator.onLine === false || !calm()) return later();
    try {
      await flush();
      if (!calm()) return later();
      if (leave()) return;
      // seul le projet ouvert s'envoie : on ouvre les autres, une fois chacun
      const left = unsent(localStorage);
      if (left.includes(current)) return later();
      const tried = JSON.parse(sessionStorage.getItem(TRIED) || '[]'), next = left.find(id => !tried.includes(id));
      if (!next) return later();
      sessionStorage.setItem(TRIED, JSON.stringify([...tried, next]));
      open(next);
    } catch (e) { console.warn('déménagement', e); later(); }
  }
  later();
}

// --- À la nouvelle adresse ---
/** À appeler avant tout le reste : range ce que l'ancienne adresse a transmis, sans rien remplacer. */
export function arrive() {
  if (isOld || !location.hash.startsWith('#demenagement=')) return;
  const got = open(location.hash, document.referrer);
  history.replaceState(history.state, '', location.pathname + location.search + (got?.home ? `#maison=${got.home}` : ''));
  if (!got) return;
  try {
    for (const [k, v] of Object.entries(got.kept)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
    if (got.app || got.known) sessionStorage.setItem(FROM_APP, got.app ? 'appli' : 'site');
  } catch (e) { console.warn('déménagement', e); }
}
/** On arrive de l'ancienne adresse : 'appli' (depuis l'app installée), 'site', ou null. */
export const cameFrom = () => { try { return sessionStorage.getItem(FROM_APP); } catch { return null; } };
