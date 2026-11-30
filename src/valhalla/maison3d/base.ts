// Le plan de la maison en 3D dans Alexandrie (réponse du propriétaire du 30/11 : « Base d'Alexandrie » — « Comme ta
// règle pour toute appli : une base dans Alexandrie, nommée en majuscules avec _ODIN. »).
//
// - La base : celle de Hestia, l'appli de l'écran de la maison qui porte le plan : HESTIA_ODIN (= nomBase('gladsheim')),
//   schéma « maison3d ».
// - Ce qui y va : le plan DÉJÀ chiffré avec la clé de la machine (le même texte que le fichier), jamais le plan en
//   clair, comme les données privées de Vénus et de Théia. La vue que lit odin_lecture ne montre qu'un compteur.
// - Les trois versions les plus récentes sont gardées (l'équivalent, dans la base, des copies d'un plan illisible) ;
//   une écriture est rejouable (« ajoute si absent », par l'empreinte du texte chiffré) et le ménage aussi.
// - Le fichier chiffré du dossier de Hestia reste la copie de secours, lue sur-le-champ (même sans PostgreSQL). Chaque
//   écriture réussie du fichier part aussi dans la base (journal d'attente sur le disque d'abord : rien n'est perdu si
//   elle est arrêtée). Au branchement, la base fait foi : un fichier absent, illisible, ou plus vieux que la base est
//   reposé depuis la version la plus récente de la base qui se relit ET passe la vérification complète (validerPlan) ;
//   un illisible remplacé est gardé à côté comme toujours. Un fichier que la base ne connaît pas encore y est envoyé.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dechiffrerChamp } from '../../vault.ts';
import { quandBase, type DefAppli, type Valeur } from '../base/index.ts';
import { nomBase } from '../base/noms.ts';
import { FICHIER_PLAN, lirePlan, poserFichierPlan, suivreEcritures, validerPlan, type PlanMaison } from './plan.ts';

/** L'appli qui porte le plan : Hestia (l'écran de la maison). */
export const APPLI_PLAN = 'gladsheim';
/** Le nom de sa base dans Alexandrie : HESTIA_ODIN. */
export const nomBasePlan = (): string => nomBase(APPLI_PLAN);
/** Combien de versions du plan la base garde. */
export const VERSIONS_EN_BASE = 3;

export const DEF_PLAN: DefAppli = {
  id: 'maison3d', schema: 'maison3d', appli: APPLI_PLAN,
  migrations: [{
    v: 1, nom: 'le plan de la maison en 3D (chiffré), ses trois dernières versions',
    sql: `
CREATE TABLE plans (id text PRIMARY KEY, rev bigint NOT NULL, chiffre text NOT NULL, maj bigint NOT NULL);
CREATE INDEX plans_maj ON plans (maj);
-- Ce qu'Odin (compte odin_lecture) peut lire : SEULEMENT un compteur, jamais le plan (même chiffré).
CREATE VIEW v_compteurs AS SELECT 'plans' AS table_, count(*) AS nombre FROM plans;
GRANT SELECT ON v_compteurs TO odin_lecture`,
  }],
  ecritures: {
    // Rejouable : la même version (même texte chiffré, même empreinte) n'est jamais posée deux fois.
    plan_pose: 'INSERT INTO plans (id, rev, chiffre, maj) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING',
    // Rejouable : garde les $1 plus récentes.
    plan_menage: 'DELETE FROM plans WHERE id NOT IN (SELECT id FROM plans ORDER BY maj DESC, id DESC LIMIT $1)',
  },
};

/** L'identifiant d'une version dans la base : l'empreinte de son texte chiffré. */
export const idVersion = (texteChiffre: string): string => createHash('sha256').update(texteChiffre).digest('hex').slice(0, 40);

/** Ce dont le branchement a besoin d'une appli de la base (une AppliBase ; remplaçable dans les essais). */
export interface AppliPlan {
  readonly prete: boolean;
  ecrire(...ls: Array<[k: string, ...p: Valeur[]]>): void;
  q(sql: string, params?: Valeur[]): Promise<{ rows: Array<Array<string | null>> }>;
  on(ev: 'prete', f: () => void): unknown;
}
/** Une version lue de la base. */
interface Version { id: string; chiffre: string; maj: number }

