// Accueil : connexion obligatoire avec un compte Google, puis premier projet.
// Dès qu'un projet peut s'ouvrir avec ce compte (le sien, ou un projet partagé qu'on accepte), la page se recharge dessus.
import * as projects from './projects.js?v=c18a952a';
import * as cloud from './cloud.js?v=c18a952a';
import * as install from './install.js?v=c18a952a';
import { openPlanEditor } from './plan-editor.js?v=c18a952a';
import { hasClaude, openClaude, openWaiting, isWaiting, catchLink, watchHomes } from './from-claude.js?v=c18a952a';
import { deleteHtml, bindDelete, isDeleting } from './delete-account.js?v=c18a952a';
import { tr } from './i18n.js?v=c18a952a';
import { isOld, cameFrom } from './moving.js?v=c18a952a';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const el = document.createElement('main');
el.className = 'welcome';
document.body.append(el);
let user = null, problem = '';

function show(html, actions = {}) {
  el.innerHTML = `<div class="welcome-card"><img src="icon.svg" alt="" width="72" height="72"><h1>Kutcho</h1>${html}
    <p class="welcome-problem" role="alert">${esc(problem)}</p>
    <p class="welcome-legal"><a href="${tr('mentions-legales.html')}" target="_blank" rel="noopener">${tr`Mentions légales et confidentialité`}</a></p></div>`;
  const inst = el.querySelector('.welcome-install'); if (inst) install.offer(inst);
  for (const [k, fn] of Object.entries(actions)) el.querySelector(`[data-w=${k}]`).onclick = fn;
}
function setProblem(msg) { problem = msg; const p = el.querySelector('.welcome-problem'); if (p) p.textContent = msg; }
const wait = msg => show(`<p>${msg}</p>`);

const INSTALL = `<div class="welcome-install" hidden><button class="btn block" data-install>${tr`Installer l'appli`}</button></div>`;
// L'ancienne adresse ne s'ouvre encore que s'il y reste du travail à envoyer (moving.js)
const MOVE = isOld ? `<p class="welcome-note">${tr`Kutcho change d'adresse. Connecte-toi une dernière fois ici : tes projets partent en ligne, puis la nouvelle adresse s'ouvre toute seule.`}</p>`
  : cameFrom() === 'appli' ? `<p class="welcome-note">${tr`Kutcho a une nouvelle appli. Installe-la, puis connecte-toi dedans avec le même compte Google : tes projets reviennent tout seuls. Tu pourras ensuite supprimer l'ancienne.`}</p>`
  : cameFrom() ? `<p class="welcome-note">${tr`Kutcho a une nouvelle adresse : kutcho.web.app. Connecte-toi avec le même compte Google, tes projets reviennent tout seuls.`}</p>` : '';
const kept = () => projects.allProjects().length ? `<p class="hint">${tr`Ce qui est déjà enregistré sur cet appareil est conservé.`}</p>` : '';
function showSignIn() {
  show(`<p>${isWaiting() ? tr('Ta maison préparée avec Claude est prête. Connecte-toi pour l\'ouvrir.') + (install.inIosBrowser() ? ' ' + tr('Tu as commencé depuis l\'appli Kutcho ? Rouvre-la plutôt : ta maison t\'y attend.') : '') : tr('Dessine le plan de ton appartement ou de ta maison et imagine son aménagement en 3D.')}</p>
    ${MOVE}<button class="btn block primary" data-w="in">${tr`Se connecter avec Google`}</button>${isWaiting() ? '' : INSTALL}
    <p class="hint">${tr`Ton compte garde tes projets et te les redonne sur tous tes appareils.`}</p>
    <p class="hint">${tr`En te connectant, tu acceptes les conditions d'utilisation et que tes projets, avec tes plans et tes photos, soient enregistrés en ligne.`} <a href="${tr('mentions-legales.html')}#conditions" target="_blank" rel="noopener">${tr`Les lire`}</a></p>${kept()}`, { in: signIn });
}
function signIn() {
  setProblem('');
  cloud.signIn().catch(e => {
    console.warn('connexion', e);
    if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(e.code)) return;
    setProblem(e.code === 'auth/popup-blocked' ? tr('La fenêtre Google a été bloquée. Réessaie, ou autorise les pop-ups pour ce site.')
      : e.code === 'auth/network-request-failed' ? tr('Pas de connexion internet.')
      : tr`Connexion impossible (${e.code || tr('erreur')}).`);
  });
}
const signOut = () => cloud.signOut().catch(() => setProblem(tr('Déconnexion impossible, réessaie.')));

