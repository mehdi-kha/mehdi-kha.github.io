// Démarrage : l'app ne s'ouvre qu'avec un compte et un projet, sinon on passe par l'accueil.
import { ready, translatePage } from './i18n.js?v=c18a952a';
import * as moving from './moving.js?v=c18a952a';

moving.arrive(); // avant de lire la langue et le lien
if (moving.leave()) await new Promise(() => {}); // l'ancienne adresse : la nouvelle s'ouvre, rien d'autre à charger
await ready; // la langue d'abord : les autres fichiers préparent leurs textes en se chargeant
translatePage();
const [update, install, { catchLink }, projects] = await Promise.all([
  import('./update.js?v=c18a952a'), import('./install.js?v=c18a952a'), import('./from-claude.js?v=c18a952a'), import('./projects.js?v=c18a952a'),
]);
update.start(); // en premier : même une version qui ne démarre pas pourra se remplacer
install.start(); // avant le reste : le navigateur ne propose l'installation qu'une fois
catchLink(); // une maison préparée avec Claude : ouverte plus tard, une fois l'app ou l'accueil prêt
if (projects.current()) {
  document.body.classList.remove('starting');
  import('./main.js?v=c18a952a');
} else import('./welcome.js?v=c18a952a');
