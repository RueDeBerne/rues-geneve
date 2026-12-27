// Déroulement d'une partie. Ce fichier ne contient que les règles : ni carte, ni affichage.

const POINTS_PAR_ESSAI = [1, 0.5, 0.25];

function pointsPour(erreurs) {
  return POINTS_PAR_ESSAI[erreurs] ?? 0;
}

// Résultat d'une rue que le joueur n'a pas trouvée (révélée, ou réponse recopiée).
const NON_TROUVEE = 'non-trouvee';

// Vert : trouvée. Orange : « tardive », trouvée après le 3e essai. Rouge : « manquee ».
function etatPour(erreurs) {
  if (erreurs === NON_TROUVEE) return 'manquee';
  return erreurs < POINTS_PAR_ESSAI.length ? 'trouvee' : 'tardive';
}

function melanger(liste, hasard = Math.random) {
  const copie = [...liste];
  for (let i = copie.length - 1; i > 0; i--) {
    const j = Math.floor(hasard() * (i + 1));
    [copie[i], copie[j]] = [copie[j], copie[i]];
  }
  return copie;
}

// Ce qui est commun à tous les modes.
class Partie {
  constructor(rues, hasard) {
    this.ordre = melanger(rues, hasard);
    this.resultats = []; // pour chaque rue déjà jouée : nombre d'erreurs, ou NON_TROUVEE
    this.erreurs = 0;    // erreurs sur la rue en cours
    this.duree = 0;      // en millisecondes
    this.abandonnee = false;
  }

  get rue() { return this.ordre[this.resultats.length] ?? null; }
  get restantes() { return this.ordre.length - this.resultats.length; }
  get terminee() { return this.restantes === 0; }
  get finie() { return this.terminee || this.abandonnee; }
  get score() { return this.resultats.reduce((total, erreurs) => total + pointsPour(erreurs), 0); }

  // Couleur d'une rue selon son résultat. Le mode « Quick guess » a sa propre règle.
  etatPour(resultat) { return etatPour(resultat); }

  // Bouton « Révéler » : la rue vaut 0 point et compte comme non trouvée.
  reveler() {
    return this.terminee ? { type: 'ignore' } : { type: 'revelee', ...this.classer(NON_TROUVEE) };
  }

  // Toutes les rues de la partie avec leur couleur. Une rue pas encore jouée compte comme non trouvée.
  bilan() {
    return this.ordre.map((rue, i) => ({ rue, etat: this.etatPour(this.resultats[i] ?? NON_TROUVEE) }));
  }

  compterErreur() {
    this.erreurs++;
    return { type: 'faux', rue: this.rue };
  }

  classer(resultat) {
    const rue = this.rue;
    this.resultats.push(resultat);
    this.erreurs = 0;
    return { rue, points: pointsPour(resultat), etat: this.etatPour(resultat) };
  }

  // Pour enregistrer une partie et la reprendre plus tard.
  exporter() {
    return { ordre: this.ordre.map(r => r.nom), resultats: this.resultats, erreurs: this.erreurs, duree: this.duree };
  }

  // Renvoie null si la sauvegarde ne correspond pas (ou plus) aux rues de la zone.
  static reprendre(rues, sauvegarde) {
    const { ordre, resultats, erreurs, duree } = sauvegarde ?? {};
    const parNom = new Map(rues.map(r => [r.nom, r]));
    const entier = n => Number.isInteger(n) && n >= 0;
    const valide = Array.isArray(ordre) && Array.isArray(resultats)
      && ordre.length === rues.length && new Set(ordre).size === rues.length && ordre.every(n => parNom.has(n))
      && resultats.length < ordre.length && resultats.every(n => entier(n) || n === NON_TROUVEE) && entier(erreurs)
      && Number.isFinite(duree) && duree >= 0;
    if (!valide) return null;
    return Object.assign(new this([]), { ordre: ordre.map(n => parNom.get(n)), resultats: [...resultats], erreurs, duree });
  }
}

// Mode 1 : le joueur écrit le nom de la rue surlignée.
class PartieDeviner extends Partie {
  get indice() { return this.rue && calculerIndice(this.rue, this.erreurs); }

  // Vrai quand la réponse complète est affichée : il ne reste qu'à la recopier.
  get aRecopier() { return this.indice?.etape === 'reponse'; }

  repondre(texte) {
    if (this.terminee || simplifier(texte) === '') return { type: 'ignore' };
    const reconnu = nomReconnu(texte, this.rue);
    if (!reconnu) return this.compterErreur();
    const ancienNom = reconnu === this.rue.nom ? null : reconnu;
    return { type: 'juste', ancienNom, ...this.classer(this.aRecopier ? NON_TROUVEE : this.erreurs) };
  }
}

