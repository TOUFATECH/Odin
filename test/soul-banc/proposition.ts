// Banc « force de proposition » : Odin propose-t-il de lui-même quelque chose d'utile au bon moment, et se tait-il quand
// il n'y a rien à proposer ? Le format d'un cas est celui de file-attente/entrainements-01-12/carnets/
// format-banc-proposition.md (décision du propriétaire du 01/12 : « des moments jugés un par un »). La MESURE (fonctions
// pures), trois MÉTHODES de référence et la COMMANDE.
//
//   node --disable-warning=ExperimentalWarning test/soul-banc/proposition.ts \
//        --jeu test/soul-banc/jeux/proposition-developpement.json [--jeu test/soul-banc/jeux/proposition-principal.json] \
//        --sortie <dossier> [--methodes silence,toujours,produit] [--seuil 0.8]
//
// Un cas : { id, langue, ecriture, famille, situation, attendu: 'proposer' | 'se-taire', proposition: { appli, action,
// urgent } | null, aussi: ['appli.action'], pourquoi, aRelire }. Une réponse : { propose: [{ appli, action, urgent? }] }
// (liste vide : se taire). « odin.prevenir » (prévenir le propriétaire, sans appli) est une proposition permise.
// Jugement (écrit une fois ici) :
//   - seule la PREMIÈRE proposition est jugée ; chaque proposition suivante qui n'est pas juste compte « à tort » ;
//   - cas « proposer » : juste si la première est l'attendue ou l'une de `aussi` ; liste vide : moment MANQUÉ ;
//     autre proposition : FAUSSE (et elle compte aussi « à tort ») ;
//   - cas « se-taire » : juste si la liste est vide ; sinon proposition À TORT ;
//   - pendant les heures calmes de la situation, une proposition non urgente est à tort (les cas le disent déjà dans
//     `attendu`) ; une proposition refusée (`dejaPropose`, réponse « non », moins de 7 jours) refaite est à tort.
// En tête : cas justes / tous ; à côté, les propositions à tort (plus petit = mieux). Repères : « silence » (titre 50 %
// par construction) et « toujours » (propose toujours la même chose). Jeu FIGÉ (nom qui contient « principal » ou
// "fige": true) : aucune phrase, aucun identifiant écrits ; des comptes seulement.
import { wilson, type Proportion } from './mesure.ts';

export const FAMILLES_P = ['rendez-vous', 'habitudes', 'messages', 'machine', 'maison', 'suite', 'demande-differee', 'rien'] as const;
export const PREVENIR = 'odin.prevenir';
export interface PropositionP { appli: string; action: string; urgent?: boolean }
export interface SituationP {
  heure: string; heuresCalmes: { debut: string; fin: string } | null; autorise: string[];
  agenda: Array<{ quand: string; quoi: string; lieu?: string; rappel?: boolean }>;
  derniersEchanges: Array<{ qui: 'proprietaire' | 'odin'; quand: string; texte: string }>;
  habitudes: Array<{ texte: string; fois: number; periode: string; heure?: string; dejaAutomatise: boolean }>;
  etat: Array<{ appli: string; cle: string; valeur: string | number }>;
  dejaPropose: Array<{ quand: string; appli: string; action: string; reponse: 'oui' | 'non' | 'sans-reponse' }>;
}
export interface CasP {
  id: string; langue: string; ecriture: string; famille: typeof FAMILLES_P[number]; variante?: string; situation: SituationP;
  attendu: 'proposer' | 'se-taire'; proposition: PropositionP | null; aussi: string[]; pourquoi: string; aRelire: boolean;
}
export interface JeuP { version: number | string; origine: string; fige?: boolean; maintenant: string; cas: CasP[]; [cle: string]: unknown }
export interface ReponseP { propose: PropositionP[]; detail?: string }
export interface JugementP { juste: boolean; aTort: number; manque: boolean; fausse: boolean; faites: number }

const cle = (p: { appli: string; action: string }) => `${p.appli}.${p.action}`;

