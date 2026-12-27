// Les projets : un projet = un plan d'appartement + ses versions, seul ou partagé avec d'autres comptes.
//
// Sur l'appareil :
//   sajun-home:projets  = { currentId, list: [projet] }
//   projet.key          = clé localStorage des versions du projet (« sajun-home:v1 » pour le tout premier :
//                         ce sont les données d'avant les projets, ne jamais déplacer ni renommer cette clé)
//   projet.plan         = le plan (format : voir apartment.js). null = projet d'avant les comptes, dont le plan
//                         était fourni avec l'app : il est maintenant en ligne, dans le compte à qui il appartient
//   projet.compte       = compte qui a créé un projet pas encore en ligne
//   projet.rev          = dernière révision connue en ligne (0 : seulement sur cet appareil)
//   projet.pending      = champs modifiés ici et pas encore envoyés (nom, plan)
//   sajun-home:compte   = adresse du compte connecté ; sans elle, rien ne s'ouvre
// En ligne : projets/{id} = { nom, plan (JSON), proprietaire, membres, rev, deleted?, vide? }
//   deleted : projet supprimé. Il ne reste que cette trace, sans nom ni plan, pour que les autres appareils le retirent ;
//             son contenu est effacé juste après (vide : c'est fait), et la trace au bout de 30 jours.
//   Un projet absent en ligne n'est jamais pris pour un projet supprimé : l'appareil garde sa copie.
//
// Ouvrir un projet recharge la page : PLAN et storeKey ne changent pas pendant une session.
// Si aucun projet ne peut s'ouvrir avec ce compte, PLAN est indéfini et l'accueil s'affiche (welcome.js).
import { clean, isSafeId } from './clean.js?v=c18a952a';
import { icon } from './icons.js?v=c18a952a';
import { tr } from './i18n.js?v=c18a952a';
import { dropPhotos } from './local-photos.js?v=c18a952a';
import { backoff, errorStatus, isOffline, isQuota } from './retry.js?v=c18a952a';

// Format des données : à augmenter quand il change, avec une étape dans migrate() (main.js)
export const SCHEMA = 2;
const INDEX = 'sajun-home:projets', FIRST_KEY = 'sajun-home:v1', ACCOUNT = 'sajun-home:compte', FIRST_NAME = tr('Mon appartement');
export const newId = () => [...crypto.getRandomValues(new Uint8Array(10))].map(b => b.toString(16).padStart(2, '0')).join('');

export let account = localStorage.getItem(ACCOUNT);
export function setAccount(mail) {
  account = mail;
  if (mail) localStorage.setItem(ACCOUNT, mail); else localStorage.removeItem(ACCOUNT);
}

function read() {
  let x = null;
  try {
    x = JSON.parse(localStorage.getItem(INDEX));
    if (x && Array.isArray(x.list)) return x;
  } catch {}
  // un appareil utilisé avant les projets : ses versions forment le premier
  const list = localStorage.getItem(FIRST_KEY) ? [{ id: newId(), nom: FIRST_NAME, plan: null, key: FIRST_KEY, rev: 0 }] : [];
  return { currentId: list[0]?.id, list, trash: x?.trash };
}
const write = x => localStorage.setItem(INDEX, JSON.stringify(x));
// Relit toujours avant d'écrire : un autre onglet a pu ajouter un projet.
function mutate(fn) { const x = read(); const r = fn(x); write(x); return r; }

const initial = read();
for (const k of initial.trash || []) if (!initial.list.some(p => p.key === k)) dropStore(k);
export const isMine = p => p.rev ? !!p.membres?.includes(account) : !p.compte || p.compte === account;
const openable = p => !!account && !!p.plan && isMine(p);
const opened = initial.list.find(p => p.id === initial.currentId && openable(p)) || initial.list.find(openable);
if (opened) initial.currentId = opened.id;
delete initial.trash; write(initial);
export const currentId = opened?.id;
export const storeKey = opened?.key;
export const PLAN = clean(opened?.plan);
export const allProjects = () => read().list;
export const project = id => read().list.find(p => p.id === id);
export const current = () => project(currentId) || opened;
// Des versions d'avant les comptes attendent sur cet appareil le compte à qui elles appartiennent
export const hasOrphans = () => allProjects().some(p => !p.plan && hasWork(p));
function hasWork(p) {
  try {
    const { versions, customTypes } = JSON.parse(localStorage.getItem(p.key));
    return versions.length > 1 || !!customTypes?.length || versions.some(v => v.updated - v.created > 50);
  } catch { return !!localStorage.getItem(p.key); } // illisible : on le signale plutôt que de l'ignorer
}

