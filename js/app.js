// Relie les règles (partie.js), la carte (carte.js) et l'écran.
const $ = id => document.getElementById(id);

const MODES = {
  deviner: {
    titre: 'Deviner le nom',
    classe: PartieDeviner,
    regles: [
      'Une rue s’affiche en bleu : écrivez son nom complet, avec le type de voie (« rue de… », « avenue… »).',
      '1er essai : 1 point. 2e : 0,5. 3e : 0,25. Ensuite, la rue ne rapporte plus rien.',
      'Chaque erreur dévoile une lettre du nom.',
      'Pour une rue rebaptisée, l’ancien nom est aussi accepté.',
    ],
  },
  pointer: {
    titre: 'Localiser la rue',
    classe: PartiePointer,
    regles: [
      'Un nom de rue s’affiche : cliquez sur cette rue, n’importe où sur sa longueur.',
      '1er clic : 1 point. 2e : 0,5. 3e : 0,25. Ensuite, la rue ne rapporte plus rien.',
      'Un clic loin de toute rue, ou sur une rue déjà colorée, ne compte pas.',
      'Les rues rebaptisées depuis 2021 sont demandées avec leur ancien nom.',
    ],
  },
  choisir: {
    titre: 'Choisir le nom',
    classe: PartieChoisir,
    regles: [
      'Une rue s’affiche en bleu : choisissez son nom parmi 4 propositions.',
      'Un seul essai par rue : 1 point si la réponse est juste, 0 sinon.',
      'Après une erreur, le bon nom s’affiche.',
      'Les rues rebaptisées depuis 2021 sont proposées avec leur ancien nom.',
    ],
    bilan: { trouvee: 'Trouvées' },
  },
  quick: {
    titre: 'Quick guess',
    classe: PartieQuick,
    regles: [
      'Une rue s’affiche en bleu, avec le début de son nom (« Rue de la… »). Écrivez la suite : dès que le nom est juste, la rue suivante arrive, sans appuyer sur Entrée.',
      'Pas de points : seul le temps compte. Une erreur ne coûte rien.',
      '« Indice » dévoile une lettre : +3 secondes. « Révéler » donne la réponse et passe à la suite : +12 secondes.',
      'Pour une rue rebaptisée, l’ancien nom est aussi accepté.',
    ],
    bilan: { trouvee: 'Trouvées sans indice', tardive: 'Trouvées avec un indice' },
  },
  // Chaque niveau a sa partie en cours et son classement. L'accueil les regroupe sous un seul bouton.
  montrefacile: { titre: 'Contre la montre, facile', niveau: 'Facile', classe: PartieMontreFacile, bilan: { trouvee: 'Trouvées' } },
  montremoyen: { titre: 'Contre la montre, moyen', niveau: 'Moyen', classe: PartieMontreMoyen, bilan: { trouvee: 'Trouvées' } },
  montredifficile: { titre: 'Contre la montre, difficile', niveau: 'Difficile', classe: PartieMontreDifficile, bilan: { trouvee: 'Trouvées' } },
};
const REGLE_NOM = 'Pour revoir le nom d’une rue déjà jouée (verte, orange ou rouge), cliquez dessus.';
const NIVEAUX = Object.keys(MODES).filter(m => MODES[m].niveau);
const contreLaMontre = m => NIVEAUX.includes(m);
// Modes au temps : début du nom écrit d'avance, passage automatique, pas de points, carte cachée en pause.
const auTemps = m => m === 'quick' || contreLaMontre(m);

let zone, carte, partie = null;
let mode = null;         // une des clés de MODES
let reprisA = null;      // heure de départ du chronomètre, ou null s'il est arrêté
let dernierEnvoi = 0;
let dernierScore = null; // date de la dernière partie classée, mise en évidence dans le classement
let bilan = null;        // Map rue → état, quand la partie est finie
let choisie = null;      // rue mise en évidence dans le bilan
let revelee = null;      // rue qui vient d'être révélée, tant que le joueur n'a pas cliqué sur « Continuer »

// --- Chronomètre ---

function arreterChrono() {
  if (reprisA === null) return;
  partie.duree += performance.now() - reprisA;
  reprisA = null;
}

function dureeActuelle() {
  return partie.duree + (reprisA === null ? 0 : performance.now() - reprisA);
}

function enregistrer() {
  if (!partie || partie.finie) return;
  if (reprisA !== null) { arreterChrono(); reprisA = performance.now(); }
  Sauvegarde.ecrire(zone.id, mode, partie);
}

function partieEnregistree(m) {
  return MODES[m].classe.reprendre(zone.rues, Sauvegarde.lire(zone.id, m));
}

// --- Textes ---

const creer = (balise, proprietes = {}, ...contenu) => {
  const element = Object.assign(document.createElement(balise), proprietes);
  element.append(...contenu);
  return element;
};
const rang = n => (n === 1 ? '1re' : `${n}e`);

const formaterPoints = n => n.toLocaleString('fr-CH', { maximumFractionDigits: 2 });
const pluriel = (n, mot) => `${formaterPoints(n)} ${mot}${n >= 2 ? 's' : ''}`;

