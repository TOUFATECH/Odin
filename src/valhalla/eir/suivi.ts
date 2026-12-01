// Hygie : les postes suivis en continu. Odin relit chaque poste choisi par le propriétaire toutes les 5 minutes par SSH,
// sans rien installer dessus : ses mesures sont rangées (courbes par poste), ses seuils donnent des alertes par poste.
// Un poste lent ou muet ne bloque ni la veille de la machine d'Odin (le passage n'est jamais attendu par elle), ni les
// autres postes (tous lus en même temps, chacun avec son délai), et un seul passage tourne à la fois.
// Un poste qui ne répond pas est dit « pas joignable depuis … » : ses anciens chiffres ne sont jamais présentés comme neufs.
import type { ModCtx } from '../types.ts';

export const PERIODE_SUIVI = 5 * 60_000;
/** Au-delà, des mesures ne sont plus « fraîches » (deux passages manqués et une minute) : elles ne sont plus montrées. */
export const FRAICHEUR = 2 * PERIODE_SUIVI + 60_000;
export const MAX_SUIVIS = 20;
/** Le délai d'un poste pour un passage (la commande a le sien, 30 s ; celui-ci la borne quoi qu'il arrive). */
export const DELAI_POSTE = 45_000;

export interface ProcDistant { pid: number; user: string; cpu: number; mem: number; rss: number; state: string; time: string; cmd: string }
export interface Releve {
  systeme: string; noyau: string; allumeDepuis: number; coeurs: number; cpu?: number; attente?: number; charge: number[];
  mem?: { total: number; utilisee: number; echange: number }; disques: Array<{ mount: string; pct: number; libre: number; taille: number }>;
  procs?: ProcDistant[];
}
export interface EtatPoste {
  id: string; nom: string;
  /** « attente » : pas encore lu depuis le démarrage d'Odin ou depuis que le suivi a commencé */
  etat: 'attente' | 'ok' | 'injoignable';
  /** l'heure du dernier relevé réussi */
  mesureA?: number;
  /** l'heure du premier échec depuis le dernier relevé réussi */
  injoignableDepuis?: number;
  /** pourquoi, en mots simples (jamais l'adresse, le compte ni la clé) */
  raison?: string;
  releve?: Releve;
}

/** Les postes suivis, d'après le réglage de l'appli (identifiants du coffre des machines). Pur. */
export function postesSuivis(settings: Record<string, unknown>): string[] {
  const v = settings.suivis;
  return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && /^[\w-]{1,40}$/.test(x)))].slice(0, MAX_SUIVIS) : [];
}
/** Des mesures sont-elles encore fraîches à `maintenant` ? Une heure de relevé « dans le futur » (horloge qui a reculé) ne l'est pas. Pur. */
export const frais = (e: EtatPoste | undefined, maintenant: number): boolean => Boolean(e && e.etat === 'ok' && e.mesureA !== undefined && maintenant >= e.mesureA && maintenant - e.mesureA <= FRAICHEUR);

/** Une erreur de lecture → une raison sans secret (l'adresse, le compte ou la sortie brute de SSH ne sortent jamais). Pur. */
export function raisonSansSecret(message: string): string {
  return /refuse ce compte|Permission denied/i.test(message) ? 'il refuse le compte enregistré'
    : /SSH est fermé|Connection refused/i.test(message) ? 'SSH est fermé sur ce poste'
      : /ne répond pas|délai|timed out|No route|unreachable|Could not resolve/i.test(message) ? 'il ne répond pas (éteint, en veille, ou sur un autre réseau)'
        : /empreinte SSH|Host key verification|IDENTIFICATION HAS CHANGED/i.test(message) ? 'son empreinte SSH a changé : vérifie que c\'est bien lui'
          : /inconnu/i.test(message) ? 'il n\'est plus dans le coffre des machines'
            : /partage de fichiers/i.test(message) ? 'il est joint par son partage de fichiers : Hygie suit les postes par SSH'
              : 'il n\'a pas répondu à la demande d\'état';
}

export class Suivi {
  etats = new Map<string, EtatPoste>();
  private enCours = false; private dernier = -Infinity;
  /** Un passage est-il dû ? Une horloge qui recule (heure plus tôt que le dernier passage) le rend dû aussi. */
  du(maintenant: number): boolean { return !(maintenant >= this.dernier && maintenant - this.dernier < PERIODE_SUIVI); }
  /** Le prochain appel relit tout de suite (un poste vient d'être ajouté). */
  bientot(): void { this.dernier = -Infinity; }
  get occupe(): boolean { return this.enCours; }
  /**
   * Un passage : chaque poste suivi est lu (tous en même temps, chacun borné par `DELAI_POSTE`). `lire` rend le nom à
   * montrer et le relevé, ou lève une erreur. `apres` reçoit chaque poste lu (séries, alertes). `horloge` donne l'heure
   * au moment où un poste répond.
   */
  async passage(ctx: Pick<ModCtx, 'settings'>, horloge: () => number, lire: (id: string) => Promise<{ nom: string; releve: Releve }>, apres: (e: EtatPoste, avant: EtatPoste['etat']) => void, delai = DELAI_POSTE): Promise<void> {
    const debut = horloge();
    if (this.enCours || !this.du(debut)) return;
    this.enCours = true; this.dernier = debut;
    try {
      const ids = postesSuivis(ctx.settings);
      for (const id of [...this.etats.keys()]) if (!ids.includes(id)) this.etats.delete(id);
      await Promise.allSettled(ids.map(async (id) => {
        const e = this.etats.get(id) ?? { id, nom: id, etat: 'attente' as const }; this.etats.set(id, e);
        const avant = e.etat;
        let minuteur: ReturnType<typeof setTimeout> | undefined;
        try {
          const r = await Promise.race([lire(id), new Promise<never>((_, non) => { minuteur = setTimeout(() => non(new Error('délai dépassé')), delai); })]);
          e.nom = r.nom; e.etat = 'ok'; e.mesureA = horloge(); e.releve = r.releve; delete e.injoignableDepuis; delete e.raison;
        } catch (err) {
          if (e.etat !== 'injoignable') e.injoignableDepuis = horloge();
          e.etat = 'injoignable'; e.raison = raisonSansSecret((err as Error)?.message ?? '');
        } finally { clearTimeout(minuteur); }
        // Arrêté pendant la lecture : on n'en garde rien.
        if (!postesSuivis(ctx.settings).includes(id)) { this.etats.delete(id); return; }
        try { apres(e, avant); } catch { /* une alerte ratée n'arrête pas le suivi */ }
      }));
    } finally { this.enCours = false; }
  }
}
export const SUIVI = new Suivi();
