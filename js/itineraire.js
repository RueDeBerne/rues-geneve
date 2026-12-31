// Mode « Itinéraire » : le réseau de routes vu par un camion de pompiers, et les règles d'une partie.
// Ni carte, ni affichage dans ce fichier. Données : donnees/itineraires.js (voir outils/preparer-itineraires.ps1).

const TRAJETS_PAR_PARTIE = 10;
const RUES_PAR_TRAJET = [3, 25];   // un trajet tiré au sort compte au moins et au plus ce nombre de rues, départ compris
const ECART = 40;                  // mètres d'une autre rue (place, carrefour) que l'on traverse sans devoir la nommer
const ECART_SANS_NOM = 400;        // idem pour un passage qui n'a pas de nom
const ECART_OUVRAGE = 250;         // idem pour un pont, une place ou un carrefour quand on retrouve la même rue de l'autre côté
const OUVRAGE = /^(Ponts?|Passerelle|Viaduc|Tunnel|Tranchée|Carrefour|Rond-point|Place) /i;
const CHANGER_DE_RUE = 6;          // secondes : à durée presque égale, le trajet conseillé garde la même rue

// Pourquoi le camion ne passe pas (mêmes numéros dans outils/PreparateurItineraires.cs).
const RAISONS = {
  1: 'limite de poids inférieure à 18 tonnes',
  2: 'passage trop bas ou trop étroit pour le camion',
  3: 'zone piétonne ou piste cyclable',
  4: 'accès réservé aux ayants droit',
  5: 'circulation interdite',
  6: 'chemin de terre ou sentier',
  sens: 'sens unique ou carrefour qui ne le permet pas dans ce sens',
};

class Reseau {
  constructor({ date, origine, voies, casernes, troncons, adresses }) {
    this.date = date;
    this.version = [date, troncons.length, adresses.length].join('/'); // une partie enregistrée ne vaut que pour ces données
    this.voies = voies.map(([nom, prefixe], id) => ({ id, nom, prefixe, troncons: [] }));
    this.troncons = troncons.map(([a, b, voie, sens, raison, vitesse, longueur, points], id) => {
      let est = 0, nord = 0;
      const trace = [];
      for (let i = 0; i < points.length; i += 2) {
        est += points[i];
        nord += points[i + 1];
        trace.push([origine[1] + nord / 10, origine[0] + est / 10]); // [nord, est], comme dans les zones
      }
      // Le tarif d'un passage sans nom est réduit pour pouvoir être comparé à ECART.
      return { id, a, b, voie, sens, raison, longueur, trace, duree: longueur * 3.6 / vitesse, ecart: voie < 0 ? longueur * ECART / ECART_SANS_NOM : longueur };
    });
    this.sorties = new Map(); // carrefour → tronçons que l'on peut prendre : { vers, t }
    this.voisins = new Map(); // carrefour → tous les tronçons qui y touchent, même interdits
    const ajouter = (index, noeud, valeur) => { if (index.has(noeud)) index.get(noeud).push(valeur); else index.set(noeud, [valeur]); };
    for (const t of this.troncons) {
      if (t.voie >= 0) this.voies[t.voie].troncons.push(t);
      if (t.sens & 1) ajouter(this.sorties, t.a, { vers: t.b, t });
      if (t.sens & 2) ajouter(this.sorties, t.b, { vers: t.a, t });
      ajouter(this.voisins, t.a, { vers: t.b, t });
      ajouter(this.voisins, t.b, { vers: t.a, t });
    }
    this.parNom = new Map(); // nom simplifié → [{ voie, nom }], nom actuel d'abord, puis anciens noms
    for (const voie of this.voies) ajouter(this.parNom, simplifier(voie.nom), { voie, nom: voie.nom });
    for (const voie of this.voies) for (const nom of ANCIENS_NOMS[voie.nom] ?? []) ajouter(this.parNom, simplifier(nom), { voie, nom });
    const autoroute = this.voies.find(v => v.nom === 'Autoroute');
    if (autoroute) for (const nom of ['A1', 'A1a', 'Autoroute A1', 'Autoroute A1a', 'L’autoroute']) ajouter(this.parNom, simplifier(nom), { voie: autoroute, nom: autoroute.nom });
    const adresse = ([numero, voie, troncon, est, nord]) => ({ numero, voie: this.voies[voie], troncon: this.troncons[troncon], position: [nord, est] });
    this.casernes = casernes.map(adresse);
    this.adresses = adresses.map(([caserne, numero, voie, commune, ...lieu], id) => ({ id, caserne, commune, ...adresse([numero, voie, ...lieu]) }));
  }

