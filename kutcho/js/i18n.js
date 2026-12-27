// =============================================================================
//  LANGUES : l'app s'écrit en français dans le code, et se traduit ici.
// -----------------------------------------------------------------------------
//  Tout texte montré passe par tr. La phrase française sert de clé dans js/en.js :
//    tr('Ajouter')                    → « Add »
//    tr`Version « ${nom} » créée`     → clé « Version « {0} » créée », traduite par « Version “{0}” created »
//    tr('Bureau§pièce')               → un mot qui a deux traductions : après §, le sens, jamais affiché
//  Ce que la personne a écrit (noms de projets, de pièces, de versions) ne se traduit jamais, et rien de traduit
//  ne doit servir à reconnaître une donnée : les clés du catalogue et les identifiants restent les mêmes partout.
//  Test : `node tests/langues.test.mjs` signale une phrase sans traduction.
// =============================================================================
const KEY = 'sajun-home:langue';
export const LANGS = { fr: 'Français', en: 'English' };

// La langue choisie dans les réglages, sinon celle de l'appareil : français s'il parle français, anglais sinon.
export function pickLang(saved, spoken = []) {
  return LANGS[saved] ? saved : !spoken.length || /^fr\b/i.test(spoken[0]) ? 'fr' : 'en';
}
function find() {
  if (typeof document === 'undefined') return 'fr'; // les tests et le connecteur Claude
  let saved = null; try { saved = localStorage.getItem(KEY); } catch {}
  return pickLang(saved, navigator.languages?.length ? navigator.languages : [navigator.language].filter(Boolean));
}
export const lang = find();
export const LOCALE = lang === 'fr' ? 'fr-FR' : 'en-GB';

let words = {};
export const setWords = w => { words = w; };
/** À attendre avant de charger le reste de l'app (js/start.js). Sans le fichier, l'app s'ouvre quand même, en français. */
export const ready = lang === 'fr' ? Promise.resolve() : import('./en.js?v=c18a952a').then(m => setWords(m.default)).catch(e => console.warn('langue', e));

/** La phrase française dans la langue de l'app. S'utilise comme une fonction ou devant un texte entre accents graves. */
export function tr(text, ...values) {
  const key = typeof text === 'string' ? text : text.reduce((all, s, i) => `${all}{${i - 1}}${s}`), found = words[key] ?? key.replace(/§.*/, '');
  return values.length ? found.replace(/\{(\d)\}/g, (m, i) => values[i]) : found;
}
/** Un nombre déjà écrit avec un point, avec la virgule du français. */
export const decimal = s => lang === 'fr' ? s.replace('.', ',') : s;

/** Change de langue : la page se recharge, le travail en cours est enregistré avant par l'app. */
export function setLang(l) {
  if (l === lang || !LANGS[l]) return;
  try { localStorage.setItem(KEY, l); } catch {}
  location.reload();
}
/** Traduit les textes écrits dans index.html. */
export function translatePage(root = document.documentElement) {
  root.lang = lang;
  if (lang === 'fr') return;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) { const s = n.data.trim(); if (words[s]) n.data = n.data.replace(s, words[s]); }
  for (const a of ['aria-label', 'title']) for (const el of root.querySelectorAll(`[${a}]`)) el.setAttribute(a, tr(el.getAttribute(a)));
}
