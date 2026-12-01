// Cyclope — une horloge fausse n'efface rien.
// Le ménage (événements, clips, photos d'alerte) compare des dates à l'heure de la machine. Si cette heure saute en
// avant (pile de l'horloge vide, mauvais réglage) ou recule, un ménage ferait partir ce qu'il ne fallait pas.
// Cyclope garde donc l'heure de son dernier passage :
//   - l'heure recule (de plus d'une minute), ou avance de plus de deux jours d'un coup (horloge fausse OU long arrêt) :
//     rien n'est effacé, une alerte le dit, et le ménage ne reprend qu'après 24 heures d'heure cohérente ;
//   - sinon : le ménage se fait comme avant.
// L'état est rangé dans les réglages de Cyclope (au plus une écriture toutes les 10 minutes en marche normale).

export interface EtatHorloge {
  /** heure (ms) du dernier passage vu */
  dernier: number;
  /** depuis quand l'heure est cohérente, si un saut a été vu (absent : pas de saut en cours) */
  suspectDepuis?: number;
  /** dernière écriture de l'état dans les réglages */
  ecrit?: number;
}
export const SAUT_MAX = 2 * 86_400_000;
export const RECUL_MAX = 60_000;
export const ATTENTE = 86_400_000;
export const ECRITURE = 10 * 60_000;

export interface Verdict {
  /** le ménage peut-il se faire à ce passage ? */
  menage: boolean;
  /** un saut vient d'être vu (une alerte doit le dire) */
  saut?: 'recul' | 'avance';
  /** le nouvel état */
  etat: EtatHorloge;
  /** faut-il l'écrire dans les réglages ? */
  ecrire: boolean;
}

/** Relit l'état rangé (un réglage abîmé = pas d'état). */
export function lireEtat(v: unknown): EtatHorloge | undefined {
  const o = v as EtatHorloge | undefined;
  if (!o || typeof o !== 'object' || !Number.isFinite(o.dernier)) return undefined;
  return { dernier: o.dernier, ...(Number.isFinite(o.suspectDepuis) ? { suspectDepuis: o.suspectDepuis } : {}), ...(Number.isFinite(o.ecrit) ? { ecrit: o.ecrit } : {}) };
}

/** Le verdict d'un passage à l'heure `now`. */
export function verdict(avant: EtatHorloge | undefined, now: number): Verdict {
  if (!avant) return { menage: true, etat: { dernier: now, ecrit: now }, ecrire: true };
  const ecart = now - avant.dernier;
  if (ecart < -RECUL_MAX || ecart > SAUT_MAX) {
    return { menage: false, saut: ecart < 0 ? 'recul' : 'avance', etat: { dernier: now, suspectDepuis: now, ecrit: now }, ecrire: true };
  }
  if (avant.suspectDepuis !== undefined) {
    // Une heure qui reste cohérente 24 heures : le ménage reprend.
    if (now - avant.suspectDepuis >= ATTENTE) return { menage: true, etat: { dernier: now, ecrit: now }, ecrire: true };
    const ecrire = now - (avant.ecrit ?? 0) >= ECRITURE || now < (avant.ecrit ?? 0);
    return { menage: false, etat: { dernier: Math.max(now, avant.dernier), suspectDepuis: avant.suspectDepuis, ecrit: ecrire ? now : avant.ecrit }, ecrire };
  }
  const ecrire = now - (avant.ecrit ?? 0) >= ECRITURE || now < (avant.ecrit ?? 0);
  return { menage: true, etat: { dernier: Math.max(now, avant.dernier), ecrit: ecrire ? now : avant.ecrit }, ecrire };
}
