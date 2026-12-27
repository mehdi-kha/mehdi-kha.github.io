// Connexion avec un compte Google et accès à la base en ligne (Firebase).
// La bibliothèque est chargée à part, pour ne pas ralentir l'ouverture de l'app.
import { FIREBASE_CONFIG } from './firebase-config.js?v=c18a952a';
import { lang } from './i18n.js?v=c18a952a';

const config = () => window.__firebaseTest?.config || FIREBASE_CONFIG;

let loading = null;
function load() {
  return loading ||= (async () => {
    const [{ initializeApp }, A, F] = await Promise.all([
      import('../vendor/firebase/firebase-app.js'),
      import('../vendor/firebase/firebase-auth.js'),
      import('../vendor/firebase/firebase-firestore.js'),
    ]);
    const app = initializeApp(config());
    const auth = A.getAuth(app), db = F.getFirestore(app);
    auth.languageCode = lang;
    const test = window.__firebaseTest;
    if (test) {
      A.connectAuthEmulator(auth, test.auth, { disableWarnings: true });
      F.connectFirestoreEmulator(db, ...test.firestore);
    }
    await auth.authStateReady();
    return { A, F, auth, db };
  })().catch(e => { loading = null; throw e; });
}

// À attendre avant d'afficher le bouton : Safari bloque la fenêtre Google si elle s'ouvre après un chargement.
export async function watchUser(cb) {
  const { A, auth } = await load();
  return A.onAuthStateChanged(auth, u => cb(u && { name: u.displayName || u.email, email: (u.email || '').toLowerCase() }));
}
export async function signIn() {
  const { A, auth } = await load();
  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await A.signInWithPopup(auth, provider);
}
// Redemande le compte avant de le supprimer : Google l'exige, et cela évite une suppression par erreur.
// À appeler directement au toucher du bouton (Safari bloque la fenêtre sinon).
export async function confirmUser() {
  const { A, auth } = await load();
  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ login_hint: auth.currentUser.email });
  await A.reauthenticateWithPopup(auth.currentUser, provider);
}
export async function deleteUser() {
  const { A, auth } = await load();
  await A.deleteUser(auth.currentUser);
}
export async function signOut() {
  const { A, auth } = await load();
  await A.signOut(auth);
}

// Suit une collection en direct. On ignore les réponses du cache : hors ligne, une base « vide »
// ne veut pas dire que les données ont disparu.
async function watch(makeQuery, onDocs, onError) {
  const { F, db } = await load();
  return F.onSnapshot(makeQuery(F, db), { includeMetadataChanges: true }, snap => {
    if (snap.metadata.fromCache) return;
    onDocs(new Map(snap.docs.map(d => [d.id, d.data()])));
  }, onError);
}
// Écrit un document seulement si personne ne l'a modifié depuis `rev`.
// Renvoie { ok, current } ; si ok est faux, current est ce qu'il y a maintenant en ligne.
async function write(path, rev, fields) {
  const { F, db } = await load();
  const ref = F.doc(db, path);
  return F.runTransaction(db, async tx => {
    // on ne peut pas lire un projet qui n'existe pas encore : la règle a besoin de ses membres
    const snap = rev || !/^projets\/[^/]+$/.test(path) ? await tx.get(ref) : null;
    if ((snap?.exists() ? snap.data().rev : 0) !== rev) return { ok: false, current: snap.data() };
    const doc = { ...fields, rev: rev + 1, at: F.serverTimestamp() };
    tx.set(ref, doc);
    return { ok: true, current: doc };
  });
}
export const listenProjects = (email, onDocs, onError) =>
  watch((F, db) => F.query(F.collection(db, 'projets'), F.where('membres', 'array-contains', email)), onDocs, onError);
export const pushProject = (id, rev, fields) => write(`projets/${id}`, rev, fields);
// Tous les projets d'un compte, lus en ligne (échoue sans internet)
export async function fetchProjects(email) {
  const { F, db } = await load();
  const snap = await F.getDocsFromServer(F.query(F.collection(db, 'projets'), F.where('membres', 'array-contains', email)));
  return new Map(snap.docs.map(d => [d.id, d.data()]));
}
// Efface pour de bon tout le contenu d'un projet déjà marqué supprimé, puis le projet lui-même
export async function emptyProject(id) {
  const { F, db } = await load();
  for (const type of ['versions', 'creations']) {
    const { docs } = await F.getDocsFromServer(F.collection(db, `projets/${id}/${type}`));
    for (let i = 0; i < docs.length; i += 100) {
      const batch = F.writeBatch(db);
      docs.slice(i, i + 100).forEach(d => batch.delete(d.ref));
      await batch.commit();
    }
  }
}
export const dropProject = id => drop(`projets/${id}`);
async function drop(path) {
  const { F, db } = await load();
  await F.deleteDoc(F.doc(db, path));
}
// Les versions et créations d'un projet (pour sync.js)
export const projectSpace = id => ({
  listen: (type, onDocs, onError) => watch((F, db) => F.collection(db, `projets/${id}/${type}`), onDocs, onError),
  push: (type, docId, rev, fields) => write(`projets/${id}/${type}/${docId}`, rev, fields),
  drop: (type, docId) => drop(`projets/${id}/${type}/${docId}`),
});