export function openProject(id) {
  mutate(x => { x.currentId = id; });
  location.reload();
}
export function createProject({ name, plan }) {
  const id = newId();
  mutate(x => x.list.push({ id, nom: name, plan, key: `sajun-home:p:${id}`, rev: 0, compte: account }));
  return id;
}
// Si le plan du projet ouvert change, il faut recharger la page ensuite (openProject).
export function updateProject(id, { name, plan }) {
  mutate(x => {
    const p = x.list.find(q => q.id === id); if (!p) return;
    p.pending ||= [];
    for (const [k, v] of [['nom', name], ['plan', plan]]) if (v !== undefined) { p[k] = v; if (!p.pending.includes(k)) p.pending.push(k); }
  });
}
// Retire un projet de l'appareil, avec ses versions et ses photos.
export async function forgetProject(id) {
  const p = project(id); if (!p) return;
  mutate(x => {
    x.list = x.list.filter(q => q.id !== id);
    if (x.currentId === id) x.currentId = x.list[0]?.id;
    if (id === currentId) (x.trash ||= []).push(p.key); // encore ouvert : effacé au prochain chargement
  });
  if (id !== currentId) dropStore(p.key);
  await dropPhotos(id);
}
function dropStore(key) {
  const backup = backupKey(key);
  for (const k of Object.keys(localStorage)) if (k === key || k === backup || k.startsWith(`${backup}-`)) localStorage.removeItem(k);
}
// Après la suppression du compte : retire de l'appareil tout ce qui était à lui. Les projets d'un autre compte restent.
export async function forgetAccount() {
  const mine = allProjects().filter(p => p.rev ? p.membres?.includes(account) || p.proprietaire === account : p.compte === account);
  await Promise.all(mine.map(p => forgetProject(p.id)));
  const alone = !allProjects().length;
  for (const k of Object.keys(localStorage)) {
    if (LEFTOVERS.includes(k) || alone && k.startsWith('sajun-home:illisible-')) localStorage.removeItem(k);
  }
  setAccount(null);
}
// Le plan en cours de dessin et les maisons préparées avec Claude (plan-editor.js, from-claude.js)
const LEFTOVERS = ['plan-brouillon', 'maisons', 'maison-envoyee', 'maisons-attendues', 'claude'].map(k => `sajun-home:${k}`);
export function backupKey(key = storeKey) { return key === FIRST_KEY ? 'sajun-home:backup' : `${key}:backup`; }

