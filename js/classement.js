// Classement personnel, enregistré dans le navigateur : une liste par zone et par mode.
// Une partie classée : { points, sur, duree (millisecondes), date (texte ISO) }.

// Le plus de points d'abord, puis la partie la plus rapide, puis la plus ancienne.
function comparerScores(a, b) {
  return b.points - a.points || a.duree - b.duree || a.date.localeCompare(b.date);
}

// « Quick guess » : le temps le plus court d'abord. « points » y est le nombre de rues trouvées.
function comparerTemps(a, b) {
  return a.duree - b.duree || comparerScores(a, b);
}

// cle : « zone:mode ».
const ordrePour = cle => (cle.endsWith(':quick') ? comparerTemps : comparerScores);

const memeScore = (a, b) => a.points === b.points && a.duree === b.duree && a.date === b.date;

function scoreValide(s) {
  return !!s && [s.points, s.sur, s.duree].every(n => Number.isFinite(n) && n >= 0) && s.points <= s.sur
    && typeof s.date === 'string' && !Number.isNaN(Date.parse(s.date));
}

// Ne garde que ce qui est correct : une donnée abîmée ne doit jamais bloquer le jeu.
function nettoyerClassement(donnees) {
  const propre = {};
  for (const [cle, liste] of Object.entries(donnees ?? {})) {
    if (!/^[a-z0-9-]+:[a-z]+$/.test(cle) || !Array.isArray(liste)) continue;
    const scores = liste.filter(scoreValide).map(({ points, sur, duree, date }) => ({ points, sur, duree, date }));
    if (scores.length) propre[cle] = scores.sort(ordrePour(cle));
  }
  return propre;
}

// Ajoute les parties de « nouveau » à « ancien », sans doublon. Rien n'est effacé.
function fusionnerClassements(ancien, nouveau) {
  const classement = {};
  let ajoutees = 0;
  for (const cle of new Set([...Object.keys(ancien), ...Object.keys(nouveau)])) {
    const liste = [...(ancien[cle] ?? [])];
    for (const score of nouveau[cle] ?? []) {
      if (liste.some(s => memeScore(s, score))) continue;
      liste.push(score);
      ajoutees++;
    }
    classement[cle] = liste.sort(ordrePour(cle));
  }
  return { classement, ajoutees };
}

const TYPE_FICHIER = 'classement-rues-geneve';

function ecrireFichierClassement(classement) {
  return JSON.stringify({ type: TYPE_FICHIER, version: 1, classement }, null, 1);
}

// Renvoie null si le fichier n'est pas un classement de ce jeu.
function lireFichierClassement(texte) {
  try {
    const contenu = JSON.parse(texte);
    return contenu?.type === TYPE_FICHIER ? nettoyerClassement(contenu.classement) : null;
  } catch { return null; }
}

const Classement = {
  CLE: 'rues-geneve:classement',
  secours: {}, // utilisé si le navigateur refuse d'enregistrer : le classement dure alors jusqu'à la fermeture

  lireTout() {
    try { return fusionnerClassements(nettoyerClassement(JSON.parse(localStorage.getItem(this.CLE))), this.secours).classement; }
    catch { return this.secours; }
  },
  ecrireTout(classement) {
    try { localStorage.setItem(this.CLE, JSON.stringify(classement)); this.secours = {}; }
    catch { this.secours = classement; }
  },
  lire(zone, mode) {
    return this.lireTout()[`${zone}:${mode}`] ?? [];
  },
  // Renvoie la place obtenue (1 = meilleure partie).
  ajouter(zone, mode, score) {
    const cle = `${zone}:${mode}`;
    const { classement } = fusionnerClassements(this.lireTout(), { [cle]: [score] });
    this.ecrireTout(classement);
    return classement[cle].findIndex(s => memeScore(s, score)) + 1;
  },
  // Renvoie le nombre de parties ajoutées, ou null si le fichier n'est pas valable.
  importer(texte) {
    const nouveau = lireFichierClassement(texte);
    if (!nouveau) return null;
    const { classement, ajoutees } = fusionnerClassements(this.lireTout(), nouveau);
    this.ecrireTout(classement);
    return ajoutees;
  },
};
