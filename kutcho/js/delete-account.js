// Supprimer son compte : la même demande depuis les réglages (main.js) et depuis l'accueil (welcome.js).
import * as cloud from './cloud.js?v=c18a952a';
import * as projects from './projects.js?v=c18a952a';
import { isOffline, isQuota } from './retry.js?v=c18a952a';
import { tr } from './i18n.js?v=c18a952a';

/** Vrai pendant la suppression : la déconnexion qui suit ne doit pas recharger la page avant la fin du ménage. */
export let isDeleting = false;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const deleteHtml = mail => `<p>${tr`Tes projets, tes versions, tes photos et ton compte ${`<b>${esc(mail)}</b>`} seront effacés pour de bon, en ligne et sur ce téléphone.`}</p>
  <p class="hint">${tr`Un projet que tu as partagé ne sera plus enregistré en ligne pour les autres personnes. Leur téléphone garde sa copie. Un projet que quelqu'un partage avec toi reste chez cette personne.`}</p>
  <p class="hint">${tr`Si tu utilises Kutcho sur un autre appareil, une copie peut y rester : efface aussi l'appli dessus.`}</p>
  <p class="hint">${tr`Google te demande de choisir ton compte pour confirmer. Ton compte Google, lui, n'est pas touché.`}</p>
  <button class="btn block danger" data-delete>${tr`Supprimer mon compte`}</button>
  <button class="btn block" data-keep>${tr`Garder mon compte`}</button>
  <p class="hint" data-delete-state role="alert"></p>`;

// stop() : arrêter d'enregistrer ce qui est à l'écran ; cancel() : on garde le compte ; failed() : reprendre après un échec
export function bindDelete(el, sync, { stop = () => {}, cancel, failed = () => {} }) {
  const mail = projects.account, go = el.querySelector('[data-delete]'), keep = el.querySelector('[data-keep]'), say = t => { el.querySelector('[data-delete-state]').textContent = t; };
  keep.onclick = cancel;
  go.onclick = async () => {
    go.disabled = keep.disabled = true; say('');
    try { await cloud.confirmUser(); } // tout de suite : Safari bloque la fenêtre Google après la moindre attente
    catch (e) { console.warn('compte', e); go.disabled = keep.disabled = false; return say(whyNot(e)); }
    say(tr('Suppression en cours, garde Kutcho ouvert…'));
    isDeleting = true; stop();
    let emptied = false;
    try {
      await sync.removeAccount(); emptied = true;
      await cloud.deleteUser();
      await projects.forgetAccount();
      location.reload();
    } catch (e) {
      console.warn('compte', e); isDeleting = false;
      if (emptied) sync.resume(mail);
      failed(); go.disabled = keep.disabled = false;
      say(isQuota(e) ? tr('La limite du jour est atteinte. Réessaie demain : la suppression reprendra où elle s\'est arrêtée.')
        : tr('La suppression n\'est pas terminée. Vérifie ta connexion et réessaie : elle reprendra où elle s\'est arrêtée.'));
    }
  };
}
function whyNot(e) {
  if (['auth/popup-closed-by-user', 'auth/cancelled-popup-request', 'auth/user-cancelled'].includes(e.code)) return tr('Rien n\'a été supprimé.');
  if (e.code === 'auth/popup-blocked') return tr('La fenêtre Google a été bloquée. Réessaie, ou autorise les pop-ups pour ce site.');
  if (e.code === 'auth/user-mismatch') return tr('Ce n\'est pas le même compte Google. Rien n\'a été supprimé.');
  return isOffline() || e.code === 'auth/network-request-failed' ? tr('Pas de connexion internet.') : tr`Connexion impossible (${e.code || tr('erreur')}).`;
}