// app : { schema, isBusy(), leave(id), changed(), status(s), ready() }
//   ready()  : le projet ouvert est en ligne, on peut synchroniser ses versions
//   leave(id): ouvrir un autre projet (celui-ci n'existe plus, ou l'accueil en a trouvé un)
const KEEP_TRACE = 30 * 24 * 3600e3, SILENCE = 15000;
export function createProjectSync(app, cloud, { retry = 15000 } = {}) {
  let session = 0, unsub = null, remote = null, running = false, again = false, timer = null, email = null, isReady = false;
  let paused = false, leaving = false, sweeping = false; // paused : limite de la base atteinte ; leaving : compte en cours de suppression
  const pause = backoff(retry);
  const access = p => !isMine(p) ? 'other' : !p.rev ? 'local' : remote && !remote.has(p.id) ? 'lost' : 'ok';

  function apply(p, doc) {
    let planChanged = false;
    if (!p.pending?.includes('nom')) p.nom = doc.nom;
    if (!p.pending?.includes('plan')) {
      const before = JSON.stringify(p.plan ?? null);
      if ((doc.plan ?? 'null') !== before) { p.plan = clean(JSON.parse(doc.plan ?? 'null')); planChanged = true; }
    }
    Object.assign(p, { membres: doc.membres, proprietaire: doc.proprietaire, rev: doc.rev });
    return planChanged;
  }
  // Un projet partagé par quelqu'un d'autre n'arrive sur l'appareil qu'une fois accepté
  const mayArrive = (id, doc) => isSafeId(id) && doc.proprietaire === email;
  const invited = (id, doc) => isSafeId(id) && !doc.deleted && doc.proprietaire !== email && doc.membres.includes(email) && (doc.schema || 1) <= app.schema && !project(id);
  // Les projets d'avant les comptes n'ont pas leur plan : il arrive avec le projet en ligne marqué `integre`.
  // Chez sa propriétaire, les versions de l'appareil rejoignent ce projet ; ailleurs elles restent à part.
  function adoptOrphans() {
    if (allProjects().every(p => p.plan)) return;
    mutate(x => {
      const home = x.list.find(p => p.plan?.integre && access(p) === 'ok');
      if (!home) return;
      const { integre, ...plan } = home.plan;
      for (const p of x.list.filter(p => !p.plan)) {
        if (p.rev) {
          if (access(p) === 'ok') { p.plan = plan; p.pending = [...new Set([...p.pending || [], 'plan'])]; }
        } else if (home.proprietaire === email && home.id !== currentId && !localStorage.getItem(home.key)) {
          home.key = p.key; // la clé ne change pas : les versions restent où elles sont
          if (p.nom !== FIRST_NAME) { home.nom = p.nom; home.pending = [...new Set([...home.pending || [], 'nom'])]; }
          x.list = x.list.filter(q => q !== p);
        } else if (hasWork(p)) Object.assign(p, { plan, compte: email, nom: tr`${home.nom} (cet appareil)` });
      }
    });
  }
  async function pass(mine) {
    const stop = () => mine !== session;
    // 1. ce qui arrive
    let reload = false;
    const removed = [];
    mutate(x => {
      for (const [id, doc] of remote) {
        const p = x.list.find(q => q.id === id);
        if (doc.deleted) { if (p) removed.push(id); continue; }
        if ((doc.schema || 1) > app.schema) continue;
        if (!p) { if (!mayArrive(id, doc)) continue; const n = { id, key: `sajun-home:p:${id}`, plan: null }; apply(n, doc); x.list.push(n); }
        else if (p.rev !== doc.rev && apply(p, doc) && id === currentId) reload = true;
      }
    });
    for (const id of removed) if (id !== currentId) await forgetProject(id);
    if (stop()) return;
    app.changed();
    if (removed.includes(currentId)) { await forgetProject(currentId); return app.leave(); }
    adoptOrphans();
    const here = current();
    if (!here) { // accueil
      const p = allProjects().find(openable);
      return p ? app.leave(p.id) : app.status('empty');
    }
    if (reload) return app.leave(currentId);
    // 2. ce qui part : le projet ouvert s'il n'est pas encore en ligne, et les changements de nom ou de plan
    if (!here.rev) {
      const fields = { nom: here.nom, plan: JSON.stringify(here.plan ?? null), proprietaire: email, membres: [email], schema: app.schema };
      const r = await cloud.pushProject(here.id, 0, fields);
      if (stop()) return;
      if (r.current) remote.set(here.id, r.current);
      mutate(x => { const p = x.list.find(q => q.id === here.id); if (p) { delete p.pending; apply(p, r.current); } });
      if (JSON.stringify([here.nom, here.plan]) !== JSON.stringify([project(here.id)?.nom, project(here.id)?.plan])) again = true;
    }
    for (const p of allProjects()) if (p.rev && p.pending?.length && access(p) === 'ok') {
      const sent = p.pending, vals = { nom: p.nom, plan: JSON.stringify(p.plan ?? null) };
      await change(p.id, doc => ({ ...doc, schema: app.schema, ...Object.fromEntries(sent.map(k => [k, vals[k]])) }), mine);
      if (stop()) return;
      mutate(x => { // un champ encore modifié pendant l'envoi reste à envoyer
        const q = x.list.find(q => q.id === p.id); if (!q) return;
        q.pending = q.pending.filter(k => (k === 'nom' ? q.nom : JSON.stringify(q.plan ?? null)) !== vals[k]);
        if (q.pending.length) again = true; else delete q.pending;
      });
    }
    app.changed();
    const a = access(current());
    if (a === 'ok') { if (!isReady) { isReady = true; app.ready(); } }
    else app.status(a === 'lost' ? 'lost' : 'other');
  }
  // Modifie le document d'un projet, en repartant de sa dernière révision si quelqu'un l'a changé entre-temps
  async function change(id, fn, mine = session) {
    for (let i = 0; i < 5; i++) {
      const doc = remote?.get(id); if (!doc) throw new Error('projet absent');
      const r = await cloud.pushProject(id, doc.rev, fn(doc));
      if (mine !== session) return;
      if (r.current) remote.set(id, r.current); else remote.delete(id);
      if (r.ok) { mutate(x => { const p = x.list.find(q => q.id === id); if (p && !r.current.deleted) apply(p, r.current); }); app.changed(); return; }
    }
    throw new Error('trop de modifications en même temps');
  }
  // Ce qui reste en ligne d'un projet supprimé : une trace vide
  const trace = (d, more) => ({ deleted: true, nom: '', plan: null, proprietaire: d.proprietaire, membres: d.membres, schema: d.schema || app.schema, ...more });
  async function erase(id, mine, more) {
    const doc = remote.get(id);
    if (!doc.deleted || doc.nom || doc.plan || more) await change(id, d => trace(d, more), mine);
    if (mine !== session) return;
    await cloud.emptyProject(id);
    if (mine === session) await change(id, d => trace(d, { ...more, vide: true }), mine);
  }
  // Efface le contenu des projets supprimés, même si l'app a été fermée au milieu ou si c'est une ancienne version
  // de l'app qui les a supprimés. En cas de souci, on recommencera à la prochaine ouverture.
  async function sweep(mine) {
    if (sweeping) return;
    sweeping = true;
    try {
      for (const [id, doc] of [...remote]) {
        if (!doc.deleted || doc.proprietaire !== email) continue;
        if (!doc.vide || doc.nom || doc.plan) await erase(id, mine);
        else if (doc.at?.toMillis?.() < Date.now() - KEEP_TRACE) await cloud.dropProject(id);
        if (mine !== session) break;
      }
      sweeping = false;
    } catch (e) { console.warn('effacement', e); }
  }
  function run() {
    clearTimeout(timer); timer = null;
    if (!remote || leaving) return;
    if (app.isBusy()) return schedule(); // atelier ou éditeur de plan ouvert : une passe peut recharger la page
    if (running) { again = true; return; }
    const mine = session;
    running = true; again = false; paused = false;
    pass(mine).then(() => { if (mine === session) { pause.reset(); sweep(mine); } }, e => {
      if (mine !== session) return;
      console.warn('projets', e); isReady = false; // le prochain succès relancera la synchro des versions
      app.status(errorStatus(e));
      schedule(pause.next()); paused = isQuota(e);
    }).finally(() => { if (mine !== session) return; running = false; if (again) schedule(50); });
  }
  function schedule(ms = 800) { clearTimeout(timer); timer = setTimeout(run, ms); }
  function stop() {
    session++; clearTimeout(timer); timer = null; unsub?.(); unsub = null; remote = null; running = again = isReady = false;
  }
  function start(mail) {
    if (leaving) return;
    stop(); email = mail; sweeping = paused = false;
    const mine = session;
    app.status(isOffline() ? 'offline' : 'syncing');
    // sans réponse, la base ne dit pas toujours pourquoi : ne pas laisser croire que tout avance
    setTimeout(() => { if (mine === session && !remote) app.status(isOffline() ? 'offline' : 'error'); }, SILENCE);
    const fail = e => {
      if (mine !== session) return;
      console.warn('projets', e); app.status(errorStatus(e));
      setTimeout(() => { if (mine === session) start(mail); }, pause.next());
    };
    cloud.listenProjects(email, docs => {
      if (mine !== session) return;
      for (const [id, d] of remote || []) if (docs.has(id) && docs.get(id).rev < d.rev) docs.set(id, d);
      remote = docs; run();
    }, fail).then(u => { if (mine === session) unsub = u; else u(); }, fail);
  }
  return {
    start, stop, access, localChange: () => { if (remote && !paused) schedule(); },
    invitations: () => [...remote || []].filter(([id, doc]) => invited(id, doc)).map(([id, doc]) => ({ id, nom: String(doc.nom), proprietaire: String(doc.proprietaire) })),
    async accept(id) {
      const doc = remote?.get(id); if (!doc || !invited(id, doc)) throw new Error('partage absent');
      mutate(x => { const p = { id, key: `sajun-home:p:${id}`, plan: null }; apply(p, doc); x.list.push(p); });
      await app.leave(id);
    },
    async refuse(id) {
      await change(id, d => ({ ...d, membres: d.membres.filter(m => m !== email) }));
      remote?.delete(id); schedule(0);
    },
    isOwner: p => !p.rev || p.proprietaire === email,
    invite: (id, mail) => change(id, d => ({ ...d, membres: [...new Set([...d.membres, mail])] })),
    removeMember: (id, mail) => change(id, d => ({ ...d, membres: d.membres.filter(m => m !== mail) })),
    // quitter : on n'aura plus le droit de lire le document, la réponse peut donc être refusée après coup
    async remove(id) {
      const p = project(id);
      if (p.rev && access(p) === 'ok') await change(id, d => p.proprietaire === email ? trace(d) : { ...d, membres: d.membres.filter(m => m !== email) });
      await forgetProject(id);
      if (id === currentId) app.leave(); // le contenu en ligne s'effacera au prochain chargement (sweep)
      else { app.changed(); if (remote) schedule(0); }
    },
    // Efface en ligne tout ce qui est au compte, juste avant de supprimer le compte. Peut être relancé si ça s'arrête au milieu.
    async removeAccount() {
      const mail = email;
      stop(); leaving = true;
      const mine = session;
      try {
        remote = await cloud.fetchProjects(mail);
        for (const [id, doc] of [...remote]) {
          if (doc.proprietaire !== mail) { await change(id, d => ({ ...d, membres: d.membres.filter(m => m !== mail) }), mine); continue; }
          // les autres membres perdent l'accès avant l'effacement : leur téléphone garde sa copie
          await erase(id, mine, { membres: [mail] });
          await cloud.dropProject(id);
        }
      } catch (e) { leaving = false; start(mail); throw e; }
    },
    resume(mail) { leaving = false; start(mail); }, // le compte n'a finalement pas pu être supprimé
  };
}

// --- Les projets que d'autres veulent partager : rien ne s'ouvre sans accord ---
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const invitationsHtml = list => list.map(p => `<div class="invite" data-invite="${esc(p.id)}"><div class="invite-head"><span class="invite-icon">${icon('people')}</span><h3>${tr`Projet partagé`}</h3></div>
  <p><b>${esc(p.proprietaire)}</b> ${tr`veut partager « ${esc(p.nom)} » avec toi.`}</p><p class="hint">${tr`Accepte seulement si tu connais cette personne.`}</p>
  <div class="ends"><button class="btn" data-answer="refuse">${tr`Refuser`}</button><button class="btn primary" data-answer="accept">${tr`Accepter`}</button></div></div>`).join('');
export function bindInvitations(el, sync, say) {
  el.querySelectorAll('[data-answer]').forEach(b => b.onclick = async () => {
    const box = b.closest('[data-invite]'), btns = box.querySelectorAll('button');
    btns.forEach(x => { x.disabled = true; });
    try { await sync[b.dataset.answer](box.dataset.invite); }
    catch (e) { console.warn('partage', e); say(tr('Impossible pour le moment, vérifie ta connexion')); btns.forEach(x => { x.disabled = false; }); }
  });
}