  // Une « position » est l'ensemble des carrefours que le camion peut atteindre sans quitter la rue où il est :
  // Map carrefour → durée depuis le départ, en secondes.

  // Carrefours d'où part un tronçon de la rue, à moins de ECART mètres. liens : this.sorties, ou this.voisins pour ignorer les interdictions.
  portes(depuis, voie, liens = this.sorties, memeRue = false) {
    const vus = new Map([...depuis].map(([noeud, duree]) => [noeud, { ecart: 0, duree }]));
    const file = [...vus.keys()], portes = new Map();
    for (let i = 0; i < file.length; i++) {
      const ici = vus.get(file[i]);
      for (const { vers, t } of liens.get(file[i]) ?? []) {
        if (t.voie === voie.id) { portes.set(file[i], ici.duree); continue; }
        const ecart = ici.ecart + t.ecart * (memeRue && t.voie >= 0 && OUVRAGE.test(this.voies[t.voie].nom) ? ECART / ECART_OUVRAGE : 1);
        if (ecart > ECART || ecart >= (vus.get(vers)?.ecart ?? Infinity)) continue;
        vus.set(vers, { ecart, duree: ici.duree + t.duree });
        file.push(vers);
      }
    }
    return portes;
  }

  // Position après être entré dans la rue, ou null si c'est impossible.
  entrer(depuis, voie) {
    const position = new Map();
    let file = [...this.portes(depuis, voie)];
    while (file.length) {
      for (let i = 0; i < file.length; i++) {
        const [noeud, duree] = file[i];
        if (duree >= (position.get(noeud) ?? Infinity)) continue;
        position.set(noeud, duree);
        for (const { vers, t } of this.sorties.get(noeud) ?? []) if (t.voie === voie.id) file.push([vers, duree + t.duree]);
      }
      // La rue continue parfois de l'autre côté d'une place ou d'un carrefour.
      file = [...this.portes(position, voie, this.sorties, true)].filter(([noeud]) => !position.has(noeud));
    }
    return position.size ? position : null;
  }

  depart(caserne) {
    const { troncon: t, voie } = this.casernes[caserne - 1];
    const sortie = new Map([...(t.sens & 1 ? [[t.b, 0]] : []), ...(t.sens & 2 ? [[t.a, 0]] : [])]);
    const suite = this.entrer(sortie, voie) ?? new Map();
    for (const [noeud, duree] of sortie) suite.set(noeud, duree);
    return suite;
  }

  arrive(position, { troncon: t }) {
    return (!!(t.sens & 1) && position.has(t.a)) || (!!(t.sens & 2) && position.has(t.b));
  }

  // Réponse du joueur, depuis une position dans la rue « actuelle ».
  // Renvoie { type: 'juste', voie, nom, position }, ou { type: 'vide' | 'inconnue' | 'sans-type' | 'meme' | 'loin' }, ou { type: 'interdite', raison }.
  repondre(position, actuelle, texte) {
    const cle = simplifier(texte);
    if (cle === '') return { type: 'vide' };
    const candidates = this.parNom.get(cle) ?? [];
    for (const { voie, nom } of candidates) {
      if (voie === actuelle) continue;
      const suite = this.entrer(position, voie);
      if (suite) return { type: 'juste', voie, nom, position: suite };
    }
    if (!candidates.length) {
      // Le « x » évite que « ch » ou « av », en début de texte, soient lus comme « chemin » ou « avenue ».
      const oubli = this.voies.some(v => v.prefixe && memeNom(`x ${texte}`, `x ${v.nom.slice(v.prefixe.length)}`));
      return { type: oubli ? 'sans-type' : 'inconnue' };
    }
    if (candidates.some(c => c.voie === actuelle)) return { type: 'meme', voie: actuelle };
    for (const { voie } of candidates) {
      const raison = this.obstacle(position, actuelle, voie);
      if (raison) return { type: 'interdite', voie, raison };
    }
    return { type: 'loin', voie: candidates[0].voie };
  }

  // La rue touche celle où l'on est, mais le camion ne peut pas y entrer : pourquoi ?
  // Renvoie une clé de RAISONS, ou null si la rue ne touche pas celle où l'on est.
  obstacle(position, actuelle, voie) {
    const partout = new Map([...position, ...actuelle.troncons.flatMap(t => [[t.a, 0], [t.b, 0]])]);
    const portes = this.portes(partout, voie, this.voisins);
    if (!portes.size) return null;
    const troncons = [...portes.keys()].flatMap(noeud => this.voisins.get(noeud).map(v => v.t).filter(t => t.voie === voie.id));
    return troncons.some(t => t.sens) ? 'sens' : troncons[0].raison;
  }