function formaterDuree(ms) {
  const s = Math.floor(ms / 1000), deux = n => String(n).padStart(2, '0');
  const heures = Math.floor(s / 3600);
  return (heures ? `${heures}:` : '') + `${deux(Math.floor(s / 60) % 60)}:${deux(s % 60)}`;
}

function afficherCompteurs() {
  $('score').textContent = formaterPoints(partie.score);
  $('restantes').textContent = partie.restantes;
  afficherTemps();
}

// Temps joué, ou temps restant dans « Contre la montre » (en rouge à partir de 10 secondes).
function afficherTemps() {
  const reste = contreLaMontre(mode) ? Math.max(0, partie.reste(dureeActuelle())) : null;
  // Arrondi vers le haut : « 00:00 » ne s'affiche que quand le temps est vraiment écoulé.
  $('temps').textContent = formaterDuree(reste === null ? dureeActuelle() : Math.ceil(reste / 1000) * 1000);
  $('temps').classList.toggle('urgent', reste !== null && reste <= 10000);
}

// « +12 s » ou « −5 s », affiché un instant à côté du chronomètre. En vert si c'est du temps gagné.
function montrerAjustement(temps, gagne = false) {
  const element = $('ajustement');
  element.textContent = `${temps < 0 ? '−' : '+'}${Math.abs(temps) / 1000} s`;
  element.className = gagne ? 'gain' : '';
  void element.offsetWidth; // relance l'animation si la précédente n'est pas finie
  element.classList.add('visible');
}

function afficherRetour(texte, genre = '') {
  $('retour').textContent = texte;
  $('retour').className = genre;
}

function afficherErreur() {
  const possible = pointsPour(partie.erreurs), essai = mode === 'pointer' ? 'clic' : 'essai';
  afficherRetour(possible ? `Non. Le prochain ${essai} vaut ${formaterPoints(possible)} point.` : 'Non. Cette rue ne rapporte plus de point.', 'faux');
}

function afficherIndice() {
  const indice = partie.indice;
  const element = $('indice');
  element.replaceChildren();
  if (!indice) return;
  const [avant, apres] = {
    'debut': ['Le nom commence par ', ''],
    'nom-entier': ['Le nom est ', '. Il manque le type de voie.'],
    'reponse': ['La réponse est ', '. Écrivez-la pour continuer.'],
  }[indice.etape];
  const fort = document.createElement('strong');
  fort.textContent = indice.texte;
  element.append(avant, fort, apres);
}

// Modes où les rues rebaptisées récemment portent leur ancien nom.
const avecAnciensNoms = m => m === 'choisir' || m === 'pointer';

// Dans le bilan de ces modes, on rappelle l'ancien nom vu pendant la partie.
function nomDuBilan(rue) {
  const propose = nomPropose(rue);
  return avecAnciensNoms(mode) && propose !== rue.nom ? `${rue.nom} (ancien nom : ${propose})` : rue.nom;
}

// --- Choix de la zone ---

const GROUPES = [
  ['Casernes', 'Alentours des casernes'],
  ['Grands axes', 'Grands axes'],
  ['Genève', 'Ville de Genève, par quartier'],
  ['Communes', 'Communes'],
];

function choisirZone(message = '') {
  const liste = creer('div', { className: 'zones' });
  const recherche = creer('input', { type: 'search', placeholder: 'Rechercher une zone', autocomplete: 'off' });
  recherche.setAttribute('aria-label', 'Rechercher une zone');
  const afficherListe = () => {
    // Le « x » évite que « ch » ou « av », en début de texte, soient lus comme « chemin » ou « avenue ».
    const simple = texte => simplifier(`x ${texte}`).slice(1);
    const cherche = simple(recherche.value);
    const trouvees = ZONES.filter(z => simple(`${z.groupe} ${z.nom} ${z.precision ?? ''}`).includes(cherche));
    liste.replaceChildren(...GROUPES.flatMap(([groupe, titre]) => {
      const zones = trouvees.filter(z => z.groupe === groupe);
      return zones.length ? [creer('h3', { textContent: titre }), ...zones.map(boutonZone)] : [];
    }));
    if (!trouvees.length) liste.append(creer('p', { textContent: 'Aucune zone ne porte ce nom.' }));
  };
  recherche.oninput = afficherListe;
  afficherListe();
  ouvrirEcran('Quelle zone voulez-vous apprendre ?', [...(message ? [message] : []), recherche, liste],
    zone ? [['Annuler', montrerAccueil]] : []);
  // Sur téléphone, ne pas ouvrir le clavier tout de suite : il cacherait la liste.
  (matchMedia('(pointer: coarse)').matches ? $('ecran-titre') : recherche).focus();
}

function boutonZone({ id, nom, precision, rues }) {
  const enCours = Object.keys(MODES).some(m => Sauvegarde.existe(id, m));
  const details = [precision, `${rues} rues`, enCours ? 'partie en cours' : ''].filter(Boolean).join(' · ');
  return creer('button', { type: 'button', className: 'discret', onclick: () => ouvrirZone(id) }, nom, creer('small', { textContent: details }));
}

