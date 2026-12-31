// Charge le fichier d'une seule zone, à la demande.
// On passe par une balise <script> (et non fetch) pour que le jeu fonctionne
// aussi en ouvrant index.html d'un double-clic.
let zoneRecue = null;

// Appelée par les fichiers du dossier "donnees".
function chargerZone(zone) {
  zoneRecue = zone;
}

function lireZone(id) {
  return new Promise((ok, echec) => {
    const script = document.createElement('script');
    script.src = `donnees/${id}.js`;
    script.fetchPriority = 'high'; // passe avant les images du plan
    script.onload = () => { script.remove(); ok(zoneRecue); };
    script.onerror = () => { script.remove(); echec(new Error(`Zone introuvable : ${id}`)); };
    document.head.append(script);
  });
}

// Le réseau du mode « Itinéraire », gardé en mémoire une fois chargé.
let reseau = null;

function chargerReseau(donnees) {
  reseau = new Reseau(donnees);
}

async function lireReseau() {
  if (!reseau) await lireZone('itineraires');
  return reseau;
}
