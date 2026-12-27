// Les photos prises pour retrouver ses meubles (guide.js). Elles restent sur l'appareil, rangées par projet.
export function photoStore(mode, act) {
  return new Promise((ok, no) => {
    const open = indexedDB.open('kutcho-photos', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('guide');
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const t = open.result.transaction('guide', mode), r = act(t.objectStore('guide'));
      t.oncomplete = () => { open.result.close(); ok(r.result); };
      t.onerror = t.onabort = () => { open.result.close(); no(t.error); };
    };
  });
}
/** Efface les photos d'un projet. Sans IndexedDB (navigation privée), il n'y a rien à effacer. */
export const dropPhotos = async id => { try { await photoStore('readwrite', s => s.delete(id)); } catch (e) { console.warn('photos', e); } };