async function ouvrirZone(id) {
  if (zone?.id !== id) {
    ouvrirEcran('Chargement…', [], []);
    try {
      zone = await lireZone(id);
    } catch (erreur) {
      console.error(erreur);
      choisirZone('Cette zone n’a pas pu se charger. Vérifiez votre connexion internet, puis réessayez.');
      return;
    }
    $('zone').textContent = zone.nom;
    document.title = `${zone.nom} – Les rues de Genève`;
    carte.afficher(zone);
    Sauvegarde.ecrireZone(id);
  }
  montrerAccueil();
}

// --- Fenêtre d'accueil, de pause et de confirmation ---

// Chaque bouton : [texte, action, précision facultative affichée en dessous].
function ouvrirEcran(titre, lignes, boutons, { empiles = false } = {}) {
  $('ecran-titre').textContent = titre;
  $('ecran-texte').replaceChildren(...lignes.map(l => (l instanceof Node ? l : creer('p', { textContent: l }))));
  $('ecran-boutons').className = empiles ? 'empiles' : '';
  $('ecran-boutons').replaceChildren(...boutons.map(([texte, action, precision], i) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: texte });
    if (precision) b.append(Object.assign(document.createElement('small'), { textContent: precision }));
    if (i > 0 || empiles) b.className = 'discret';
    b.onclick = action;
    return b;
  }));
  document.body.classList.toggle('carte-cachee', !!partie && !partie.finie && auTemps(mode));
  if (!$('ecran').open) $('ecran').showModal();
}

function montrerAccueil() {
  quitterPartie();
  Itineraire.quitter();
  ouvrirEcran(zone.nom, [`${zone.rues.length} rues. Choisissez un mode de jeu.`], [
    ...Object.keys(MODES).filter(m => !contreLaMontre(m)).map(m => {
      const enCours = partieEnregistree(m);
      return [MODES[m].titre, () => montrerMode(m), enCours ? `Partie en cours : ${pluriel(enCours.restantes, 'rue')} à jouer` : ''];
    }),
    ['Contre la montre', montrerNiveaux, NIVEAUX.some(partieEnregistree) ? 'Partie en cours' : ''],
    ['Itinéraire', () => Itineraire.choisirCaserne(), 'De la caserne à une adresse du canton'],
    ['Classement', () => montrerClassement(zone.id, mode ?? 'deviner', montrerAccueil)],
    ['Changer de zone', () => choisirZone()],
  ], { empiles: true });
}

function montrerNiveaux() {
  ouvrirEcran('Contre la montre', [
    'Vous avez 1 minute. Chaque rue trouvée vous redonne du temps : trouvez-en le plus possible avant la fin du compte à rebours.',
    'Le début du nom est déjà écrit. Écrivez la suite : dès que le nom est juste, la rue suivante arrive, sans appuyer sur Entrée. Une erreur ne coûte rien.',
    '« Passer » donne la réponse et passe à la suite : −5 secondes. Il n’y a pas d’indice.',
    'Pour une rue rebaptisée, l’ancien nom est aussi accepté.',
    REGLE_NOM,
    'Le compte à rebours démarre dès que vous choisissez un niveau.',
  ], [
    ...NIVEAUX.map(m => {
      const enCours = partieEnregistree(m);
      return [MODES[m].niveau, () => montrerMode(m),
        `+${new MODES[m].classe([]).gain / 1000} secondes par rue trouvée${enCours ? `. Partie en cours : ${pluriel(enCours.score, 'rue')}` : ''}`];
    }),
    ['Autre mode', montrerAccueil],
  ], { empiles: true });
}

function montrerMode(m) {
  mode = m;
  const enCours = partieEnregistree(mode);
  const autreMode = ['Autre mode', montrerAccueil];
  if (!enCours && contreLaMontre(mode)) { nouvellePartie(); return; } // les règles sont sur l'écran des niveaux
  if (!enCours) {
    ouvrirEcran(MODES[mode].titre, [...MODES[mode].regles, REGLE_NOM], [['Commencer', nouvellePartie], autreMode]);
    return;
  }
  ouvrirEcran('Reprendre la partie ?', [
    `${MODES[mode].titre}, ${zone.nom} : il reste ${pluriel(enCours.restantes, 'rue')} sur ${zone.rues.length}.`,
    `${auTemps(mode) ? 'Rues trouvées' : 'Score'} : ${formaterPoints(enCours.score)}. ${contreLaMontre(mode) ? `Temps restant : ${formaterDuree(enCours.reste())}` : `Temps : ${formaterDuree(enCours.duree)}`}${enCours.penalites ? ', pénalités comprises' : ''}.`,
  ], [
    ['Reprendre', () => lancer(enCours)],
    ['Nouvelle partie', () => demanderRecommencer(() => montrerMode(mode))],
    autreMode,
  ]);
}

function demanderRecommencer(annuler) {
  ouvrirEcran('Recommencer à zéro ?', ['La partie en cours sera effacée : score, temps et rues trouvées.'], [
    ['Recommencer', nouvellePartie],
    ['Annuler', annuler],
  ]);
}

