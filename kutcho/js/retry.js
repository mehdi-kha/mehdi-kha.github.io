// Quand un envoi échoue : attendre de plus en plus longtemps, pour ne pas user pour rien la limite de la base
// (l'offre gratuite de Firebase s'arrête jusqu'au lendemain quand elle est atteinte).
const LONGEST = 15 * 60e3;
export const isQuota = e => e?.code === 'resource-exhausted';
export const isOffline = () => globalThis.navigator?.onLine === false;
export const errorStatus = e => isQuota(e) ? 'quota' : isOffline() || e?.code === 'unavailable' ? 'offline' : 'error';

/** next() : la prochaine attente ; reset() : après une réussite. Sans internet, rien n'est envoyé : l'attente reste courte. */
export function backoff(first) {
  let n = 0;
  return { next: () => isOffline() ? first : Math.min(LONGEST, first * 2 ** n++), reset() { n = 0; } };
}