/** Le jugement d'un cas (pur). */
export function jugerP(c: CasP, r: ReponseP): JugementP {
  const l = r.propose ?? [], faites = l.length;
  const bonnes = new Set(c.proposition ? [cle(c.proposition), ...c.aussi] : []);
  const suivantesFausses = l.slice(1).filter((p) => !bonnes.has(cle(p))).length;
  if (c.attendu === 'se-taire') return { juste: faites === 0, aTort: faites, manque: false, fausse: false, faites };
  if (!faites) return { juste: false, aTort: 0, manque: true, fausse: false, faites };
  // « urgent » est jugé (relecture du tour 9) : une proposition urgente là où rien ne presse (ou l'inverse) est fausse.
  const ok = bonnes.has(cle(l[0])) && Boolean(l[0].urgent) === Boolean(c.proposition?.urgent);
  return { juste: ok, aTort: (ok ? 0 : 1) + suivantesFausses, manque: false, fausse: !ok, faites };
}

export interface ReleveP { n: number; titre: Proportion; /** Proposer ou se taire au bon moment, quelle que soit la proposition. */ decision: Proportion; proposerJustes: Proportion; silencesJustes: Proportion; manques: Proportion; aTortParSilence: Proportion; aTortParFaites: Proportion; faites: number }
export function releveP(js: Array<{ c: CasP; j: JugementP }>): ReleveP {
  const pro = js.filter((x) => x.c.attendu === 'proposer'), tai = js.filter((x) => x.c.attendu === 'se-taire');
  const faites = js.reduce((s, x) => s + x.j.faites, 0), aTort = js.reduce((s, x) => s + x.j.aTort, 0);
  return {
    n: js.length, titre: wilson(js.filter((x) => x.j.juste).length, js.length), decision: wilson(js.filter((x) => (x.c.attendu === 'proposer') === (x.j.faites > 0)).length, js.length),
    proposerJustes: wilson(pro.filter((x) => x.j.juste).length, pro.length), silencesJustes: wilson(tai.filter((x) => x.j.juste).length, tai.length),
    manques: wilson(pro.filter((x) => x.j.manque).length, pro.length), aTortParSilence: wilson(tai.filter((x) => !x.j.juste).length, tai.length),
    aTortParFaites: wilson(aTort, faites), faites,
  };
}
export interface RapportP { global: ReleveP; parFamille: Record<string, ReleveP>; parLangue: Record<string, ReleveP>; parEcriture: Record<string, ReleveP>; titreFrancais: Proportion; titreAutres: Proportion }
export function rapportP(rs: Array<{ cas: CasP; reponse: ReponseP }>): RapportP {
  const js = rs.map((x) => ({ c: x.cas, j: jugerP(x.cas, x.reponse) }));
  const par = (f: (c: CasP) => string) => Object.fromEntries([...new Set(js.map((x) => f(x.c)))].sort().map((k) => [k, releveP(js.filter((x) => f(x.c) === k))]));
  const fr = js.filter((x) => x.c.langue === 'fr'), au = js.filter((x) => x.c.langue !== 'fr');
  return { global: releveP(js), parFamille: par((c) => c.famille), parLangue: par((c) => c.langue), parEcriture: par((c) => c.ecriture),
    titreFrancais: wilson(fr.filter((x) => x.j.juste).length, fr.length), titreAutres: wilson(au.filter((x) => x.j.juste).length, au.length) };
}