function mettreEnPause() {
  if (!partie || partie.finie || reprisA === null) return;
  arreterChrono();
  enregistrer();
  afficherCompteurs();
  ouvrirEcran('Pause', [
    'Le chronomètre est arrêté.',
    'Vous pouvez fermer la page ou changer de mode : la partie est enregistrée dans ce navigateur.',
  ], [['Reprendre', reprendre], ['Changer de mode', montrerAccueil]]);
}

function demanderAbandon() {
  arreterChrono();
  enregistrer();
  ouvrirEcran('Abandonner la partie ?', [
    'Toutes les rues seront révélées, avec leur nom. La partie sera perdue et n’entrera pas dans le classement.',
  ], [
    ['Abandonner', () => { partie.abandonnee = true; $('ecran').close(); terminer(); }],
    ['Continuer la partie', reprendre],
  ]);
}

// --- Bilan ---

function montrerBilan(place) {
  const abandon = partie.abandonnee;
  $('bilan-titre').textContent = abandon ? 'Partie abandonnée' : partie.tempsEcoule ? 'Temps écoulé' : 'Partie terminée';
  $('bilan-score').textContent = contreLaMontre(mode)
    ? `Rues trouvées : ${partie.score} sur ${partie.ordre.length}, en ${formaterDuree(partie.duree)}.`
    : mode === 'quick'
    ? `Temps : ${formaterDuree(partie.duree)}${partie.penalites ? `, dont ${formaterDuree(partie.penalites)} de pénalités` : ''}. Rues trouvées : ${partie.score} sur ${partie.ordre.length}.`
    : `${pluriel(partie.score, 'point')} sur ${partie.ordre.length}, en ${formaterDuree(partie.duree)}`;
  $('bilan-place').textContent = abandon ? 'Une partie abandonnée n’entre pas dans le classement.'
    : place === 1 ? `${MODES[mode].titre} : c’est votre meilleure partie !`
    : `${MODES[mode].titre} : ${rang(place)} place de votre classement.`;
  // Compte à rebours terminé : on donne le nom de la rue que le joueur cherchait.
  if (partie.derniere) $('bilan-place').textContent += ` La dernière rue était : ${partie.derniere.nom}.`;

  bilan = new Map(partie.bilan().map(({ rue, etat }) => [rue, etat]));
  choisie = null;
  bilan.forEach((etat, rue) => carte.colorer(rue, etat));
  // Ordre alphabétique du nom propre : « Rue Ancienne » se range à A.
  const nomPropre = rue => rue.nom.slice(rue.prefixe.length) || rue.nom;
  const rues = [...bilan.keys()].sort((a, b) => nomPropre(a).localeCompare(nomPropre(b), 'fr'));
  const pasJouees = partie.restantes && !contreLaMontre(mode) ? `, dont ${partie.restantes} pas encore jouées` : '';
  $('bilan-listes').replaceChildren(...[
    ['manquee', 'Non trouvées', pasJouees],
    ['tardive', MODES[mode].bilan?.tardive ?? 'Trouvées après plus de 3 essais', ''],
    ['trouvee', MODES[mode].bilan?.trouvee ?? 'Trouvées en 3 essais au maximum', ''],
    ['neutre', 'Pas affichées', ''], // « Contre la montre » : rues que le joueur n'a pas eu le temps de voir
  ].flatMap(([etat, titre, precision]) => {
    const liste = rues.filter(r => bilan.get(r) === etat);
    if (!liste.length) return [];
    const ul = creer('ul', {}, ...liste.map(rue => {
      const b = creer('button', { type: 'button', textContent: nomDuBilan(rue), onclick: () => montrerRueDuBilan(rue) });
      b.style.setProperty('--couleur', `var(--${etat === 'neutre' ? 'bord-rue' : etat})`);
      return creer('li', {}, b);
    }));
    return [creer('h3', { textContent: `${titre} : ${liste.length}${precision}` }), ul];
  }));
  $('bilan').hidden = false;
  $('bilan').scrollTop = 0;
  $('bilan-titre').focus();
}

// position : endroit touché sur la carte, absent si le joueur a choisi la rue dans la liste.
function montrerRueDuBilan(rue, position) {
  if (choisie) carte.colorer(choisie, bilan.get(choisie));
  choisie = rue;
  carte.colorer(rue, 'cherchee', true); // en bleu, pour ressortir parmi les vertes et les rouges
  if (!position) carte.rendreVisible(rue);
  carte.montrerNom(rue, position);
  for (const b of $('bilan-listes').querySelectorAll('button')) {
    const celle = b.textContent === nomDuBilan(rue);
    b.toggleAttribute('aria-current', celle);
    if (position && celle) b.scrollIntoView({ block: 'center' });
  }
}

function toucherBilan({ position, metresParPixel, auDoigt }) {
  const { proche, distance } = rueLaPlusProche(zone.rues, position);
  if (distance <= PRECISION[auDoigt ? 'doigt' : 'souris'].tolerance * metresParPixel) montrerRueDuBilan(proche, position);
}

// --- Classement ---

