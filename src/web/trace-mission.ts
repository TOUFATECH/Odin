// La ligne de temps d'une mission (onglet Missions, « Détails ») : ses étapes à ELLE, jusqu'au bout.
//
//   - Reliées par la mission (plusieurs tâches tournent en même temps dans une conversation, 01/12) ; une ligne plus
//     ancienne, sans mission, est encore reliée par l'heure.
//   - Lues par pages jusqu'à la dernière (avant, seules les 400 PREMIÈRES lignes revenaient : la fin disparaissait).
//   - Avec les étapes de ses aides (sous-agents), rangées dans des conversations « <conversation>:sub:… ».
// Rien n'est mis en forme ni masqué ici : le serveur garde sa mise en forme (et ses masquages) ligne par ligne.

import type { Mnemosyne, MissionRow } from '../muninn/store.ts';

export type LigneDeMission = ReturnType<Mnemosyne['messagesBetween']>[number] & { aide?: string };

export function traceDeMission(muninn: Mnemosyne, m: MissionRow, limite = 400): LigneDeMission[] {
  const de = m.started_at - 1000, a = (m.ended_at ?? Date.now()) + 1000, pas = Math.max(1, limite);
  const lire = (session: string): LigneDeMission[] => {
    const out: LigneDeMission[] = [];
    for (let apres = 0; ;) {
      const page = muninn.messagesBetween(session, de, a, m.id, { limite: pas, apres });
      out.push(...page);
      if (page.length < pas) return out;
      apres = page[page.length - 1].id;
    }
  };
  const aides = muninn.sessionsCommencantPar(`${m.session_id}:sub:`).flatMap((s) => lire(s).map((x) => ({ ...x, aide: s })));
  return [...lire(m.session_id), ...aides].sort((x, y) => x.created_at - y.created_at || x.id - y.id);
}