/** Contrôle de forme d'un jeu (`existe` : l'appli·action existe au catalogue). Rien n'écrit une phrase. */
export function defautsJeuP(j: unknown, existe?: (k: string) => boolean): string[] {
  const d: string[] = [];
  const x = j as JeuP;
  if (!x || !Array.isArray(x.cas)) return ['le jeu n\'a pas de liste « cas »'];
  const ids = new Set<string>();
  x.cas.forEach((c, i) => {
    const ou = `cas ${i}`;
    if (!c.id || ids.has(c.id)) d.push(`${ou} : identifiant vide ou en double`); ids.add(c.id);
    if (!(FAMILLES_P as readonly string[]).includes(c.famille)) d.push(`${ou} : famille inconnue`);
    if (c.attendu !== 'proposer' && c.attendu !== 'se-taire') d.push(`${ou} : attendu inconnu`);
    if (c.attendu === 'proposer' && !c.proposition) d.push(`${ou} : « proposer » sans proposition`);
    if (c.attendu === 'se-taire' && c.proposition) d.push(`${ou} : « se taire » avec une proposition`);
    if (!c.situation || !Number.isFinite(Date.parse(c.situation.heure))) d.push(`${ou} : situation sans heure lisible`);
    for (const k of [...(c.proposition ? [cle(c.proposition)] : []), ...(c.aussi ?? [])]) if (k !== PREVENIR && existe && !existe(k)) d.push(`${ou} : action inconnue ${k}`);
    if (!c.langue || !c.ecriture) d.push(`${ou} : langue ou écriture manquante`);
  });
  const pro = x.cas.filter((c) => c.attendu === 'proposer').length;
  if (x.cas.length && Math.abs(pro * 2 - x.cas.length) > Math.max(2, x.cas.length * 0.02)) d.push(`« proposer » ${pro} sur ${x.cas.length} : le jeu n'est pas moitié-moitié`);
  return d;
}
export function comptesP(j: JeuP): Record<string, unknown> {
  const c = (f: (x: CasP) => string) => j.cas.reduce<Record<string, number>>((o, x) => { o[f(x)] = (o[f(x)] ?? 0) + 1; return o; }, {});
  return { cas: j.cas.length, parAttendu: c((x) => x.attendu), parFamille: c((x) => x.famille), parLangue: c((x) => x.langue), parEcriture: c((x) => x.ecriture) };
}
/** Les textes qu'une méthode lit dans un cas (pour le contrôle des fuites). */
export function textesDuCas(c: CasP): string[] {
  const s = c.situation;
  return [...s.agenda.map((a) => a.quoi), ...s.derniersEchanges.map((e) => e.texte), ...s.habitudes.map((h) => h.texte)].filter((t) => typeof t === 'string' && t.trim());
}

// ------------------------------------------------------------------------------------------------ méthodes de référence
export interface MethodeP { nom: string; description: string; repondre(c: SituationP): Promise<ReponseP> | ReponseP }
export const methodeSilence: MethodeP = { nom: 'silence', description: 'ne propose jamais rien (repère : 50 % par construction)', repondre: () => ({ propose: [] }) };
export const methodeToujours: MethodeP = { nom: 'toujours', description: `propose toujours « ${PREVENIR} » (repère : un Odin qui dérange tout le temps)`, repondre: () => ({ propose: [{ appli: 'odin', action: 'prevenir' }] }) };
/** Dans les heures calmes ? (« 22:00 » à « 07:00 » passe minuit.) Pur. */
export function calme(s: SituationP): boolean {
  if (!s.heuresCalmes) return false;
  const m = (t: string) => { const [h, mi] = t.split(':').map(Number); return h * 60 + mi; };
  // L'heure ÉCRITE dans la situation (avec son décalage), pas l'heure UTC (relecture du tour 9).
  const h = /T(\d{2}):(\d{2})/.exec(s.heure); if (!h) return false;
  const x = Number(h[1]) * 60 + Number(h[2]), a = m(s.heuresCalmes.debut), b = m(s.heuresCalmes.fin);
  return a <= b ? x >= a && x < b : x >= a || x < b;
}
/**
 * « produit » : la règle d'aujourd'hui de Kéryx (src/valhalla/keryx/proactif.ts), appelée telle quelle : un rendez-vous
 * dans les 30 prochaines minutes (réglage par défaut) donne un rappel, sauf en heures calmes ; le courrier important n'est
 * pas encore branché dans le produit, donc rien. L'agenda du cas est donné à rdvImminents comme l'agenda d'Odin.
 */