  // Suite de rues conseillée depuis une position jusqu'à l'adresse (la plus rapide), ou null.
  conseiller(position, actuelle, adresse) {
    const file = new FileTriee(), vus = new Map(); // un état : carrefour et rue où l'on roule
    const cle = (noeud, voie) => noeud * 10000 + voie;
    const proposer = (noeud, voie, cout, avant, t) => {
      const k = cle(noeud, voie);
      if (cout < (vus.get(k)?.cout ?? Infinity)) { vus.set(k, { noeud, voie, cout, avant, t }); file.ajouter(cout, k); }
    };
    for (const [noeud, duree] of position) proposer(noeud, actuelle.id, duree, null, null);
    let fin = null;
    while (!fin && file.taille) {
      const [cout, k] = file.retirer(), ici = vus.get(k);
      if (cout > ici.cout) continue;
      if (ici.fini) { fin = ici; break; }
      for (const { vers, t } of this.sorties.get(ici.noeud) ?? []) {
        const voie = t.voie < 0 ? ici.voie : t.voie;
        const total = cout + t.duree * (t.voie < 0 ? 3 : 1) + (voie === ici.voie ? 0 : CHANGER_DE_RUE);
        if (t === adresse.troncon) {
          if (total < (vus.get('fin')?.cout ?? Infinity)) { vus.set('fin', { fini: true, voie, cout: total, avant: ici, t }); file.ajouter(total, 'fin'); }
        }
        proposer(vers, voie, total, ici, t);
      }
    }
    if (!fin) return null;
    const suite = []; // { voie, longueur }, du départ à l'arrivée
    for (let e = fin; e; e = e.avant) {
      if (suite[0]?.voie === e.voie) suite[0].longueur += e.t?.longueur ?? 0;
      else suite.unshift({ voie: e.voie, longueur: e.t?.longueur ?? 0 });
    }
    if (suite[0].voie === actuelle.id) suite.shift();
    // On retire les rues, ponts et places que le joueur n'a pas besoin de nommer.
    let liste = suite.map(s => this.voies[s.voie]);
    for (const { voie, longueur } of suite.slice(0, -1)) {
      if (longueur > ECART_OUVRAGE) continue;
      const i = liste.indexOf(this.voies[voie]);
      const courte = liste.filter((_, j) => j !== i).filter((v, j, l) => v !== l[j - 1]);
      if (i >= 0 && this.valable(position, courte, adresse)) liste = courte;
    }
    return this.valable(position, liste, adresse) ? liste : null;
  }

  valable(position, voies, adresse) {
    for (const voie of voies) {
      position = this.entrer(position, voie);
      if (!position) return false;
    }
    return this.arrive(position, adresse);
  }

  // Adresses d'une partie : des rues toutes différentes, à une distance raisonnable.
  tirer(caserne, hasard = Math.random) {
    const depart = this.depart(caserne), { voie } = this.casernes[caserne - 1], rues = new Set([voie]), choisies = [];
    for (const adresse of melanger(this.adresses.filter(a => a.caserne === caserne), hasard)) {
      if (rues.has(adresse.voie)) continue;
      const nombre = (this.conseiller(depart, voie, adresse)?.length ?? 0) + 1;
      if (nombre < RUES_PAR_TRAJET[0] || nombre > RUES_PAR_TRAJET[1]) continue;
      rues.add(adresse.voie);
      choisies.push(adresse);
      if (choisies.length === TRAJETS_PAR_PARTIE) break;
    }
    return choisies;
  }
}

// File d'attente triée : le plus petit coût sort en premier.
class FileTriee {
  tas = [];
  get taille() { return this.tas.length; }
  ajouter(cout, valeur) {
    const { tas } = this;
    let i = tas.length;
    for (; i > 0; ) {
      const parent = (i - 1) >> 1;
      if (tas[parent][0] <= cout) break;
      tas[i] = tas[parent];
      i = parent;
    }
    tas[i] = [cout, valeur];
  }
  retirer() {
    const { tas } = this, premier = tas[0], dernier = tas.pop();
    if (tas.length) {
      let i = 0;
      for (;;) {
        let fils = 2 * i + 1;
        if (fils >= tas.length) break;
        if (fils + 1 < tas.length && tas[fils + 1][0] < tas[fils][0]) fils++;
        if (tas[fils][0] >= dernier[0]) break;
        tas[i] = tas[fils];
        i = fils;
      }
      tas[i] = dernier;
    }
    return premier;
  }
}

// Une partie : 10 trajets, sans points ni temps.
class PartieItineraire {
  constructor(reseau, caserne, adresses = reseau.tirer(caserne)) {
    Object.assign(this, { reseau, caserne, adresses, finis: [] }); // finis : résumé des trajets terminés
    this.commencer();
  }

