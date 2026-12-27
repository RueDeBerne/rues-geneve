// Enregistre la partie en cours dans le navigateur, pour pouvoir la reprendre.
// Si le navigateur refuse (navigation privée, par exemple), le jeu continue sans sauvegarde.
const Sauvegarde = {
  cle: (zone, mode) => `rues-geneve:partie:${zone}:${mode}`,

  lire(zone, mode) {
    try { return JSON.parse(localStorage.getItem(this.cle(zone, mode))); } catch { return null; }
  },
  existe(zone, mode) {
    try { return localStorage.getItem(this.cle(zone, mode)) !== null; } catch { return false; }
  },
  ecrire(zone, mode, partie) {
    try { localStorage.setItem(this.cle(zone, mode), JSON.stringify(partie.exporter())); } catch { /* sans sauvegarde */ }
  },
  effacer(zone, mode) {
    try { localStorage.removeItem(this.cle(zone, mode)); } catch { /* sans sauvegarde */ }
  },

  // Dernière zone jouée, proposée au prochain lancement.
  lireZone() {
    try { return localStorage.getItem('rues-geneve:zone'); } catch { return null; }
  },
  ecrireZone(id) {
    try { localStorage.setItem('rues-geneve:zone', id); } catch { /* sans sauvegarde */ }
  },
};