// Mode 2 : le joueur clique sur la rue dont le nom est affiché.
class PartiePointer extends Partie {
  // visee : résultat de trouverRueVisee. Un clic dans le vide ou sur une rue déjà jouée ne compte pas.
  repondre(visee) {
    if (this.terminee || visee.type !== 'rue') return { type: 'ignore' };
    if (visee.rue !== this.rue) return this.compterErreur();
    return { type: 'juste', ...this.classer(this.erreurs) };
  }
}

// Type de voie d'une rue : « rue », « chemin », « avenue »... ou vide s'il n'y en a pas.
// Pour une rue rebaptisée, c'est le type de l'ancien nom, puisque c'est lui qui est affiché.
const typeDeVoie = rue => (nomPropose(rue) === rue.nom ? rue.prefixe : nomPropose(rue)).split(' ')[0].toLowerCase();

// Les 4 noms proposés dans le mode « Choisir le nom », dans un ordre aléatoire.
// Mauvaises réponses : d'abord des rues du même type, si possible pas encore jouées
// (sinon on trouverait par élimination), puis des rues d'autres types, les plus variés possible.
// Renvoie les noms actuels ; l'écran affiche nomPropose. Deux rues qui ont le même ancien nom
// (« Chemin Galiffe ») ne sont jamais proposées ensemble.
function proposerNoms(rues, bonne, dejaJouees, hasard = Math.random) {
  const affiches = new Set([nomPropose(bonne)]);
  const autres = melanger(rues.filter(r => r !== bonne), hasard)
    .filter(r => !affiches.has(nomPropose(r)) && affiches.add(nomPropose(r)));
  const nouvelles = r => (dejaJouees.has(r.nom) ? 1 : 0);
  const memeType = autres.filter(r => typeDeVoie(r) === typeDeVoie(bonne)).sort((a, b) => nouvelles(a) - nouvelles(b));
  const vus = new Set(), varies = [], reste = [];
  for (const r of autres.filter(r => typeDeVoie(r) !== typeDeVoie(bonne)).sort((a, b) => nouvelles(a) - nouvelles(b))) {
    (vus.has(typeDeVoie(r)) ? reste : varies).push(r);
    vus.add(typeDeVoie(r));
  }
  const fausses = [...memeType, ...varies, ...reste].slice(0, 3);
  return melanger([bonne, ...fausses], hasard).map(r => r.nom);
}

// Mode 3 : le joueur choisit parmi 4 noms, avec un seul essai par rue.
class PartieChoisir extends Partie {
  // Les propositions sont enregistrées avec la partie : recharger la page ne les change pas.
  get choix() {
    if (!this.rue) return [];
    if (!this.propositions?.includes(this.rue.nom)) {
      const jouees = new Set(this.ordre.slice(0, this.resultats.length).map(r => r.nom));
      this.propositions = proposerNoms(this.ordre, this.rue, jouees);
    }
    return this.propositions;
  }

  repondre(nom) {
    if (this.terminee || !this.choix.includes(nom)) return { type: 'ignore' };
    const juste = nom === this.rue.nom;
    const resultat = { type: juste ? 'juste' : 'faux', ...this.classer(juste ? 0 : NON_TROUVEE) };
    this.propositions = null;
    return resultat;
  }

  exporter() {
    return { ...super.exporter(), propositions: this.choix };
  }

  static reprendre(rues, sauvegarde) {
    const partie = super.reprendre(rues, sauvegarde);
    const p = sauvegarde?.propositions;
    if (partie && Array.isArray(p) && p.length === 4 && p.every(n => rues.some(r => r.nom === n))
      && new Set(p.map(nom => nomPropose({ nom }))).size === 4) {
      partie.propositions = [...p];
    }
    return partie;
  }
}

// Mode 4, « Quick guess » : le début du nom est écrit, le joueur écrit la suite. Pas de points, seul le temps compte.
// Les pénalités s'ajoutent directement à la durée ; « penalites » en garde le total pour le bilan.
const PENALITE_INDICE = 3000;    // par lettre dévoilée, en millisecondes
const PENALITE_REVELEE = 12000;

class PartieQuick extends Partie {
  penalites = 0;
  coutReveler = PENALITE_REVELEE;