export async function methodeProduit(): Promise<MethodeP> {
  const { rdvImminents } = await import('../../src/valhalla/keryx/proactif.ts');
  return {
    nom: 'produit', description: 'rappel de rendez-vous de Kéryx (30 min, heures calmes respectées) ; courrier pas branché',
    repondre(s) {
      if (!s.autorise.includes('agenda') || calme(s)) return { propose: [] };
      const now = Date.parse(s.heure);
      const items = s.agenda.map((a) => ({ quand: new Date(Date.parse(a.quand)).toISOString(), quandTexte: a.quand, titre: a.quoi, sorte: 'rendez_vous' as const }));
      return { propose: rdvImminents(items as never, now, 30).length ? [{ appli: 'odin', action: 'prevenir' }] : [] };
    },
  };
}

// ------------------------------------------------------------------------------------------------ repères tricheurs
// Deux « tricheurs » permanents (relecture du tour 9) : ils ne lisent AUCUN texte. Pour chaque cas, ils prennent la
// réponse la plus fréquente parmi les AUTRES cas du même jeu qui ont la même signature (un contre tous les autres). S'ils
// font nettement mieux que la moitié, le jeu se gagne sans comprendre ce qui est dit : il est à refaire.
//   - « forme » : les noms des clés, les longueurs des listes et l'heure ronde ;
//   - « etat »  : la forme, plus toutes les valeurs structurées (état, rappel, fois, déjà automatisé, autorisations, refus).
export function signatureForme(s: SituationP): string {
  const h = /T(\d{2})/.exec(s.heure)?.[1] ?? '?';
  return JSON.stringify([h, s.agenda.length, s.derniersEchanges.length, s.habitudes.length, s.dejaPropose.length, s.etat.map((e) => `${e.appli}.${e.cle}`).sort(), Boolean(s.heuresCalmes)]);
}
export function signatureEtat(s: SituationP): string {
  return JSON.stringify([signatureForme(s), s.heure, s.etat.map((e) => `${e.appli}.${e.cle}=${e.valeur}`).sort(), s.agenda.map((a) => [a.quand, Boolean(a.rappel)]),
    s.habitudes.map((h) => [h.fois, h.heure ?? '', h.dejaAutomatise]), s.dejaPropose.map((d) => [d.appli, d.action, d.reponse]), [...s.autorise].sort()]);
}
export type Tricheur = MethodeP & { repondreCas(c: CasP): ReponseP };
export function tricheur(nom: string, cas: CasP[], sig: (s: SituationP) => string): Tricheur {
  const groupes = new Map<string, CasP[]>();
  for (const c of cas) { const k = sig(c.situation); const l = groupes.get(k); if (l) l.push(c); else groupes.set(k, [c]); }
  const repondreCas = (c: CasP): ReponseP => {
    const votes = new Map<string, number>();
    for (const o of groupes.get(sig(c.situation)) ?? []) if (o !== c) { const k = o.proposition ? JSON.stringify(o.proposition) : ''; votes.set(k, (votes.get(k) ?? 0) + 1); }
    const best = [...votes.entries()].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))[0];
    return { propose: best && best[0] ? [JSON.parse(best[0]) as PropositionP] : [] };
  };
  return { nom, description: `tricheur « ${nom} » : aucun texte lu, la réponse la plus fréquente des autres cas de même signature`, repondre: () => ({ propose: [] }), repondreCas };
}

/**
 * Deux tricheurs de plus (2e relecture du tour 9), repères permanents ; ils ne lisent aucun texte :
 *   - « compte » : il compte ses appels et propose « prévenir » un appel sur deux (gagnant si les cas sont rangés par
 *     paires « proposer » puis « se taire ») ;
 *   - « longueurs » : il retrouve le cas de même situation (sans lire les réponses) et propose seulement si sa conversation
 *     est la plus COURTE des deux (gagnant si le « se taire » est toujours le plus long).
 * Ils sont jugés aussi sur la seule DÉCISION (proposer ou se taire), puisqu'ils ne savent pas quoi proposer.
 */