  get adresse() { return this.adresses[this.finis.length] ?? null; }
  get terminee() { return this.finis.length === this.adresses.length; }
  get position() { return this.etapes.at(-1).position; }
  get rue() { return this.etapes.at(-1).voie; }
  get arrivee() { return !this.terminee && this.reseau.arrive(this.position, this.adresse) && this.etapes.length > 1; }

  commencer() {
    this.etapes = [{ voie: this.reseau.casernes[this.caserne - 1].voie, position: this.reseau.depart(this.caserne), revelee: false }];
    this.erreurs = 0;
  }

  // La rue de l'arrivée est juste, mais l'adresse peut être inaccessible dans ce sens : « arrivee » reste alors faux.
  repondre(texte) {
    if (this.terminee || this.arrivee) return { type: 'vide' };
    const resultat = this.reseau.repondre(this.position, this.rue, texte);
    if (resultat.type === 'juste') this.etapes.push({ voie: resultat.voie, position: resultat.position, revelee: false });
    else if (resultat.type !== 'vide') this.erreurs++;
    return resultat;
  }

  // Le joueur a touché une rue sur la carte. Depuis quelle rue du trajet peut-on la prendre ? La dernière possible d'abord.
  // Renvoie { rang, position }, ou { depuis, raison } si c'est interdit, ou null si elle ne touche aucune rue du trajet.
  acces(voie) {
    const { reseau, etapes } = this;
    for (let rang = etapes.length - 1; rang >= 0; rang--) {
      const position = reseau.entrer(etapes[rang].position, voie);
      if (position) return { rang, position };
    }
    for (const e of [...etapes].reverse()) {
      const raison = reseau.obstacle(e.position, e.voie, voie);
      if (raison) return { depuis: e.voie, raison };
    }
    return null;
  }

  // Révèle la rue choisie. Si elle part d'une rue plus ancienne du trajet, les suivantes sont enlevées et renvoyées.
  revelerRue(voie) {
    const acces = this.terminee || this.arrivee ? null : this.acces(voie);
    if (!acces?.position) return null;
    const enlevees = this.etapes.splice(acces.rang + 1).map(e => e.voie);
    this.etapes.push({ voie, position: acces.position, revelee: true });
    return enlevees;
  }

  // Ajoute toutes les rues du trajet conseillé. Renvoie les rues ajoutées, ou null s'il n'y a plus de chemin.
  resoudre() {
    if (this.terminee || this.arrivee) return [];
    const suite = this.reseau.conseiller(this.position, this.rue, this.adresse);
    if (!suite) return null;
    for (const voie of suite) this.etapes.push({ voie, position: this.reseau.entrer(this.position, voie), revelee: true });
    return suite;
  }

  get retourPossible() { return this.etapes.length > 1 && !this.arrivee; }
  revenir() { return this.retourPossible ? this.etapes.pop().voie : null; }

  suivant() {
    if (!this.arrivee) return;
    this.finis.push({ rues: this.etapes.length, revelees: this.etapes.filter(e => e.revelee).length, erreurs: this.erreurs });
    this.commencer();
  }

  exporter() {
    return {
      version: this.reseau.version, adresses: this.adresses.map(a => a.id), finis: this.finis,
      etapes: this.etapes.slice(1).map(e => [e.voie.id, e.revelee]), erreurs: this.erreurs,
    };
  }

  // Renvoie null si la sauvegarde est abîmée, ou faite avec d'autres données.
  static reprendre(reseau, caserne, sauvegarde) {
    try {
      const { version, adresses, finis, etapes, erreurs } = sauvegarde;
      const choisies = adresses.map(id => reseau.adresses[id]);
      const nombre = n => Number.isInteger(n) && n >= 0;
      if (version !== reseau.version || !choisies.length || !choisies.every(a => a?.caserne === caserne) || finis.length >= choisies.length
        || !finis.every(f => nombre(f.rues) && nombre(f.revelees) && nombre(f.erreurs)) || !nombre(erreurs)) return null;
      const partie = new this(reseau, caserne, choisies);
      partie.finis = finis.map(({ rues, revelees, erreurs: e }) => ({ rues, revelees, erreurs: e }));
      for (const [id, revelee] of etapes) {
        const position = reseau.entrer(partie.position, reseau.voies[id]);
        if (!position) return null;
        partie.etapes.push({ voie: reseau.voies[id], position, revelee: !!revelee });
      }
      partie.erreurs = erreurs;
      return partie;
    } catch {
      return null;
    }
  }
}