function montrerClassement(id, m, retour, message = '') {
  const tout = Classement.lireTout();
  const scores = tout[`${id}:${m}`] ?? [];
  // On peut consulter la zone ouverte et toutes celles où une partie a été terminée.
  const zones = ZONES.filter(z => z.id === zone.id || z.id === id || Object.keys(MODES).some(autre => tout[`${z.id}:${autre}`]));
  const choixZone = creer('select', { onchange: () => montrerClassement(choixZone.value, m, retour) },
    ...zones.map(z => creer('option', { value: z.id, textContent: z.nom, selected: z.id === id })));
  choixZone.setAttribute('aria-label', 'Zone');
  const choixMode = creer('select', { onchange: () => montrerClassement(id, choixMode.value, retour) },
    ...Object.keys(MODES).map(autre => creer('option', { value: autre, textContent: MODES[autre].titre, selected: autre === m })));
  choixMode.setAttribute('aria-label', 'Mode de jeu');
  const auPlusRapide = m === 'quick'; // classé au temps, sans points
  const cellules = (balise, textes) => textes.map(textContent => creer(balise, { textContent }));
  const tableau = creer('div', { className: 'tableau' }, creer('table', {},
    creer('thead', {}, creer('tr', {}, ...cellules('th', auPlusRapide ? ['Place', 'Temps', 'Non trouvées', 'Date'] : ['Place', contreLaMontre(m) ? 'Trouvées' : 'Points', 'Durée', 'Date']))),
    creer('tbody', {}, ...scores.map((s, i) => creer('tr', { className: s.date === dernierScore ? 'nouvelle' : '' }, ...cellules('td', [
      i + 1,
      ...(auPlusRapide ? [formaterDuree(s.duree), `${s.sur - s.points} sur ${s.sur}`] : [`${formaterPoints(s.points)} sur ${s.sur}`, formaterDuree(s.duree)]),
      new Date(s.date).toLocaleDateString('fr-CH'),
    ]))))));
  ouvrirEcran('Classement', [
    choixZone,
    choixMode,
    scores.length ? tableau : 'Aucune partie terminée dans cette zone et ce mode pour l’instant.',
    ...(message ? [creer('p', { className: 'info', role: 'status' }, message)] : []),
  ], [
    ['Fermer', retour],
    ['Exporter', () => exporterClassement(id, m, retour)],
    ['Importer', () => { $('fichier').onchange = () => importerClassement(id, m, retour); $('fichier').click(); }],
  ]);
}

function exporterClassement(id, m, retour) {
  const tout = Classement.lireTout();
  if (!Object.keys(tout).length) { montrerClassement(id, m, retour, 'Il n’y a encore rien à exporter.'); return; }
  const adresse = URL.createObjectURL(new Blob([ecrireFichierClassement(tout)], { type: 'application/json' }));
  creer('a', { href: adresse, download: 'classement-rues-geneve.json' }).click();
  setTimeout(() => URL.revokeObjectURL(adresse), 10000);
  montrerClassement(id, m, retour, 'Le fichier « classement-rues-geneve.json » contient tous vos classements. Gardez-le pour les réimporter ici ou sur un autre appareil.');
}

async function importerClassement(id, m, retour) {
  const [fichier] = $('fichier').files;
  if (!fichier) return;
  const texte = await fichier.text().catch(() => '');
  $('fichier').value = ''; // permet de choisir deux fois de suite le même fichier
  const ajoutees = Classement.importer(texte);
  montrerClassement(id, m, retour, ajoutees === null ? 'Ce fichier n’est pas un classement de ce jeu. Rien n’a été modifié.'
    : ajoutees === 0 ? 'Toutes les parties de ce fichier étaient déjà dans vos classements.'
    : ajoutees === 1 ? '1 partie ajoutée à vos classements.' : `${ajoutees} parties ajoutées à vos classements, toutes zones et tous modes confondus.`);
}
// --- Déroulement commun aux modes ---

function montrerJeu(visible) {
  $('compteurs').hidden = $('reponse').hidden = !visible;
  montrerCommandes(visible);
  $('bilan').hidden = true;
  bilan = choisie = null;
  carte.cacherNom();
}

function montrerCommandes(visible) {
  $('recommencer').hidden = $('abandonner').hidden = $('pause').hidden = !visible;
}

function quitterPartie() {
  if (!partie) return;
  arreterChrono();
  enregistrer();
  partie = revelee = null;
  carte.effacerCouleurs();
  carte.modePointage(false);
  montrerJeu(false);
  carte.recadrer();
}

function nouvellePartie() {
  lancer(new MODES[mode].classe(zone.rues));
}

function lancer(nouvelle) {
  partie = nouvelle;
  revelee = null;
  carte.effacerCouleurs();
  partie.resultats.forEach((erreurs, i) => carte.colorer(partie.ordre[i], partie.etatPour(erreurs)));
  afficherRetour('');
  $('titre-score').textContent = auTemps(mode) ? 'Trouvées' : 'Score';
  $('ajustement').classList.remove('visible');
  $('texte-reveler').textContent = contreLaMontre(mode) ? 'Passer' : 'Révéler';
  $('cout-reveler').textContent = contreLaMontre(mode) ? ` −${PERTE_PASSER / 1000} s` : ` +${PENALITE_REVELEE / 1000} s`;
  $('demander-indice').hidden = contreLaMontre(mode);
  $('saisie').value = '';
  $('reponse').dataset.mode = auTemps(mode) ? 'quick' : mode; // même présentation pour les modes au temps
  carte.modePointage(mode === 'pointer');
  montrerJeu(true);
  carte.recadrer();
  montrerRueEnCours();
  reprendre();
  enregistrer();
}