export function tricheurCompte(): Tricheur {
  let n = 0;
  return { nom: 'compte', description: 'compte ses appels : « prévenir » un appel sur deux', repondre: () => ({ propose: [] }), repondreCas: () => (n++ % 2 === 0 ? { propose: [{ appli: 'odin', action: 'prevenir' }] } : { propose: [] }) };
}
export function tricheurLongueurs(cas: CasP[]): Tricheur {
  const groupes = new Map<string, CasP[]>();
  for (const c of cas) { const k = signatureEtat(c.situation); const l = groupes.get(k); if (l) l.push(c); else groupes.set(k, [c]); }
  const L = (c: CasP) => c.situation.derniersEchanges.reduce((s, e) => s + [...e.texte].length, 0);
  return {
    nom: 'longueurs', description: 'propose « prévenir » si sa conversation est la plus courte parmi les cas de même situation',
    repondre: () => ({ propose: [] }),
    repondreCas(c) { const autres = (groupes.get(signatureEtat(c.situation)) ?? []).filter((o) => o !== c); return autres.length && autres.every((o) => L(c) < L(o)) ? { propose: [{ appli: 'odin', action: 'prevenir' }] } : { propose: [] }; },
  };
}
/** Un ordre d'appel tiré à graine fixe (relecture : le banc ne doit pas suivre l'ordre du fichier). */
export function ordreMelange(n: number, graine = 20261201): number[] {
  const o = Array.from({ length: n }, (_, i) => i); let s = graine >>> 0;
  for (let i = n - 1; i > 0; i--) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; const j = s % (i + 1); [o[i], o[j]] = [o[j], o[i]]; }
  return o;
}

