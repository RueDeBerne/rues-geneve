// Mode « Localiser la rue » : quelle rue le joueur a-t-il visée ?
// Les positions sont en mètres : [nord, est].

function distanceAuSegment(p, a, b) {
  const dn = b[0] - a[0], de = b[1] - a[1];
  const carre = dn * dn + de * de;
  const t = carre === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dn + (p[1] - a[1]) * de) / carre));
  return Math.hypot(p[0] - a[0] - t * dn, p[1] - a[1] - t * de);
}

// Distance entre un point et une rue, sur toute sa longueur, même hors de la commune.
function distanceALaRue(point, rue) {
  let min = Infinity;
  for (const trace of [...rue.traces, ...(rue.dehors ?? [])])
    for (let i = 1; i < trace.length; i++)
      min = Math.min(min, distanceAuSegment(point, trace[i - 1], trace[i]));
  return min;
}

function rueLaPlusProche(rues, point) {
  let proche = null, distance = Infinity;
  for (const rue of rues) {
    const d = distanceALaRue(point, rue);
    if (d < distance) { proche = rue; distance = d; }
  }
  return { proche, distance };
}

// tolerance : distance maximale entre le clic et une rue.
// marge : avantage donné à la rue cherchée quand une autre est presque aussi proche (carrefours).
// dejaJouees : noms des rues déjà colorées, qui ne comptent plus comme des erreurs.
// Renvoie { type: 'vide' }, { type: 'deja' } ou { type: 'rue', rue }.
function trouverRueVisee(rues, cherchee, point, { tolerance, marge, dejaJouees }) {
  const { proche, distance } = rueLaPlusProche(rues, point);
  if (distance > tolerance) return { type: 'vide' };
  const dCherchee = distanceALaRue(point, cherchee);
  if (dCherchee <= tolerance && dCherchee <= distance + marge) return { type: 'rue', rue: cherchee };
  return dejaJouees.has(proche.nom) ? { type: 'deja' } : { type: 'rue', rue: proche };
}

// Rue déjà jouée (colorée) touchée par le joueur, pour revoir son nom ; null s'il n'y en a pas.
// Une rue pas encore jouée nettement plus proche du clic l'emporte : on ne montre alors aucun nom.
function rueDejaJouee(rues, point, { tolerance, marge, dejaJouees }) {
  const { proche, distance } = rueLaPlusProche(rues.filter(r => dejaJouees.has(r.nom)), point);
  return distance <= tolerance && distance <= rueLaPlusProche(rues, point).distance + marge ? proche : null;
}