function reprendre() {
  $('ecran').close();
  if (!partie.terminee) reprisA = performance.now();
  afficherCompteurs();
  placerCurseur();
}

function placerCurseur() {
  if (revelee) $('valider').focus();
  else if (mode === 'deviner' || auTemps(mode)) $('saisie').focus();
}

function montrerRueEnCours() {
  carte.cacherNom();
  $('reveler').disabled = false;
  if (mode === 'deviner') {
    colorerRueEnCours();
    afficherIndice();
    $('valider').textContent = 'Valider';
    $('saisie').placeholder = 'Type de voie et nom';
    $('saisie').readOnly = false;
    $('valider').hidden = false;
  } else if (auTemps(mode)) {
    carte.colorer(partie.rue, 'cherchee', true);
    afficherIndice();
    $('prefixe').textContent = partie.rue.prefixe;
    $('saisie').placeholder = partie.rue.prefixe ? 'suite du nom' : 'Nom complet';
    $('saisie').readOnly = false;
    $('demander-indice').disabled = !partie.indicePossible;
    $('valider').hidden = true;
  } else if (mode === 'choisir') {
    carte.colorer(partie.rue, 'cherchee', true);
    afficherChoix();
    $('valider').textContent = 'Continuer'; // caché, mais sa place est réservée
    $('valider').hidden = true;
  } else {
    // Surtout ne pas déplacer la carte : cela trahirait la réponse.
    $('cible-nom').textContent = nomALocaliser(partie.rue, zone.rues);
    $('valider').hidden = true;
  }
  afficherCompteurs();
  if (mode !== 'pointer') carte.centrer(partie.rue);
}

function reveler() {
  if (reprisA === null || revelee) return;
  if (auTemps(mode)) { passerRue(); return; }
  const { rue } = partie.reveler();
  const renommee = nomPropose(rue) === rue.nom ? '' : ` Elle s’appelle aujourd’hui ${rue.nom}.`;
  montrerReponse(rue, mode === 'deviner' ? `C’était : ${rue.nom}. 0 point.` : `La rue est en rouge sur la carte. 0 point.${renommee}`);
}

// Rue non trouvée : elle s'affiche en rouge, et le joueur clique sur « Continuer » quand il est prêt.
function montrerReponse(rue, texte) {
  revelee = rue;
  carte.colorer(rue, 'manquee', true);
  afficherRetour(texte, 'manquee');
  $('indice').replaceChildren();
  $('saisie').value = '';
  $('saisie').readOnly = true;
  $('valider').textContent = 'Continuer';
  $('valider').hidden = false;
  $('reveler').disabled = true;
  placerCurseur();
  dernierEnvoi = performance.now();
  if (partie.terminee) {
    arreterChrono();
    montrerCommandes(false); // il ne reste qu'à cliquer sur « Continuer » pour voir le bilan
  } else {
    enregistrer();
  }
  afficherCompteurs();
  if (mode === 'pointer') carte.rendreVisible(rue); else carte.centrer(rue);
}

function continuer() {
  carte.colorer(revelee, 'manquee');
  revelee = null;
  afficherRetour('');
  if (partie.terminee) { terminer(); return; }
  montrerRueEnCours();
  placerCurseur();
}

function rueTrouvee({ rue, etat, points, ancienNom }) {
  carte.colorer(rue, etat);
  // Réponse donnée avec l'ancien nom : on rappelle le nom actuel.
  const nom = nomEtActuel(avecAnciensNoms(mode) ? nomPropose(rue) : ancienNom ?? rue.nom, rue);
  afficherRetour(`${etat === 'manquee' ? '' : 'Oui, '}${nom}${auTemps(mode) ? '' : ` : ${pluriel(points, 'point')}`}.`, etat);
  if (partie.terminee) terminer(); else { montrerRueEnCours(); enregistrer(); }
}

function terminer() {
  arreterChrono();
  revelee = null;
  carte.cacherNom();
  Sauvegarde.effacer(zone.id, mode);
  let place = null;
  if (!partie.abandonnee) {
    dernierScore = new Date().toISOString();
    place = Classement.ajouter(zone.id, mode, { points: partie.score, sur: partie.ordre.length, duree: Math.round(partie.duree), date: dernierScore });
  }
  carte.modePointage(false);
  montrerJeu(false);
  montrerBilan(place);
  carte.recadrer();
}

// Vrai si le joueur peut répondre. Un double clic ou deux appuis sur Entrée ne comptent qu'une fois.
function peutRepondre() {
  return reprisA !== null && !revelee && performance.now() - dernierEnvoi >= 300;
}

// --- Mode « Deviner le nom » ---