function showDelete() {
  setProblem(''); show(deleteHtml(user.email));
  bindDelete(el, projectSync, { cancel: showEmpty });
}
function showEmpty() {
  show(`<p>${tr`Bienvenue ${esc(user.name)}. Commence par dessiner ton appartement ou ta maison, à partir d'une photo du plan ou de ses mesures.`}</p>
    ${projects.invitationsHtml(projectSync.invitations())}
    <button class="btn block primary" data-w="new">${tr`Créer mon projet`}</button>
    ${hasClaude ? `<button class="btn block" data-w="claude">${tr`Le créer avec Claude`}</button>` : ''}
    ${projects.hasOrphans() ? `<p class="welcome-note">${tr`Un aménagement fait avant les comptes est gardé sur cet appareil. Il s'ouvrira avec le compte Google à qui il appartient.`}</p>` : ''}
    <p class="hint">${tr`Quelqu'un partage son projet avec toi ? Donne-lui l'adresse ${esc(user.email)} : tu pourras l'ouvrir ici.`}</p>
    <button class="btn block" data-w="out">${tr`Changer de compte`}</button>
    <button class="btn block danger" data-w="delete">${tr`Supprimer mon compte`}</button>`, {
    new: () => openPlanEditor({ toast: setProblem, onSave(plan, name) { const id = projects.createProject({ name, plan }); sessionStorage.setItem('sajun-home:nouveau', id); projects.openProject(id); } }),
    ...(hasClaude ? { claude: () => openClaude() } : {}),
    out: signOut,
    delete: showDelete,
  });
  projects.bindInvitations(el, projectSync, setProblem);
  openHome(); watchHomes(host);
}
const host = { create: (plan, name) => projects.openProject(projects.createProject({ name, plan })) }, openHome = () => openWaiting(host);
addEventListener('hashchange', () => { if (catchLink()) location.reload(); }); // un dessin en cours est gardé en brouillon

const projectSync = projects.createProjectSync({
  schema: projects.SCHEMA,
  isBusy: () => !!document.querySelector('.pe'), // ne pas recharger pendant qu'on dessine
  changed() {}, ready() {},
  leave: id => id ? projects.openProject(id) : location.reload(),
  status(s) {
    if (el.querySelector('[data-delete]')) return; // la page de suppression reste affichée
    if (s === 'empty') { problem = ''; return showEmpty(); }
    if (s === 'syncing') return wait(tr('On ouvre tes projets…'));
    setProblem(s === 'quota' ? tr('Kutcho a atteint sa limite du jour. Tes projets sont conservés, réessaie plus tard.') : s === 'offline' ? tr('Pas de connexion internet. Nouvel essai dès qu\'elle revient.') : tr('Tes projets ne répondent pas. Nouvel essai dans quelques secondes.'));
  },
}, cloud);

let starting = false, started = false;
async function start() {
  if (starting || started) return;
  starting = true;
  try {
    await cloud.watchUser(u => {
      if (isDeleting) return;
      projectSync.stop();
      user = u; problem = '';
      projects.setAccount(u?.email);
      if (u) projectSync.start(u.email); else showSignIn();
    });
    started = true;
  } catch (e) {
    console.warn('connexion', e);
    setProblem(tr('Impossible de charger la connexion. Vérifie ta connexion internet, nouvel essai dans quelques secondes.'));
    setTimeout(start, 10000);
  }
  starting = false;
}
addEventListener('online', () => { if (isDeleting) return; if (user) projectSync.start(user.email); else start(); });
wait(tr('Un instant…'));
start();
