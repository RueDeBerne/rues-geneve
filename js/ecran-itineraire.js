// Écran du mode « Itinéraire ». Les règles sont dans itineraire.js.
// Ce mode a sa propre carte (tout le canton) : il ne dépend pas de la zone choisie.

const SECTEURS = [
  'Plainpalais, puis la rive gauche jusqu’à Chancy',
  'Toute la rive droite',
  'Eaux-Vives, Champel, jusqu’à Hermance',
];
const ZONE_ITINERAIRE = 'itineraire'; // pour la sauvegarde

const Itineraire = {
  partie: null,
  caserne: null,
  dernierClic: 0,

  // --- Choix de la caserne ---

  async choisirCaserne() {
    if (!reseau) ouvrirEcran('Chargement…', [], []);
    try {
      await lireReseau();
    } catch (erreur) {
      console.error(erreur);
      ouvrirEcran('Itinéraire', ['Les routes n’ont pas pu se charger. Vérifiez votre connexion internet, puis réessayez.'], [['Autre mode', montrerAccueil]]);
      return;
    }
    ouvrirEcran('Itinéraire', [
      creer('p', { className: 'avertissement' }, creer('strong', { textContent: 'Outil d’aide à l’apprentissage. ' }),
        'Les trajets proposés ne sont pas forcément les plus adaptés à une intervention. Ils ne tiennent pas compte des conditions de circulation, des travaux, ni des changements à court ou long terme des voies de circulation. Ce jeu ne remplace pas une reconnaissance faite sur le terrain.'),
      `Conduisez le camion de la caserne jusqu’à une adresse : écrivez chaque rue, l’une après l’autre, avec son type de voie. ${TRAJETS_PAR_PARTIE} trajets, sans points ni temps.`,
      'Chaque rue doit toucher la précédente. Tous les trajets possibles sont acceptés, pas seulement le plus court.',
      'Le camion (18 tonnes) respecte les sens uniques, les limites de poids et de hauteur et les interdictions de circuler. Il peut prendre les voies de bus et de tram.',
      'Une rue vous échappe ? Cliquez sur une rue qui touche votre trajet : le jeu vous propose de la révéler.',
      'Les ponts se nomment aussi, sauf si vous retrouvez la même rue de l’autre côté. Pour l’autoroute, écrivez simplement « autoroute ».',
    ], [
      ...SECTEURS.map((secteur, i) => {
        const enCours = this.enregistree(i + 1);
        return [`Caserne ${i + 1}`, () => this.montrerCaserne(i + 1), `${secteur}${enCours ? `. Partie en cours : trajet ${enCours.finis.length + 1} sur ${enCours.adresses.length}` : ''}`];
      }),
      ['Autre mode', montrerAccueil],
    ], { empiles: true });
  },

  enregistree(caserne) {
    return PartieItineraire.reprendre(reseau, caserne, Sauvegarde.lire(ZONE_ITINERAIRE, `caserne${caserne}`));
  },

  montrerCaserne(caserne) {
    const enCours = this.enregistree(caserne);
    if (!enCours) { this.lancer(caserne, new PartieItineraire(reseau, caserne)); return; }
    ouvrirEcran('Reprendre la partie ?', [`Caserne ${caserne} : vous en êtes au trajet ${enCours.finis.length + 1} sur ${enCours.adresses.length}.`], [
      ['Reprendre', () => this.lancer(caserne, enCours)],
      ['Nouvelle partie', () => this.lancer(caserne, new PartieItineraire(reseau, caserne))],
      ['Autre caserne', () => this.choisirCaserne()],
    ]);
  },

  // --- Partie ---

  lancer(caserne, partie) {
    Object.assign(this, { caserne, partie });
    $('ecran').close();
    $('zone').textContent = `Itinéraire, caserne ${caserne}`;
    document.title = `Itinéraire, caserne ${caserne} – Les rues de Genève`;
    $('trajet').hidden = $('quitter').hidden = false;
    this.montrerTrajet();
  },

  // Rend l'écran et la carte de la zone aux autres modes.
  quitter() {
    if (!this.partie) return;
    this.enregistrer();
    carte.fermerQuestion();
    this.partie = null;
    $('trajet').hidden = $('quitter').hidden = true;
    $('zone').textContent = zone.nom;
    document.title = `${zone.nom} – Les rues de Genève`;
    carte.afficher(zone);
  },

  enregistrer() {
    if (this.partie && !this.partie.terminee) Sauvegarde.ecrire(ZONE_ITINERAIRE, `caserne${this.caserne}`, this.partie);
  },

  nomAdresse({ voie, numero, commune }) {
    const ancien = nomPropose(voie);
    return `${voie.nom} ${numero}, ${commune}${ancien === voie.nom ? '' : ` (ancien nom : ${ancien})`}`;
  },

  montrerTrajet() {
    const { partie } = this, { adresse } = partie, depart = reseau.casernes[this.caserne - 1];
    carte.afficherReseau(reseau);
    carte.poserRepere(depart.position, `Caserne ${this.caserne}`, 'depart');
    carte.poserRepere(adresse.position, `N° ${adresse.numero}`, 'arrivee');
    partie.etapes.forEach(e => carte.tracerVoie(e.voie, e.revelee ? 'manquee' : 'trouvee'));
    $('trajet-numero').textContent = `Trajet ${partie.finis.length + 1} sur ${partie.adresses.length} :`;
    $('trajet-adresse').textContent = this.nomAdresse(adresse);
    $('trajet-saisie').value = '';
    this.dire(`Départ : ${depart.voie.nom} ${depart.numero}. Écrivez la rue suivante, ou touchez-la pour la révéler.`);
    this.actualiser();
    carte.cadrerSur([depart.position, adresse.position]);
    $('trajet-saisie').focus();
  },

  dire(texte, genre = '') {
    $('trajet-message').textContent = texte;
    $('trajet-message').className = genre;
  },

  actualiser() {
    const { partie } = this;
    $('parcours').replaceChildren(...partie.etapes.flatMap((e, i) => [
      ...(i ? [' › '] : []), creer('span', { className: e.revelee ? 'manquee' : 'trouvee', textContent: e.voie.nom }),
    ]));
    $('parcours').scrollTo({ left: 1e6, top: 1e6 });
    const { arrivee } = partie;
    $('trajet-valider').textContent = !arrivee ? 'Valider' : partie.finis.length + 1 === partie.adresses.length ? 'Voir le bilan' : 'Trajet suivant';
    $('trajet-champ').hidden = $('trajet-retour').hidden = $('trajet-solution').hidden = arrivee;
    $('trajet-retour').disabled = !partie.retourPossible;
    this.enregistrer();
  },

  valider(evenement) {
    evenement.preventDefault();
    const { partie } = this;
    if (!partie || performance.now() - this.dernierClic < 300) return; // un double appui sur Entrée ne compte qu'une fois
    if (partie.arrivee) { this.suivant(); return; }
    carte.fermerQuestion();
    const resultat = partie.repondre($('trajet-saisie').value);
    if (resultat.type === 'vide') return;
    this.dernierClic = performance.now();
    if (resultat.type !== 'juste') {
      this.dire(this.expliquer(resultat), 'faux');
      $('trajet-saisie').select();
      this.enregistrer();
      return;
    }
    $('trajet-saisie').value = '';
    this.avancer([resultat.voie], `Oui, ${nomEtActuel(resultat.nom, resultat.voie)}.`, 'trouvee');
  },

  expliquer({ type, voie, raison }) {
    const ici = this.partie.rue.nom;
    return {
      inconnue: 'Aucune rue du canton ne porte ce nom.',
      'sans-type': 'Il manque le type de voie (« rue de… », « avenue… »), ou il n’est pas juste.',
      meme: `Vous êtes déjà sur cette rue : ${ici}.`,
      loin: `${voie?.nom} ne touche pas ${ici}.`,
      interdite: `Impossible depuis ${ici} : ${RAISONS[raison]}.`,
    }[type];
  },

  // Remet la carte d'accord avec le trajet, pour une rue enlevée ou seulement proposée.
  // Une rue prise deux fois reste sur la carte.
  redessiner(voie) {
    const etape = this.partie?.etapes.find(e => e.voie === voie);
    if (etape) carte.tracerVoie(voie, etape.revelee ? 'manquee' : 'trouvee'); else carte.retirerVoie(voie);
  },

  avancer(voies, texte, etat) {
    const { partie } = this;
    voies.forEach(voie => this.redessiner(voie));
    carte.cacherNom();
    if (partie.arrivee) {
      const revelees = partie.etapes.filter(e => e.revelee).length;
      this.dire(`${texte} Adresse atteinte : ${partie.etapes.length} rues${revelees ? `, dont ${revelees} révélée${revelees > 1 ? 's' : ''}` : ''}.`, revelees ? '' : 'trouvee');
    } else if (partie.rue === partie.adresse.voie) {
      this.dire(`${texte} C’est la bonne rue, mais le n° ${partie.adresse.numero} n’est pas accessible dans ce sens. Continuez, ou utilisez « Retour ».`, 'tardive');
    } else {
      this.dire(texte, etat);
    }
    this.actualiser();
    if (partie.arrivee) $('trajet-valider').focus();
    else {
      carte.suivreVoie(partie.rue);
      $('trajet-saisie').focus();
    }
  },

  resoudre() {
    if (!this.partie || this.partie.arrivee) return;
    carte.fermerQuestion();
    const ajoutees = this.partie.resoudre();
    if (!ajoutees) { this.dire('D’ici, le camion ne peut plus rejoindre l’adresse. Utilisez « Retour ».', 'faux'); return; }
    this.dernierClic = performance.now();
    $('trajet-saisie').value = '';
    this.avancer(ajoutees, 'Voici un trajet possible, en rouge.', 'manquee');
  },

  // Rue touchée sur la carte : elle passe en bleu, et une petite fenêtre demande s'il faut la révéler.
  proposer(voie, position) {
    const { partie } = this, acces = partie.acces(voie);
    if (!acces) { this.dire('Cette rue ne touche aucune rue de votre trajet.', 'faux'); return; }
    if (acces.raison) { this.dire(`Impossible de prendre cette rue depuis ${acces.depuis.nom} : ${RAISONS[acces.raison]}.`, 'faux'); return; }
    const reprise = acces.rang < partie.etapes.length - 1;
    this.dire('');
    carte.tracerVoie(voie, 'cherchee');
    carte.poserQuestion(position, 'Révéler ?', reprise ? `Le trajet reprendra depuis ${partie.etapes[acces.rang].voie.nom}.` : '', {
      oui: () => this.reveler(voie),
      fermee: () => this.redessiner(voie),
    });
  },

  reveler(voie) {
    const enlevees = this.partie?.revelerRue(voie);
    if (!enlevees) return;
    this.dernierClic = performance.now();
    $('trajet-saisie').value = '';
    enlevees.forEach(v => this.redessiner(v));
    this.avancer([voie], `C’est : ${voie.nom}.`, 'manquee');
  },

  revenir() {
    carte.fermerQuestion();
    const voie = this.partie?.revenir();
    if (!voie) return;
    this.redessiner(voie);
    carte.cacherNom();
    this.dire(`${voie.nom} est enlevée. Vous êtes sur : ${this.partie.rue.nom}.`);
    this.actualiser();
    $('trajet-saisie').focus();
  },

  suivant() {
    const { partie } = this;
    this.dernierClic = performance.now();
    partie.suivant();
    if (partie.terminee) this.montrerBilan(); else this.montrerTrajet();
  },

  montrerBilan() {
    const { partie, caserne } = this;
    Sauvegarde.effacer(ZONE_ITINERAIRE, `caserne${caserne}`);
    const sansAide = partie.finis.filter(f => !f.revelees).length;
    const lignes = partie.finis.map((f, i) => creer('tr', {}, ...[
      this.nomAdresse(partie.adresses[i]), f.rues, f.revelees, f.erreurs,
    ].map(textContent => creer('td', { textContent }))));
    ouvrirEcran('Partie terminée', [
      `Caserne ${caserne} : ${pluriel(sansAide, 'trajet')} sur ${partie.finis.length} sans aucune rue révélée.`,
      creer('div', { className: 'tableau' }, creer('table', {},
        creer('thead', {}, creer('tr', {}, ...['Adresse', 'Rues', 'Révélées', 'Erreurs'].map(textContent => creer('th', { textContent })))),
        creer('tbody', {}, ...lignes))),
    ], [
      ['Nouvelle partie', () => this.lancer(caserne, new PartieItineraire(reseau, caserne))],
      ['Autre caserne', () => { this.quitter(); this.choisirCaserne(); }],
      ['Autre mode', montrerAccueil],
    ]);
  },

  // Toucher une rue du trajet affiche son nom à cet endroit ; une autre rue peut être révélée.
  toucher({ position, metresParPixel, auDoigt }) {
    const { partie } = this, { tolerance, marge } = PRECISION[auDoigt ? 'doigt' : 'souris'];
    carte.fermerQuestion();
    carte.cacherNom();
    const jouees = new Set(partie.etapes.map(e => e.voie));
    const touchees = reseau.voies
      .map(voie => ({ voie, distance: distanceALaRue(position, { traces: voie.troncons.map(t => t.trace) }) }))
      .filter(r => r.distance <= tolerance * metresParPixel)
      .sort((a, b) => a.distance - b.distance);
    if (touchees.length) {
      const [{ voie, distance }] = touchees;
      if (jouees.has(voie)) carte.montrerNom({ nom: carte.cleVoie(voie) }, position, voie.nom);
      else if (!partie.arrivee) {
        // Près d'un carrefour, une rue que l'on peut prendre passe avant une autre presque aussi proche.
        const possible = touchees.find(r => r.distance <= distance + marge * metresParPixel && !jouees.has(r.voie) && partie.acces(r.voie)?.position);
        this.proposer(possible?.voie ?? voie, position);
      }
    }
    if (!auDoigt && !partie.arrivee) $('trajet-saisie').focus();
  },

  demarrer() {
    $('trajet').addEventListener('submit', e => this.valider(e));
    $('trajet-solution').addEventListener('click', () => this.resoudre());
    $('trajet-retour').addEventListener('click', () => this.revenir());
    $('quitter').addEventListener('click', montrerAccueil);
    // Toucher un bouton pendant qu'on écrit ne doit pas refermer le clavier du téléphone.
    $('trajet').addEventListener('mousedown', e => { if (e.target.closest('button') && document.activeElement === $('trajet-saisie')) e.preventDefault(); });
  },
};