/** Envoie une version dans la base (journal d'attente d'abord), puis le ménage. */
function poser(a: AppliPlan, texteChiffre: string, rev: number, maj = Date.now()): void {
  a.ecrire(['plan_pose', idVersion(texteChiffre), rev, texteChiffre, maj], ['plan_menage', VERSIONS_EN_BASE]);
}

/** Le texte chiffré du fichier, s'il se lit en entier. */
function texteDuFichier(dir: string): string | undefined {
  try { return readFileSync(join(dir, FICHIER_PLAN), 'utf8').trim(); } catch { return undefined; }
}

/** Une version de la base relue et vérifiée en entier ; undefined si elle ne se lit pas (autre clé, abîmée). */
function relire(home: string, v: Version): PlanMaison | undefined {
  try { const r = validerPlan(JSON.parse(dechiffrerChamp(home, v.chiffre))); return r.ok ? r.plan : undefined; } catch { return undefined; }
}

export type Accord = 'rien' | 'envoye' | 'repose' | 'base_illisible';
/**
 * Met d'accord la base et le fichier (au branchement, après l'envoi de ce qui attendait). La base fait foi :
 * - fichier absent ou illisible : la version la plus récente de la base qui se relit est reposée dans le fichier ;
 * - fichier lisible, connu de la base mais plus vieux que sa dernière version : idem ;
 * - fichier lisible inconnu de la base (écrit pendant qu'elle était arrêtée et pas encore parti, ou base remise à
 *   zéro) : il est envoyé dans la base.
 */
export async function accorder(home: string, dir: string, a: AppliPlan): Promise<Accord> {
  const r = await a.q('SELECT id, chiffre, maj::text FROM maison3d.plans ORDER BY maj DESC, id DESC LIMIT $1', [VERSIONS_EN_BASE]);
  const versions: Version[] = r.rows.map((x) => ({ id: String(x[0]), chiffre: String(x[1]), maj: Number(x[2]) }));
  const l = lirePlan(home, dir), texte = l.etat === 'ok' ? texteDuFichier(dir) : undefined;
  const id = texte === undefined ? undefined : idVersion(texte);
  const connu = id !== undefined && versions.some((v) => v.id === id);
  const reposer = (): Accord => {
    for (const v of versions) {
      const p = relire(home, v);
      if (!p) continue;
      return poserFichierPlan(home, dir, p, l.etat === 'illisible', v.chiffre) === undefined ? 'rien' : 'repose';
    }
    return versions.length ? 'base_illisible' : 'rien';
  };
  if (l.etat !== 'ok') return reposer();
  if (connu) return versions[0].id === id ? 'rien' : reposer();
  if (texte !== undefined) { poser(a, texte, l.plan.rev); return 'envoye'; }
  return 'rien';
}

const branches = new Map<string, () => void>();
/**
 * Range le plan de `dir` dans la base de Hestia : chaque écriture réussie y part, et la base et le fichier sont mis
 * d'accord à chaque branchement. À appeler au démarrage de Hestia (une fois par dossier ; les suivantes ne font rien).
 * `source` : d'où vient l'appli de la base (par défaut, la base d'Odin quand elle est là) — remplaçable dans les essais.
 */
export function brancherPlan(home: string, dir: string, source: (f: (a: AppliPlan) => void) => void = (f) => { quandBase((b) => f(b.appli(DEF_PLAN, join(dir, 'base-plan')))); }): void {
  if (branches.has(dir)) return;
  let fin = () => undefined as void;
  branches.set(dir, () => fin());
  source((a) => {
    fin = suivreEcritures(dir, (texte, plan) => poser(a, texte, plan.rev));
    const quandPrete = () => { void accorder(home, dir, a).catch(() => undefined); };
    a.on('prete', quandPrete); if (a.prete) quandPrete();
  });
}
/** (essais) débranche tout. */
export function debrancherPlans(): void { for (const f of branches.values()) f(); branches.clear(); }
