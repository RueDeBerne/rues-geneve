// La carte muette : le plan officiel du SITG sans texte, la limite de la zone et ses rues.

// Le jeu a sa propre copie du plan (voir outils/copier-plan.ps1). Le serveur du SITG ne sert que pour
// les zooms très proches, ou si une image manque dans la copie.
const PLAN_COPIE = 'plan/{z}/{y}/{x}.jpg';
const PLAN_SITG = 'https://raster.sitg.ge.ch/arcgis/rest/services/PLAN_SITG_SSTXT_EPSG2056/MapServer/tile/{z}/{y}/{x}';

// Le plan et les rues utilisent les coordonnées suisses, en mètres.
// Les valeurs ci-dessous décrivent le quadrillage d'images du plan.
const RESOLUTION_0 = 135.46693760054188; // mètres par pixel au niveau 0
const COORDONNEES_SUISSES = L.extend({}, L.CRS.Simple, {
  transformation: new L.Transformation(1, 27386400, -1, 31814500),
  scale: zoom => 2 ** zoom / RESOLUTION_0,
  zoom: echelle => Math.log2(echelle * RESOLUTION_0),
});

const MARGE = 16; // pixels autour de la zone quand on la voit en entier

// Les images déjà reçues sont gardées en mémoire tant que la page est ouverte : le SITG interdit au navigateur
// de le faire, et tout serait retéléchargé à chaque changement de cadrage.
const FondDuPlan = L.GridLayer.extend({
  images: new Map(), // « niveau/ligne/colonne » → { img, prete }

  createTile({ x, y, z }, fini) {
    const image = { x, y, z: z + this.options.zoomOffset };
    const { img, prete } = this.obtenir(image);
    const boite = document.createElement('div');
    boite.append(img);
    if (image.z > PLAN.niveauMax) {
      // Zoom très proche : la copie agrandie s'affiche tout de suite, l'image nette du SITG la recouvre ensuite.
      this.agrandirCopie(boite, image);
      prete.catch(() => {});
      setTimeout(() => fini(null, boite));
    } else {
      prete.then(() => fini(null, boite), erreur => fini(erreur, boite));
    }
    return boite;
  },

  agrandirCopie(boite, { x, y, z }) {
    const n = 2 ** (z - PLAN.niveauMax); // une image de la copie couvre n × n images de ce niveau
    const adresse = L.Util.template(PLAN_COPIE, { x: Math.floor(x / n), y: Math.floor(y / n), z: PLAN.niveauMax });
    Object.assign(boite.style, {
      backgroundImage: `url("${adresse}")`,
      backgroundSize: `${n * 100}%`,
      backgroundPosition: `${(x % n) / (n - 1) * 100}% ${(y % n) / (n - 1) * 100}%`,
    });
  },

  obtenir(image) {
    const cle = `${image.z}/${image.y}/${image.x}`;
    const connue = this.images.get(cle);
    if (connue) return connue;
    const img = Object.assign(new Image(), { alt: '' });
    const sitg = () => this.telecharger(img, L.Util.template(PLAN_SITG, image));
    const copiee = image.z >= PLAN.niveauMin && image.z <= PLAN.niveauMax;
    const prete = copiee
      ? this.telecharger(img, L.Util.template(PLAN_COPIE, image), 1).catch(erreur => { if (erreur.inutile) throw erreur; return sitg(); })
      : sitg();
    const entree = { img, prete };
    prete.catch(() => this.images.delete(cle)); // sera redemandée au prochain affichage
    this.images.set(cle, entree);
    if (this.images.size > 300) this.images.delete(this.images.keys().next().value); // oublie la plus ancienne
    return entree;
  },
  // Image sortie de l'écran avant d'être arrivée (changement de zone, zoom) : on libère la connexion.
  abandonner(img) {
    if (img && !img.isConnected) img.annuler?.();
  },

  telecharger(img, adresse, essaisRestants = 4) {
    return new Promise((reussi, rate) => {
      let minuterie;
      const essayer = () => {
        minuterie = setTimeout(echec, 20000); // demande restée sans réponse
        img.src = adresse;
      };
      const echec = () => {
        clearTimeout(minuterie);
        if (--essaisRestants > 0) minuterie = setTimeout(essayer, 1000);
        else rate(new Error('Image du plan indisponible'));
      };
      img.onload = () => { clearTimeout(minuterie); img.annuler = null; reussi(); };
      img.onerror = echec;
      img.annuler = () => {
        clearTimeout(minuterie);
        img.onload = img.onerror = null;
        img.src = '';
        rate(Object.assign(new Error('Image du plan devenue inutile'), { inutile: true }));
      };
      essayer();
    });
  },
});