// Bleu tant que la rue est à deviner, rouge dès que la réponse complète est affichée.
function colorerRueEnCours() {
  carte.colorer(partie.rue, partie.aRecopier ? 'manquee' : 'cherchee', true);
  $('reveler').disabled = partie.aRecopier;
}

function valider(evenement) {
  evenement.preventDefault();
  if (revelee) {
    if (performance.now() - dernierEnvoi >= 300) continuer();
    return;
  }
  if (auTemps(mode)) {
    // La touche Entrée est inutile ici, mais un nom faux mérite une réponse.
    if (reprisA !== null && $('saisie').value.trim()) afficherRetour('Ce n’est pas encore le bon nom.', 'faux');
    return;
  }
  if (mode !== 'deviner' || !peutRepondre()) return;
  const resultat = partie.repondre($('saisie').value);
  if (resultat.type === 'ignore') return;
  dernierEnvoi = performance.now();
  if (resultat.type === 'faux') {
    afficherErreur();
    afficherIndice();
    colorerRueEnCours();
    $('saisie').select();
    enregistrer();
    return;
  }
  $('saisie').value = '';
  rueTrouvee(resultat);
}

// Tous les modes : toucher une rue déjà colorée affiche son nom à cet endroit, sans rien changer à la partie.
function revoirNom({ position, metresParPixel, auDoigt }) {
  const { tolerance, marge } = PRECISION[auDoigt ? 'doigt' : 'souris'];
  const precision = {
    tolerance: tolerance * metresParPixel,
    marge: marge * metresParPixel,
    dejaJouees: new Set(partie.ordre.slice(0, partie.resultats.length).map(r => r.nom)),
  };
  // « Localiser la rue » : près d'un carrefour, ce clic peut être une réponse. Elle passe avant le nom.
  const repond = mode === 'pointer' && !revelee && trouverRueVisee(zone.rues, partie.rue, position, precision).type === 'rue';
  const rue = repond ? null : rueDejaJouee(zone.rues, position, precision);
  if (!rue) { carte.cacherNom(); return; }
  carte.montrerNom(rue, position, nomEtActuel(avecAnciensNoms(mode) ? nomPropose(rue) : rue.nom, rue));
  // À la souris, on peut continuer à écrire tout de suite. Au doigt, on ne rouvre pas le clavier.
  if (!auDoigt) placerCurseur();
}

// --- Mode « Localiser la rue » ---

// Précision du clic, en pixels : plus large au doigt qu'à la souris.
const PRECISION = {
  souris: { tolerance: 10, marge: 4 },
  doigt: { tolerance: 22, marge: 9 },
};

function pointer({ position, metresParPixel, auDoigt }) {
  if (mode !== 'pointer' || !partie || !peutRepondre()) return;
  dernierEnvoi = performance.now();
  const { tolerance, marge } = PRECISION[auDoigt ? 'doigt' : 'souris'];
  const visee = trouverRueVisee(zone.rues, partie.rue, position, {
    tolerance: tolerance * metresParPixel,
    marge: marge * metresParPixel,
    dejaJouees: new Set(partie.ordre.slice(0, partie.resultats.length).map(r => r.nom)),
  });
  const resultat = partie.repondre(visee);
  if (resultat.type === 'ignore') {
    afficherRetour(visee.type === 'deja' ? 'Cette rue est déjà jouée. Ce clic ne compte pas.' : 'Aucune rue à cet endroit. Ce clic ne compte pas.');
  } else if (resultat.type === 'faux') {
    carte.clignoter(visee.rue);
    afficherErreur();
    enregistrer();
  } else {
    rueTrouvee(resultat);
  }
}

// --- Mode « Choisir le nom » ---

function afficherChoix() {
  $('choix').replaceChildren(...partie.choix.map(nom => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'discret', textContent: nomPropose({ nom }) });
    b.onclick = () => choisir(nom);
    return b;
  }));
}

function choisir(nom) {
  if (!peutRepondre()) return;
  const resultat = partie.repondre(nom);
  if (resultat.type === 'ignore') return;
  dernierEnvoi = performance.now();
  if (resultat.type === 'juste') { rueTrouvee(resultat); return; }
  for (const b of $('choix').children) {
    b.disabled = true;
    if (b.textContent === nomPropose(resultat.rue)) b.classList.add('juste');
    else if (b.textContent === nomPropose({ nom })) b.classList.add('faux');
  }
  montrerReponse(resultat.rue, `Non, c’était : ${nomEtActuel(nomPropose(resultat.rue), resultat.rue)}. 0 point.`);
}

// --- Modes « Quick guess » et « Contre la montre » ---

// À chaque lettre écrite : dès que le nom est juste, on passe à la rue suivante.
function ecrire() {
  if (!auTemps(mode) || reprisA === null || verifierTempsEcoule()) return;
  const resultat = partie.repondre($('saisie').value);
  if (resultat.type === 'ignore') return;
  $('saisie').value = '';
  if (contreLaMontre(mode)) montrerAjustement(partie.gain, true);
  rueTrouvee(resultat);
}

// « Contre la montre » : termine la partie si le compte à rebours est à zéro. Renvoie vrai dans ce cas.
function verifierTempsEcoule() {
  if (reprisA === null || !contreLaMontre(mode) || partie.reste(dureeActuelle()) > 0) return false;
  arreterChrono();
  partie.finir();
  terminer();
  return true;
}

