// Comparaison des noms de rues et lettres dévoilées.

// Abréviations acceptées pour le type de voie, au début de la réponse.
const ABREVIATIONS = {
  r: 'rue', av: 'avenue', ave: 'avenue', ch: 'chemin', chem: 'chemin', rte: 'route',
  bd: 'boulevard', bld: 'boulevard', blvd: 'boulevard', boul: 'boulevard',
  pl: 'place', pass: 'passage', prom: 'promenade', imp: 'impasse', sq: 'square',
  all: 'allee', sent: 'sentier', espl: 'esplanade', carr: 'carrefour',
};

// Ramène un nom à sa forme la plus simple : « Av. de l'Étoile » devient « avenuedeletoile ».
// Majuscules, accents, tirets, apostrophes et espaces ne comptent donc pas.
function simplifier(texte) {
  const mots = texte
    .toLowerCase()
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim().split(' ');
  if (Object.hasOwn(ABREVIATIONS, mots[0])) mots[0] = ABREVIATIONS[mots[0]];
  return mots.map(m => (m === 'st' ? 'saint' : m === 'ste' ? 'sainte' : m)).join('');
}

function memeNom(reponse, nom) {
  return simplifier(reponse) === simplifier(nom);
}

// Compare la réponse au nom actuel de la rue, puis à ses anciens noms (donnees/anciens-noms.js).
// Renvoie le nom reconnu, ou null.
function nomReconnu(reponse, rue) {
  return [rue.nom, ...(ANCIENS_NOMS[rue.nom] ?? [])].find(nom => memeNom(reponse, nom)) ?? null;
}

// Type de voie et article au début d'un ancien nom : « Rue de la », « Chemin »...
const DEBUT_ANCIEN_NOM = /^(rue|ruelle|chemin|avenue|place|passage|quai|square|terrasse|route|boulevard|allée|vy) (de la |de l'|du |des |de |d')?/i;

// Mode « Quick guess » : le début du nom est déjà écrit, le joueur n'écrit que la suite.
// Accepte aussi le nom complet, et les anciens noms avec ou sans leur type de voie. Renvoie le nom reconnu, ou null.
function suiteReconnue(suite, rue) {
  if (simplifier(suite) === '') return null;
  const reconnu = nomReconnu(rue.prefixe + suite, rue) ?? nomReconnu(suite, rue);
  if (reconnu) return reconnu;
  // Le « x » évite que « ch » ou « av », en début de texte, soient lus comme « chemin » ou « avenue ».
  return (ANCIENS_NOMS[rue.nom] ?? []).find(ancien => memeNom(`x ${suite}`, `x ${ancien.replace(DEBUT_ANCIEN_NOM, '')}`)) ?? null;
}

// Nom affiché dans « Choisir le nom » et « Localiser la rue » : l'ancien nom si la rue a été rebaptisée récemment.
function nomPropose({ nom }) {
  return ANCIENS_NOMS_RECENTS[nom]?.[0] ?? nom;
}

// « Rue de l'Université, aujourd’hui Rue Kitty-Ponse », ou simplement le nom si la rue n'a pas changé.
const nomEtActuel = (nom, rue) => (nom === rue.nom ? nom : `${nom}, aujourd’hui ${rue.nom}`);

// Nom de la rue à localiser. Si deux rues de la zone avaient le même ancien nom (« Chemin Galiffe »),
// on ajoute le nom actuel : sinon le joueur ne saurait pas laquelle toucher.
function nomALocaliser(rue, rues) {
  const nom = nomPropose(rue);
  return rues.some(r => r.nom !== rue.nom && memeNom(nomPropose(r), nom)) ? nomEtActuel(nom, rue) : nom;
}

// Les premières lettres d'un nom. Tirets et apostrophes suivent sans compter comme des lettres.
function premieresLettres(nom, nombre) {
  let lettres = 0, fin = 0;
  for (const caractere of nom) {
    if (/[\p{L}\p{N}]/u.test(caractere)) {
      if (lettres === nombre) break;
      lettres++;
      fin += caractere.length;
      if (lettres === nombre) break;
    } else {
      fin += caractere.length;
    }
  }
  return nom.slice(0, fin);
}

// Indice après un certain nombre d'erreurs. Le type de voie (« Rue de la ») n'est pas dévoilé,
// sauf quand toutes les lettres du nom sont déjà visibles : sinon le joueur resterait bloqué.
function calculerIndice(rue, erreurs) {
  if (erreurs === 0) return null;
  const propre = rue.nom.slice(rue.prefixe.length);
  const debut = premieresLettres(propre, erreurs);
  const total = (propre.match(/[\p{L}\p{N}]/gu) || []).length;
  if (erreurs > total || (debut === propre && rue.prefixe === '')) return { etape: 'reponse', texte: rue.nom };
  return { etape: debut === propre ? 'nom-entier' : 'debut', texte: debut };
}