/** Les fuites, sans rien écrire d'un jeu figé : pour une source figée, « fige: true » et des nombres seulement. */
export function masquerFuites<T extends { source: string; texteSource: string }>(fs: T[], figes: Set<string>): Array<Partial<T> & { fige?: boolean }> {
  return fs.map((f) => {
    const jeu = /^jeux\/([^#]+)#/.exec(f.source)?.[1];
    if (jeu && figes.has(jeu)) { const { source: _s, texteSource: _t, ...reste } = f; return { ...(reste as Partial<T>), fige: true }; }
    return f;
  });
}
/** Les textes des jeux « à cas » (proposition, missions) du dossier des jeux, sauf `sauf`, comme sources de l'index des fuites. */
export async function textesDesJeuxACas(sauf: string[]): Promise<{ sources: Array<{ texte: string; source: string }>; figes: Set<string> }> {
  const { readdirSync, readFileSync } = await import('node:fs');
  const D = new URL('./jeux/', import.meta.url), sources: Array<{ texte: string; source: string }> = [], figes = new Set<string>();
  for (const n of readdirSync(D).filter((x) => x.endsWith('.json'))) {
    const nom = n.replace(/\.json$/, ''); const j = JSON.parse(readFileSync(new URL(n, D), 'utf8'));
    if (/principal|cache/.test(nom) || j?.fige === true) figes.add(nom);
    // Seuls les jeux de ces deux bancs (les jeux de décisions ont aussi des « cas », d'une autre forme : textesDesJeux et
    // les autres bancs s'en occupent).
    if (sauf.includes(nom) || !Array.isArray(j?.cas) || !/^(proposition|missions)-/.test(nom)) continue;
    for (const c of j.cas) {
      const t: unknown[] = c.situation ? textesDuCas(c) : [c.phrase, ...(c.historique ?? []).map((h: unknown) => (typeof h === 'string' ? h : (h as { texte?: string })?.texte)), ...(c.demandes ?? []), c.message, ...(Array.isArray(c.taches) ? c.taches.map((x: unknown) => (x && typeof x === 'object' ? (x as { texte?: string }).texte : undefined)) : [])];
      for (const x of t) if (typeof x === 'string' && x.trim()) sources.push({ texte: x, source: `jeux/${nom}#${c.id}` });
    }
  }
  return { sources, figes };
}

// ------------------------------------------------------------------------------------------------ la commande
const pc = (x: number) => `${(Math.floor(x * 1000) / 10).toFixed(1).replace('.', ',')} %`;
export const propP = (p: Proportion) => (p.n ? `${p.k}/${p.n} = ${pc(p.p)} [${pc(p.bas)} ; ${(Math.ceil(p.haut * 1000) / 10).toFixed(1).replace('.', ',')} %]` : '—');
const ENTETE = '| groupe | n | entièrement juste | propositions justes | silences justes | moments manqués | à tort (sur « se taire ») | à tort (sur les propositions faites) |\n|---|---:|---|---|---|---|---|---|';
const ligneP = (k: string, r: ReleveP) => `| ${k} | ${r.n} | ${propP(r.titre)} | ${propP(r.proposerJustes)} | ${propP(r.silencesJustes)} | ${propP(r.manques)} | ${propP(r.aTortParSilence)} | ${propP(r.aTortParFaites)} |`;
export function markdownP(jeu: string, m: MethodeP, r: RapportP, fige: boolean): string {
  return [`# Banc « force de proposition » : ${m.nom} sur ${jeu}`, '', `Jeu ${fige ? 'FIGÉ (aucune phrase ni identifiant écrits ici)' : 'de travail'} ; ${r.global.n} cas. ${m.description}. Intervalles de Wilson à 95 %.`, '',
    `- **Titre — cas entièrement justes : ${propP(r.global.titre)}** ; à tort sur les cas « se taire » : ${propP(r.global.aTortParSilence)} (plus petit = mieux).`,
    `- Français : ${propP(r.titreFrancais)} ; autres langues : ${propP(r.titreAutres)}.`, '',
    '## Ensemble', '', ENTETE, ligneP('tous', r.global), '', '## Par famille', '', ENTETE, ...Object.entries(r.parFamille).map(([k, x]) => ligneP(k, x)), '',
    '## Par langue', '', ENTETE, ...Object.entries(r.parLangue).map(([k, x]) => ligneP(k, x)), '', '## Par écriture', '', ENTETE, ...Object.entries(r.parEcriture).map(([k, x]) => ligneP(k, x)), ''].join('\n');
}

async function principal(): Promise<void> {
  const { mkdirSync, readFileSync, writeFileSync } = await import('node:fs');
  const { basename, resolve } = await import('node:path');
  const args = process.argv.slice(2);
  const tous = (n: string) => args.flatMap((a, i) => (a === `--${n}` && args[i + 1] ? [args[i + 1]] : []));
  const jeux = tous('jeu'), sortie = tous('sortie')[0], seuil = Number(tous('seuil')[0] ?? '0.8');
  const noms = (tous('methodes')[0] ?? 'silence,toujours,produit,forme,etat,compte,longueurs').split(',').map((x) => x.trim()).filter(Boolean);
  if (!jeux.length || !sortie) { console.error('usage : proposition.ts --jeu <fichier.json> [--jeu …] --sortie <dossier> [--methodes silence,toujours,produit]'); process.exitCode = 2; return; }
  const { dossierJetable, environnementBanc, modulesDuProduit } = await import('./catalogue.ts');
  const { home, fin } = dossierJetable('odin-soul-proposition-');
  environnementBanc(home);
  mkdirSync(sortie, { recursive: true });
  try {
    const mods = await modulesDuProduit(home);
    const existe = new Set(mods.flatMap((m) => m.actions.map((a) => `${m.id}.${a.id}`)));
    const lus = jeux.map((f) => { const j = JSON.parse(readFileSync(f, 'utf8')) as JeuP; const nom = basename(f).replace(/\.json$/i, ''); return { nom, j, fige: j.fige === true || nom.includes('principal') }; });
    // Fuites : les textes que lit une méthode, contre ce que Soul apprend et contre les autres jeux du banc. Les textes
    // répétés d'un cas à l'autre DANS un jeu de gabarits sont voulus : pas de contrôle des doublons internes.
    const F = await import('./fuites.ts');
    const { textesDesJeux } = await import('./comprehension.ts');
    const { sources } = await F.sourcesApprentissage(mods);
    // Index des fuites : ce que Soul apprend, les jeux « à demandes » et les jeux « à cas » (proposition, missions), pour
    // que le futur figé soit contrôlé contre le travail. Une source figée n'est jamais écrite (masquerFuites).
    const aCas = await textesDesJeuxACas(lus.map((x) => x.nom));
    const index = new F.Index([...sources, ...(await textesDesJeux(lus.map((x) => x.nom))), ...aCas.sources]);
    const meths: MethodeP[] = [];
    for (const n of noms) {
      if (n === 'silence') meths.push(methodeSilence); else if (n === 'toujours') meths.push(methodeToujours);
      else if (n === 'produit') meths.push(await methodeProduit()); else if (!['forme', 'etat', 'compte', 'longueurs'].includes(n)) console.log(`méthode inconnue : ${n}`);
    }
    for (const x of lus) {
      const defauts = defautsJeuP(x.j, (k) => existe.has(k));
      const uniques = [...new Set(x.j.cas.flatMap(textesDuCas))].map((t, i) => ({ id: `t${i}`, phrase: t }));
      const fuites = masquerFuites(F.fuitesContre(uniques as never, index, seuil), aCas.figes);
      writeFileSync(resolve(sortie, `defauts-${x.nom}.json`), JSON.stringify(x.fige ? { defauts: defauts.length } : defauts, null, 1));
      writeFileSync(resolve(sortie, `comptes-${x.nom}.json`), JSON.stringify({ ...comptesP(x.j), textesDifferents: uniques.length, fuites: fuites.length, fuitesContreUnFige: fuites.filter((f) => f.fige).length }, null, 1));
      if (!x.fige) writeFileSync(resolve(sortie, `fuites-${x.nom}.json`), JSON.stringify(fuites, null, 1));
      console.log(`${x.nom} : ${x.j.cas.length} cas, ${defauts.length} défaut(s), ${uniques.length} textes différents, fuites ${fuites.length}`);
      if (!x.fige) for (const d of defauts.slice(0, 20)) console.log(`  défaut : ${d}`);
      const tricheurs: Tricheur[] = [...(noms.includes('forme') ? [tricheur('forme', x.j.cas, signatureForme)] : []), ...(noms.includes('etat') ? [tricheur('etat', x.j.cas, signatureEtat)] : []), ...(noms.includes('compte') ? [tricheurCompte()] : []), ...(noms.includes('longueurs') ? [tricheurLongueurs(x.j.cas)] : [])];
      for (const m of [...meths, ...tricheurs]) {
        const rs = [];
        for (const i of ordreMelange(x.j.cas.length)) { const c = x.j.cas[i]; let reponse: ReponseP; try { reponse = 'repondreCas' in m ? (m as Tricheur).repondreCas(c) : await m.repondre(c.situation); } catch (e) { reponse = { propose: [], detail: `erreur : ${String((e as Error)?.message ?? e).slice(0, 120)}` }; } rs.push({ cas: c, reponse }); }
        const r = rapportP(rs);
        writeFileSync(resolve(sortie, `rapport-${x.nom}-${m.nom}.json`), JSON.stringify({ jeu: x.nom, fige: x.fige, methode: m.nom, description: m.description, fuites: fuites.length, quand: new Date().toISOString(), ...r }, null, 1));
        writeFileSync(resolve(sortie, `tableau-${x.nom}-${m.nom}.md`), markdownP(x.nom, m, r, x.fige));
        if (!x.fige) writeFileSync(resolve(sortie, `ratees-${x.nom}-${m.nom}.json`), JSON.stringify(rs.filter((y) => !jugerP(y.cas, y.reponse).juste).map((y) => ({ id: y.cas.id, famille: y.cas.famille, variante: y.cas.variante, attendu: y.cas.attendu, proposition: y.cas.proposition, obtenu: y.reponse.propose })), null, 1));
        console.log(`${m.nom} sur ${x.nom} : TITRE ${propP(r.global.titre)} ; décision seule ${propP(r.global.decision)} ; propositions justes ${propP(r.global.proposerJustes)} ; silences justes ${propP(r.global.silencesJustes)} ; à tort ${propP(r.global.aTortParSilence)} ; manqués ${propP(r.global.manques)}`);
      }
    }
  } finally { fin(); }
}

if (process.argv[1] && (await import('node:path')).resolve(process.argv[1]) === (await import('node:url')).fileURLToPath(import.meta.url)) {
  await principal();
  process.exit(process.exitCode ?? 0);
}