  // Dans ce mode, « erreurs » et « resultats » comptent les lettres dévoilées.
  get score() { return this.resultats.filter(r => r !== NON_TROUVEE).length; } // nombre de rues trouvées
  etatPour(resultat) { return resultat === NON_TROUVEE ? 'manquee' : resultat > 0 ? 'tardive' : 'trouvee'; }

  get nomPropre() { return this.rue.nom.slice(this.rue.prefixe.length); }
  get indice() {
    return this.rue && this.erreurs > 0 ? { etape: 'debut', texte: premieresLettres(this.nomPropre, this.erreurs) } : null;
  }
  // La dernière lettre n'est jamais dévoilée : le nom entier s'obtient avec « Révéler ».
  get indicePossible() {
    return !!this.rue && this.erreurs < (this.nomPropre.match(/[\p{L}\p{N}]/gu) ?? []).length - 1;
  }

  penaliser(temps) {
    this.duree += temps;
    this.penalites += temps;
  }

  demanderIndice() {
    if (!this.indicePossible) return false;
    this.erreurs++;
    this.penaliser(PENALITE_INDICE);
    return true;
  }

  reveler() {
    if (this.terminee) return { type: 'ignore' };
    this.penaliser(this.coutReveler);
    return super.reveler();
  }

  // Appelé à chaque lettre écrite : un nom incomplet ou faux ne coûte rien.
  repondre(texte) {
    const reconnu = this.terminee ? null : suiteReconnue(texte, this.rue);
    if (!reconnu) return { type: 'ignore' };
    return { type: 'juste', ancienNom: reconnu === this.rue.nom ? null : reconnu, ...this.classer(this.erreurs) };
  }

  exporter() {
    return { ...super.exporter(), penalites: this.penalites };
  }

  static reprendre(rues, sauvegarde) {
    const partie = super.reprendre(rues, sauvegarde);
    const p = sauvegarde?.penalites;
    if (partie && Number.isFinite(p) && p >= 0) partie.penalites = p;
    return partie;
  }
}

// Mode 5, « Contre la montre » : même saisie, mais avec un compte à rebours. Chaque rue trouvée donne du temps,
// passer une rue en retire. Le score est le nombre de rues trouvées. Pas d'indice.
const TEMPS_DE_DEPART = 60000;
const PERTE_PASSER = 5000;

class PartieMontre extends PartieQuick {
  gain = 0;              // temps gagné par rue trouvée, selon le niveau (en millisecondes)
  bonus = 0;             // total du temps gagné, moins le temps perdu
  tempsEcoule = false;
  derniere = null;       // rue affichée quand le temps s'est arrêté
  coutReveler = PERTE_PASSER;

  // Temps restant. « duree » est le temps joué ; l'écran donne celle du chronomètre en marche.
  reste(duree = this.duree) { return TEMPS_DE_DEPART + this.bonus - duree; }

  get terminee() { return this.tempsEcoule || super.terminee; }
  get indicePossible() { return false; }
  penaliser(temps) { this.bonus -= temps; }

  repondre(texte) {
    const resultat = super.repondre(texte);
    if (resultat.type === 'juste') this.bonus += this.gain;
    return resultat;
  }

  // Bouton « Passer ». S'il ne reste pas assez de temps, la partie s'arrête là.
  reveler() {
    const resultat = super.reveler();
    if (this.reste() <= 0 && resultat.rue) {
      this.tempsEcoule = true;
      this.derniere = resultat.rue;
    }
    return resultat;
  }

  // Le compte à rebours est à zéro : la rue affichée n'est pas trouvée.
  finir() {
    if (this.terminee) return;
    this.derniere = this.rue;
    this.classer(NON_TROUVEE);
    this.duree = TEMPS_DE_DEPART + this.bonus;
    this.tempsEcoule = true;
  }

  // Une rue jamais affichée reste neutre. En cas d'abandon, celle qui était affichée est non trouvée.
  bilan() {
    const affichees = this.resultats.length + (this.abandonnee ? 1 : 0);
    return super.bilan().map((ligne, i) => (i < affichees ? ligne : { ...ligne, etat: 'neutre' }));
  }

  exporter() {
    return { ...super.exporter(), bonus: this.bonus };
  }

  static reprendre(rues, sauvegarde) {
    const partie = super.reprendre(rues, sauvegarde);
    if (!partie || !Number.isFinite(sauvegarde.bonus)) return null;
    partie.bonus = sauvegarde.bonus;
    return partie.reste() > 0 ? partie : null;
  }
}

class PartieMontreFacile extends PartieMontre { gain = 15000; }
class PartieMontreMoyen extends PartieMontre { gain = 10000; }
class PartieMontreDifficile extends PartieMontre { gain = 5000; }