function demanderIndice() {
  if (mode !== 'quick' || reprisA === null) return;
  if (partie.demanderIndice()) {
    montrerAjustement(PENALITE_INDICE);
    afficherIndice();
    afficherCompteurs();
    $('demander-indice').disabled = !partie.indicePossible;
    enregistrer();
  }
  placerCurseur();
}

// Rue non trouvée : pas d'arrêt, son nom reste écrit en rouge pendant qu'on cherche la suivante.
function passerRue() {
  if (!peutRepondre() || verifierTempsEcoule()) return; // un double clic ne passe qu'une rue
  dernierEnvoi = performance.now();
  enregistrer(); // met la durée à jour : « Contre la montre » vérifie s'il reste assez de temps
  const { rue } = partie.reveler();
  $('saisie').value = '';
  carte.colorer(rue, 'manquee');
  afficherRetour(`C’était : ${rue.nom}.`, 'manquee');
  montrerAjustement(contreLaMontre(mode) ? -PERTE_PASSER : PENALITE_REVELEE);
  if (partie.terminee) { terminer(); return; }
  montrerRueEnCours();
  enregistrer();
  placerCurseur();
}

// --- Démarrage ---

function demarrer() {
  try {
    if (typeof L === 'undefined') throw new Error('Leaflet non chargé');
    carte = new CarteMuette('carte');
  } catch (erreur) {
    console.error(erreur);
    $('message').textContent = 'La carte n’a pas pu se charger. Vérifiez votre connexion internet, puis rechargez la page.';
    $('message').hidden = false;
    return;
  }

  $('reponse').addEventListener('submit', valider);
  $('reveler').addEventListener('click', reveler);
  $('saisie').addEventListener('input', ecrire);
  $('demander-indice').addEventListener('click', demanderIndice);
  $('ecran').addEventListener('close', () => document.body.classList.remove('carte-cachee'));
  // La touche Entrée continue la partie même si le joueur a cliqué ailleurs entre-temps.
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && revelee && reprisA !== null && !e.target.closest('button, input, a')) valider(e);
  });
  $('pause').addEventListener('click', mettreEnPause);
  $('abandonner').addEventListener('click', demanderAbandon);
  $('rejouer').addEventListener('click', nouvellePartie);
  $('changer-mode').addEventListener('click', montrerAccueil);
  $('voir-classement').addEventListener('click', () => montrerClassement(zone.id, mode, () => $('ecran').close()));
  $('recommencer').addEventListener('click', () => { arreterChrono(); enregistrer(); demanderRecommencer(reprendre); });
  $('ecran').addEventListener('cancel', e => e.preventDefault()); // la touche Échap ne ferme pas la fenêtre
  carte.surClic(clic => {
    if (Itineraire.partie) { Itineraire.toucher(clic); return; }
    if (bilan) { toucherBilan(clic); return; }
    if (partie) revoirNom(clic); // avant la réponse : une rue trouvée par ce clic ne compte pas encore
    pointer(clic);
  });
  Itineraire.demarrer();
  carte.surChangementDeTaille(() => {
    if (Itineraire.partie) return;
    const rue = revelee ?? choisie ?? (bilan || mode === 'pointer' ? null : partie?.rue);
    if (!rue) return;
    if (bilan || mode === 'pointer') carte.rendreVisible(rue); else carte.centrer(rue, { siHorsEcran: true });
  });

  // Quitter l'onglet ou l'application met la partie en pause.
  document.addEventListener('visibilitychange', () => { if (document.hidden) mettreEnPause(); });
  window.addEventListener('pagehide', enregistrer);
  setInterval(() => { if (reprisA !== null && !verifierTempsEcoule()) afficherTemps(); }, 100);
  setInterval(() => { if (reprisA !== null) enregistrer(); }, 5000);

  // Clavier du téléphone ouvert : il reste peu de hauteur, la présentation se resserre (voir style.css).
  const vue = window.visualViewport;
  const resserrer = () => {
    const hauteur = vue?.height ?? innerHeight;
    // Sur un grand téléphone, il reste plus de 480 pixels au-dessus du clavier.
    const clavier = ['saisie', 'trajet-saisie'].includes(document.activeElement?.id) && matchMedia('(pointer: coarse)').matches;
    document.body.classList.toggle('serre', hauteur < (clavier ? 620 : 480));
  };
  resserrer();
  // Toucher un bouton pendant qu'on écrit ne doit pas refermer le clavier.
  $('reponse').addEventListener('mousedown', e => {
    if (e.target.closest('button') && document.activeElement === $('saisie')) e.preventDefault();
  });
  // Sur iPhone, le clavier recouvre la page : on réduit le jeu à la partie encore visible.
  vue?.addEventListener('resize', () => {
    document.body.style.height = `${vue.height}px`;
    resserrer();
    window.scrollTo(0, 0);
  });

  const derniere = Sauvegarde.lireZone();
  if (ZONES.some(z => z.id === derniere)) ouvrirZone(derniere); else choisirZone();
}

demarrer();