class CarteMuette {
  constructor(element) {
    const css = getComputedStyle(document.documentElement);
    this.couleur = nom => css.getPropertyValue(`--${nom}`).trim();

    this.carte = L.map(element, {
      crs: COORDONNEES_SUISSES,
      zoomSnap: 0.25,
      maxZoom: 10,
      zoomControl: false,
      maxBoundsViscosity: 1, // empêche de perdre la zone de vue
      inertiaMaxSpeed: 1500,
    });
    L.control.zoom({ position: 'topright', zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(this.carte);
    this.ajouterBoutonRecadrer();
    this.carte.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');

    // Écrans haute définition (téléphones) : images deux fois plus fines.
    const fin = L.Browser.retina ? 1 : 0;
    new FondDuPlan({ tileSize: 512 / 2 ** fin, zoomOffset: fin, maxZoom: 10, className: 'fond' })
      .on('tileunload', e => { const img = e.tile.firstChild; setTimeout(() => e.target.abandonner(img), 500); })
      .addTo(this.carte);

    this.calques = L.layerGroup().addTo(this.carte);
    this.traits = new Map(); // une entrée par rue : { rue, bord, etat }
    this.carte.on('zoomend', () => this.ajusterEpaisseurs());
    this.carte.on('resize', () => this.fixerLimites());
    // Le champ de saisie et le clavier du téléphone changent la place laissée à la carte.
    new ResizeObserver(() => this.carte.invalidateSize({ animate: false })).observe(this.carte.getContainer());
  }

  ajouterBoutonRecadrer() {
    const controle = L.control({ position: 'topright' });
    controle.onAdd = () => {
      const boite = L.DomUtil.create('div', 'leaflet-bar');
      boite.innerHTML = `<a href="#" role="button" class="recadrer" title="Voir toute la zone" aria-label="Voir toute la zone">
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true">
          <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></a>`;
      L.DomEvent.disableClickPropagation(boite);
      L.DomEvent.on(boite.firstElementChild, 'click', e => { L.DomEvent.preventDefault(e); this.recadrer(); });
      return boite;
    };
    controle.addTo(this.carte);
  }

  recadrer() {
    if (!this.cadre) return;
    this.carte.invalidateSize({ animate: false });
    // Cadrer d'abord, limiter ensuite : sinon les limites déclenchent un mouvement animé qui décale la carte.
    this.carte.setMaxBounds(null);
    this.carte.setMinZoom(0);
    this.carte.fitBounds(this.cadre, { padding: [MARGE, MARGE], animate: false });
    this.fixerLimites();
  }

  // On peut dézoomer et se déplacer juste assez pour voir en entier les rues qui dépassent la zone,
  // avec un peu de réserve en haut et en bas.
  fixerLimites() {
    if (!this.cadre) return;
    this.carte.setMinZoom(0);
    const marges = [2 * MARGE, 2 * MARGE];
    const zoom = this.carte.getBoundsZoom(this.cadre, false, marges);
    this.carte.setMinZoom(Math.min(zoom, this.carte.getBoundsZoom(this.cadreRues, false, marges)));

    const ecran = this.carte.getSize().divideBy(COORDONNEES_SUISSES.scale(zoom)); // en mètres
    const milieu = this.cadre.getCenter();
    const demiHauteur = ecran.y * 0.8; // 0,5 = aucun déplacement possible en vue entière
    const demiLargeur = Math.max(ecran.x * 0.5, (this.cadre.getEast() - this.cadre.getWest()) * 0.6);
    this.carte.setMaxBounds(L.latLngBounds(
      [milieu.lat - demiHauteur, milieu.lng - demiLargeur],
      [milieu.lat + demiHauteur, milieu.lng + demiLargeur],
    ).extend(this.cadreRues.pad(0.03)));
  }

  // Mode « Itinéraire » : tout le canton. Les rues sont dessinées d'un seul bloc, sinon la carte serait lente ;
  // celles du trajet s'ajoutent par-dessus avec tracerVoie.
  afficherReseau(reseau) {
    this.cacherNom();
    this.calques.clearLayers();
    this.traits = new Map();
    const c = this.couleur, traces = reseau.troncons.filter(t => t.voie >= 0).map(t => t.trace);
    this.cadre = this.cadreRues = L.latLngBounds(traces.flat());
    if (!this.carte.getPane('reseau')) this.carte.createPane('reseau').style.zIndex = 390; // sous les rues colorées
    const options = { interactive: false, renderer: this.dessin ??= L.canvas({ pane: 'reseau' }), pane: 'reseau' };
    const [bord, rue] = ['bord-rue', 'rue'].map(couleur => L.polyline(traces, { ...options, color: c(couleur) }).addTo(this.calques));
    this.traits.set('reseau', { rue, bord, etat: 'neutre', enCours: false, fond: true });
    this.carte.attributionControl.addAttribution(
      `<a href="https://sitg.ge.ch">SITG</a>, réseau routier du ${reseau.date}, simplifié`);
    this.fixerLimites();
    this.ajusterEpaisseurs();
  }

  cleVoie(voie) { return `voie:${voie.id}`; }

  tracerVoie(voie, etat) {
    const nom = this.cleVoie(voie);
    if (!this.traits.has(nom)) {
      const entier = voie.troncons.map(t => t.trace), fixe = { interactive: false };
      const [bord, rue] = [0, 1].map(() => L.polyline(entier, fixe).addTo(this.calques));
      this.traits.set(nom, { rue, bord, etat, enCours: false, dansZone: entier, entier });
    }
    this.colorer({ nom }, etat);
  }

  // La carte ne bouge que si la rue est entièrement hors de l'écran, et le zoom ne change jamais :
  // l'autoroute, par exemple, traverse tout le canton.
  suivreVoie(voie) {
    const vue = this.carte.getBounds();
    if (!voie.troncons.some(t => vue.intersects(L.latLngBounds(t.trace)))) this.centrer({ nom: this.cleVoie(voie) });
  }

  retirerVoie(voie) {
    const trait = this.traits.get(this.cleVoie(voie));
    trait?.rue.remove();
    trait?.bord.remove();
    this.traits.delete(this.cleVoie(voie));
  }

  // Repère avec un texte, à l'endroit donné.
  poserRepere(position, texte, genre) {
    const contenu = Object.assign(document.createElement('span'), { textContent: texte });
    return L.marker(position, { interactive: false, keyboard: false, icon: L.divIcon({ className: `repere ${genre}`, html: contenu, iconSize: null }) }).addTo(this.calques);
  }

  // Petite fenêtre « Oui / Non » à l'endroit touché. « fermee » est appelée dans tous les cas, avant « oui ».
  poserQuestion(position, question, precision, { oui, fermee }) {
    this.fermerQuestion();
    const creerElement = (balise, proprietes) => Object.assign(document.createElement(balise), proprietes);
    const boutons = creerElement('div', { className: 'oui-non' });
    boutons.append(
      creerElement('button', { type: 'button', textContent: 'Oui', onclick: () => { this.fermerQuestion(); oui(); } }),
      creerElement('button', { type: 'button', textContent: 'Non', className: 'discret', onclick: () => this.fermerQuestion() }),
    );
    const boite = creerElement('div', {});
    boite.append(creerElement('strong', { textContent: question }));
    if (precision) boite.append(creerElement('small', { textContent: precision }));
    boite.append(boutons);
    // Pas de glissement animé de la carte au-delà du nécessaire : seulement ce qu'il faut pour voir la fenêtre.
    this.question = L.popup({ closeButton: false, closeOnClick: false, autoClose: false, className: 'question', minWidth: 130, maxWidth: 230 })
      .setLatLng(position).setContent(boite)
      .on('remove', () => { this.question = null; fermee(); });
    this.question.openOn(this.carte);
  }

  fermerQuestion() { this.question?.remove(); }

  // Montre des positions en entier, sans zoomer trop près.
  cadrerSur(positions) {
    this.carte.invalidateSize({ animate: false });
    this.carte.fitBounds(L.latLngBounds(positions), { paddingTopLeft: [60, 50], paddingBottomRight: [100, 40], maxZoom: 5.5, animate: false });
  }

  afficher(zone) {
    this.cacherNom();
    this.calques.clearLayers();
    const c = this.couleur;
    const fixe = { interactive: false };
    this.cadre = L.latLngBounds(zone.limite.flat());
    this.cadreRues = L.latLngBounds(zone.rues.flatMap(r => [...r.traces, ...(r.dehors ?? [])].flat())).extend(this.cadre);

    // Voile clair hors de la zone : un grand rectangle percé par la commune.
    const g = this.cadre.pad(10);
    const dehors = [g.getSouthWest(), g.getNorthWest(), g.getNorthEast(), g.getSouthEast()];
    L.polygon([dehors, ...zone.limite], { ...fixe, stroke: false, fillColor: c('voile'), fillOpacity: 0.35 }).addTo(this.calques);
    L.polygon(zone.limite, { ...fixe, fill: false, color: c('limite'), weight: 2, dashArray: '7 6' }).addTo(this.calques);

    // Tous les bords d'abord, puis toutes les rues : les carrefours restent nets.
    const bords = zone.rues.map(r => L.polyline(r.traces, { ...fixe, color: c('bord-rue') }).addTo(this.calques));
    const rues = zone.rues.map(r => L.polyline(r.traces, { ...fixe, color: c('rue') }).addTo(this.calques));
    this.traits = new Map(zone.rues.map((r, i) => [r.nom, {
      rue: rues[i], bord: bords[i], etat: 'neutre', enCours: false, dansZone: r.traces, entier: [...r.traces, ...(r.dehors ?? [])],
    }]));

    this.carte.attributionControl.addAttribution(
      `<a href="https://sitg.ge.ch">Plan et données SITG</a>, copie du plan : ${PLAN.date}, rues extraites le ${zone.date}, découpées et simplifiées`);
    this.recadrer();
    this.ajusterEpaisseurs();
  }

  // États : neutre (blanc), cherchee (bleu), trouvee (vert), tardive (orange), manquee (rouge),
  // erreur (gris foncé, un bref instant).
  // Une rue surlignée l'est sur toute sa longueur, même hors de la commune.
  colorer({ nom }, etat, enCours = false) {
    const trait = this.traits.get(nom);
    const neutre = etat === 'neutre';
    Object.assign(trait, { etat, enCours });
    for (const [ligne, couleur] of [[trait.bord, neutre ? 'bord-rue' : enCours ? 'bord-en-cours' : `bord-${etat}`], [trait.rue, neutre ? 'rue' : etat]]) {
      ligne.setLatLngs(neutre ? trait.dansZone : trait.entier);
      ligne.setStyle({ color: this.couleur(couleur) });
      if (!neutre) ligne.bringToFront();
    }
    this.ajusterEpaisseur(trait);
  }

  // Montre brièvement la rue touchée par erreur, sans donner son nom.
  clignoter({ nom }) {
    this.colorer({ nom }, 'erreur', true);
    setTimeout(() => { if (this.traits.get(nom)?.etat === 'erreur') this.colorer({ nom }, 'neutre'); }, 900);
  }

  effacerCouleurs() {
    this.traits.forEach((trait, nom) => { if (trait.etat !== 'neutre') this.colorer({ nom }, 'neutre'); });
  }

  // Déplace la carte seulement si la partie de la rue située dans la zone n'est pas à l'écran,
  // ou si elle est minuscule (petite rue dans une grande commune).
  rendreVisible({ nom }) {
    const cadre = L.latLngBounds(this.traits.get(nom).dansZone.flat());
    const echelle = COORDONNEES_SUISSES.scale(this.carte.getZoom()); // pixels par mètre
    const taille = Math.max(cadre.getNorth() - cadre.getSouth(), cadre.getEast() - cadre.getWest(), 10) * echelle;
    if (taille < 12) {
      // Pas plus près que 5,5 : au-delà, on ne voit plus assez les alentours pour se repérer.
      const zoom = Math.min(this.carte.getZoom() + Math.log2(24 / taille), Math.max(5.5, this.carte.getZoom()));
      this.carte.setView(cadre.getCenter(), zoom);
      return;
    }
    const marge = 30 / echelle; // 30 pixels, en mètres
    const vue = this.carte.getBounds();
    const visible = vue.getSouth() + marge <= cadre.getSouth() && vue.getNorth() - marge >= cadre.getNorth()
      && vue.getWest() + marge <= cadre.getWest() && vue.getEast() - marge >= cadre.getEast();
    if (visible) return;
    const zoom = Math.min(this.carte.getZoom(), this.carte.getBoundsZoom(cadre, false, [80, 80]));
    this.carte.setView(cadre.getCenter(), zoom);
  }

  // Centre la carte sur une rue sans jamais changer le zoom. Près des bords, ou en vue entière,
  // Leaflet s'arrête aux limites de la carte : la rue est alors le plus près possible du centre.
  centrer({ nom }, { siHorsEcran = false } = {}) {
    this.carte.invalidateSize({ animate: false }); // les textes affichés ont pu changer la taille de la carte
    const traces = this.traits.get(nom).dansZone;
    const cadre = L.latLngBounds(traces.flat());
    const vue = this.carte.getBounds();
    const tient = cadre.getNorth() - cadre.getSouth() < vue.getNorth() - vue.getSouth()
      && cadre.getEast() - cadre.getWest() < vue.getEast() - vue.getWest();
    // Rue plus grande que l'écran : on vise un point de la rue, sinon une rue courbe pourrait rester invisible.
    const cible = tient ? cadre.getCenter() : this.pointLePlusProche(traces, cadre.getCenter());
    if (!siHorsEcran || !vue.contains(cible)) this.carte.panTo(cible);
  }

  pointLePlusProche(traces, { lat, lng }) {
    const but = L.point(lng, lat);
    let meilleur = null;
    for (const trace of traces) {
      for (let i = 1; i < trace.length; i++) {
        const [a, b] = [trace[i - 1], trace[i]].map(([y, x]) => L.point(x, y));
        const p = L.LineUtil.closestPointOnSegment(but, a, b);
        if (!meilleur || p.distanceTo(but) < meilleur.distanceTo(but)) meilleur = p;
      }
    }
    return L.latLng(meilleur.y, meilleur.x);
  }

  // Étiquette avec le nom d'une rue, à l'endroit donné ou au milieu de la rue.
  montrerNom({ nom }, position, texte = nom) {
    this.cacherNom();
    let sens = 'top';
    if (position) {
      // Près d'un bord de la carte, l'étiquette se place de l'autre côté pour rester lisible.
      const { x, y } = this.carte.latLngToContainerPoint(position);
      sens = x < 130 ? 'right' : x > this.carte.getSize().x - 130 ? 'left' : y < 90 ? 'bottom' : 'top';
    }
    const decalage = { top: [0, -8], bottom: [0, 8], left: [-8, 0], right: [8, 0] }[sens];
    const trace = this.traits.get(nom).dansZone.reduce((a, b) => (b.length > a.length ? b : a));
    this.etiquette = L.tooltip({ direction: sens, permanent: true, className: 'nom-rue', offset: decalage })
      .setLatLng(position ?? L.latLngBounds(trace.slice(Math.ceil(trace.length / 2) - 1, Math.floor(trace.length / 2) + 1)).getCenter())
      .setContent(Object.assign(document.createElement('span'), { textContent: texte }))
      .addTo(this.carte);
  }

  cacherNom() {
    this.etiquette?.remove();
    this.etiquette = null;
  }

  // Position en mètres, échelle de la carte, et doigt ou souris.
  surClic(action) {
    this.carte.on('click', e => {
      const outil = e.originalEvent.pointerType;
      action({
        position: [e.latlng.lat, e.latlng.lng],
        metresParPixel: 1 / COORDONNEES_SUISSES.scale(this.carte.getZoom()),
        auDoigt: outil ? outil !== 'mouse' : matchMedia('(pointer: coarse)').matches,
      });
    });
  }

  // En mode « Localiser », un double clic ne doit pas zoomer : il compterait comme une réponse.
  modePointage(actif) {
    this.carte.doubleClickZoom[actif ? 'disable' : 'enable']();
    this.carte.getContainer().classList.toggle('pointage', actif);
  }

  surChangementDeTaille(action) {
    this.carte.on('resize', action);
  }

  // Les rues gardent environ 8 mètres de large, sans devenir trop fines ni trop épaisses.
  ajusterEpaisseurs() {
    this.traits.forEach(trait => this.ajusterEpaisseur(trait));
  }

  ajusterEpaisseur({ rue, bord, etat, enCours, fond }) {
    if (fond) {
      // Canton entier : des traits plus fins de loin, sinon ils cacheraient le plan.
      const largeur = Math.max(0.7, Math.min(16, 8 * COORDONNEES_SUISSES.scale(this.carte.getZoom())));
      rue.setStyle({ weight: largeur });
      bord.setStyle({ weight: largeur + Math.min(1.5, largeur) });
      return;
    }
    const normale = Math.max(2, Math.min(16, 8 * COORDONNEES_SUISSES.scale(this.carte.getZoom())));
    const largeur = enCours ? Math.max(6, normale + 2) : etat === 'neutre' ? normale : Math.max(3.5, normale);
    rue.setStyle({ weight: largeur });
    bord.setStyle({ weight: largeur + (enCours ? 4 : 1.5) });
  }
}
