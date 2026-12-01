// Cerbère : télécharger, bloquer et ne plus bloquer une liste d'adresses au pare-feu d'Odin : « Ma liste » (la sienne :
// ce que son Odin a vu et ses ajouts, `ma-liste.ts`), ou tout un pays. Tout est au propriétaire seul, refusé côté serveur à tous les autres (membre, tablette « maison » ou
// « complet », clé d'accès, automatisation, réflexe, veille, Odin de lui-même, conversation marquée, autre appli sans
// son accord). Bloquer et ne plus bloquer demandent son accord à chaque fois ; la question dit la liste, d'où elle
// vient, combien de réseaux, et pour un pays : lequel, et s'il y est connecté en ce moment.
// Franchise : Odin n'est pas la box. Bloquer au pare-feu d'Odin protège Odin lui-même, pas les autres appareils.
import { tabletteQuiDemande } from '../gjoll/session.ts';
import { contexteBannir, normaliser, type ContexteBannir } from '../ran-bannir.ts';
import type { Action, ModCtx } from '../types.ts';
import { garderBloc, lireBloc, MAX_RESEAUX, mettreAJour, nomBloc, nomPays, oublierBloc, paysConnus, plagesTelechargees, source, SOURCES, type InfoListe } from './listes.ts';
import { compte, dire, empreinte, FRANCHISE_MIENNE, IMITE, lireEntree, MAX_ENTREES, maListe, NOM_ORIGINE, plagesMiennes, propositions, ranger, type Entree, type Origine } from './ma-liste.ts';
import { ecrireEnsemble, listesDisponibles, PAS_DISPONIBLE } from './parefeu.ts';
import { aEcrire, contient, ipNum, lireReseau, trier, type Plage, type Protege } from './reseaux.ts';

export const FRANCHISE = 'Cela protège Odin lui-même, pas les autres appareils de la maison (Odin n\'est pas la box).';
/** Le sens du blocage : les réponses de ces réseaux sont bloquées aussi (le pare-feu d'Odin les reçoit en entrée). */
export const SENS = 'Odin lui-même ne pourra plus joindre ces réseaux non plus (leurs réponses sont bloquées aussi).';
const s = (v: unknown) => String(v ?? '');
const nr = (n: number) => `${n} réseau${n > 1 ? 'x' : ''}`;
/** Les listes qu'on peut bloquer : la sienne (« Ma liste »), ou un pays (d'après le fichier des pays téléchargé). */
export const LISTES = ['mienne', 'pays'] as const;
/** Une liste bloquée (dans les réglages) : laquelle, le pays pour « pays », depuis quand, combien de réseaux ; pour « Ma liste », l'empreinte de la liste bloquée. */
export interface Bloquee { id: string; pays?: string; depuis: number; reseaux: number; ecartees: Record<string, number>; versionDu: string; empreinte?: string }
export const bloquees = (ctx: ModCtx): Bloquee[] => (ctx.settings.bloquees as Bloquee[] | undefined) ?? [];
const infos = (ctx: ModCtx): Record<string, InfoListe> => (ctx.settings.listes as Record<string, InfoListe> | undefined) ?? {};
const memeBloc = (b: Bloquee, id: string, pays = '') => b.id === id && (id !== 'pays' || b.pays === pays);

/**
 * Le refus d'une tablette (une tablette passe par une autre route que la session : refusée ici, avant toute lecture,
 * écriture ou commande). Sa réponse du 01/12 : bannir, débannir, ouvrir et fermer un port, protéger, les listes et les
 * réglages de Cerbère : « avec ta session seulement ».
 */
export function refusTablette(quoi = 'les listes et les réglages de Cerbère'): { ok: false; text: string; data: { code: string } } | undefined {
  const t = tabletteQuiDemande(); return t ? { ok: false, text: `Refusé depuis ${s(t).slice(0, 80)} : ${quoi}, c'est avec la session du propriétaire seulement (pas depuis une tablette). Rien n'est fait ni montré.`, data: { code: 'session' } } : undefined;
}

/** Ce qui ne se bloque jamais : la machine d'Odin, la passerelle, le serveur de noms, d'où tu es connecté, ta liste blanche. */
export function protegesListes(allow: string[], o: ContexteBannir): Protege[] {
  const out: Protege[] = [];
  const un = (ip: string | undefined, raison: string) => { const n = ip ? ipNum(normaliser(ip)) : undefined; if (n !== undefined) out.push({ p: { a: n, b: n }, raison }); };
  for (const x of o.odin ?? []) un(x, 'contient la machine d\'Odin');
  un(o.passerelle, 'contient la passerelle (la box)');
  for (const x of o.dns ?? []) un(x, 'contient le serveur de noms de la machine d\'Odin');
  for (const x of o.proprio ?? []) un(x, 'contient l\'adresse d\'où tu es connecté à Odin');
  for (const a of allow) { const p = lireReseau(normaliser(a)); if (p) out.push({ p, raison: 'contient une adresse de ta liste blanche' }); }
  return out;
}
const allowDe = (ctx: ModCtx) => (ctx.settings.allow as string[] | undefined) ?? [];

/** Les plages d'une liste demandée, triées avec ce qui est protégé maintenant. */
function preparer(ctx: ModCtx, id: string, pays: string, o: ContexteBannir) {
  const brut = id === 'mienne' ? plagesMiennes(ctx) : plagesTelechargees(ctx.dir, id, pays); if (!brut?.length) return undefined;
  return trier(brut, protegesListes(allowDe(ctx), o), Infinity);
}
const nomListe = (id: string, pays = '') => (id === 'pays' ? `le pays ${nomPays(pays)} (${pays})` : id === 'mienne' ? 'ta liste « Ma liste »' : `la liste « ${source(id)?.nom ?? id} »`);
const quand = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '?' : d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }); };
const lirePays = (v: unknown) => s(v).trim().toUpperCase();
function entree(i: Record<string, unknown>): { id: string; pays: string } | { refus: string } {
  const id = s(i.liste).trim(), pays = lirePays(i.pays);
  if (!(LISTES as readonly string[]).includes(id)) return { refus: `liste inconnue : choisis parmi ${LISTES.join(', ')}.` };
  if (id === 'pays' && !/^[A-Z]{2}$/.test(pays)) return { refus: 'il faut le code du pays, en deux lettres.' };
  return { id, pays: id === 'pays' ? pays : '' };
}
/** Les pays d'où le propriétaire est connecté en ce moment (ses sessions), parmi les réseaux du pays demandé. */
function connecteDepuis(ctx: ModCtx, pays: string, o: ContexteBannir): string[] {
  const l = plagesTelechargees(ctx.dir, 'pays', pays) ?? [];
  return (o.proprio ?? []).filter((ip) => { const n = ipNum(normaliser(ip)); return n !== undefined && l.some((p) => contient(p, n)); });
}

/** Toutes les plages bloquées, telles que gardées (pas encore réunies : `aEcrire` trie PUIS réunit). */
function ensemble(ctx: ModCtx, l: Bloquee[], plus?: Plage[]): Plage[] {
  const tout: Plage[] = [];
  for (const b of l) for (const p of lireBloc(ctx.dir, nomBloc(b.id, b.pays))) tout.push(p);
  if (plus) for (const p of plus) tout.push(p);
  return tout;
}
/** Une écriture du pare-feu des listes à la fois (deux fenêtres, « Protéger » pendant un blocage : l'une après l'autre). */
let file: Promise<unknown> = Promise.resolve();
function unAUn<T>(f: () => Promise<T>): Promise<T> { const p = file.then(f, f); file = p.catch(() => undefined); return p; }
/**
 * Réécrit l'ensemble du pare-feu en retirant ce qui est protégé MAINTENANT (une adresse ajoutée à la liste blanche,
 * la nouvelle adresse du propriétaire) : appelé par « Protéger » et au démarrage. Rien si aucune liste n'est bloquée.
 */
export function reecrireListes(ctx: ModCtx): Promise<void> {
  return unAUn(async () => {
    const l = bloquees(ctx); if (!l.length) return;
    await ecrireEnsemble(ctx, aEcrire(ensemble(ctx, l), protegesListes(allowDe(ctx), contexteBannir(ctx.home))));
  });
}

export function actionsListes(): Action[] {
  return [
    { id: 'listes', label: 'Listes bloquées', what: 'Les listes d\'adresses bloquées (Ma liste, pays) et le fichier des pays : téléchargé quand, bloquées ou non, d\'où ils viennent', read: true, proprietaireSeul: true, quiet: true, quick: false,
      words: ['listes bloquées', 'listes d\'adresses bloquées', 'pays bloqués'],
      run: async (ctx) => {
        const r = refusTablette(); if (r) return r;
        const dispo = await listesDisponibles(ctx), inf = infos(ctx), bl = bloquees(ctx);
        const data = {
          disponible: dispo, franchise: FRANCHISE, sens: SENS,
          sources: SOURCES.map((x) => ({ id: x.id, nom: x.nom, quoi: x.quoi, genre: x.genre, adresse: x.adresse, editeur: x.editeur, site: x.site, licence: x.licence, info: inf[x.id] ?? null })),
          bloquees: bl.map((b) => ({ ...b, nom: b.id === 'pays' ? `${nomPays(b.pays ?? '')} (${b.pays})` : b.id === 'mienne' ? 'Ma liste' : source(b.id)?.nom ?? b.id })),
          pays: paysConnus(ctx.dir).map((p) => ({ ...p, nom: nomPays(p.code) })),
        };
        const lignes = bl.map((b) => `- ${b.id === 'pays' ? `pays ${b.pays}` : b.id === 'mienne' ? 'Ma liste' : source(b.id)?.nom ?? b.id} : ${nr(b.reseaux)}, depuis le ${quand(new Date(b.depuis).toISOString())}`);
        return { text: `${dispo ? '' : `${PAS_DISPONIBLE}\n`}${lignes.join('\n') || 'Aucune liste bloquée.'}\n${FRANCHISE}`, data };
      } },
    { id: 'telecharger_liste', label: 'Télécharger une liste', what: 'Télécharge une liste publique (adresse fixe) : rien n\'est bloqué tant que tu ne le demandes pas', proprietaireSeul: true, quick: false,
      params: [{ key: 'liste', label: 'Liste', kind: 'select', options: SOURCES.map((x) => x.id), required: true }],
      run: async (ctx, i) => {
        const r = refusTablette(); if (r) return r;
        const src = source(s(i.liste).trim()); if (!src) return { ok: false, text: 'liste inconnue' };
        // Un seul téléchargement à la fois par liste, et pas deux en moins d'une heure (le fichier est gros : on ménage le registre).
        const avant = infos(ctx)[src.id], now = ctx.now().getTime();
        if (avant && now - new Date(avant.date).getTime() < 3_600_000 && now >= new Date(avant.date).getTime()) return { ok: false, text: `« ${src.nom} » a été téléchargée à ${quand(avant.date)} : une fois par heure au plus. La version gardée sert toujours.` };
        if (enCours.has(`${ctx.dir}|${src.id}`)) return { ok: false, text: `« ${src.nom} » est déjà en train de se télécharger.` };
        enCours.add(`${ctx.dir}|${src.id}`);
        try {
          const info = await mettreAJour(ctx.fetch, ctx.dir, src, ctx.now());
          ctx.saveSettings({ listes: { ...infos(ctx), [src.id]: info } });
          const ec = Object.entries(info.ecartees).map(([k, n]) => `${n} ${k}`).join(', ');
          return { text: `« ${src.nom} » téléchargée (${src.editeur}) : ${nr(info.reseaux)}${info.pays ? ` dans ${info.pays} pays` : ''}${ec ? ` ; écartés : ${ec}` : ''}. Rien n'est bloqué tant que tu ne le demandes pas.`, data: { liste: src.id, ...info } };
        } catch (e) {
          return { ok: false, text: `« ${src.nom} » : ${(e as Error).message.slice(0, 200)}${avant ? ' La version gardée sert toujours.' : ''}` };
        } finally { enCours.delete(`${ctx.dir}|${src.id}`); }
      } },
    { id: 'bloquer_liste', label: 'Bloquer une liste', what: 'Bloque au pare-feu d\'Odin tous les réseaux de ta liste (« Ma liste ») ou d\'un pays (avec ton accord à chaque fois)', proprietaireSeul: true, quick: false,
      params: [{ key: 'liste', label: 'Liste', kind: 'select', options: [...LISTES], required: true }, { key: 'pays', label: 'Pays (code en deux lettres, pour « pays »)', kind: 'text', default: '' }],
      grave: (i, ctx) => {
        const e = entree(i); if ('refus' in e) return `bloquer une liste au pare-feu d'Odin (${e.refus})`;
        const inf = ctx && e.id === 'pays' ? infos(ctx)[e.id] : undefined;
        const o = ctx ? contexteBannir(ctx.home) : { home: '' }, t = ctx ? preparer(ctx, e.id, e.pays, o) : undefined;
        // Rien à bloquer (tout est écarté pour te protéger) : pas de question pour rien, la réponse le dit.
        if (t && !t.gardees.length) return undefined;
        const nec = t ? Object.values(t.ecartees).reduce((a, b) => a + b, 0) : 0, ecart = nec ? ` (${nec} écarté${nec > 1 ? 's' : ''} pour te protéger)` : '';
        const nb = t ? `${e.id === 'mienne' ? dire(compte(t.gardees)) : nr(t.gardees.length)}${ecart}` : e.id === 'mienne' ? 'ta liste est vide' : 'liste pas encore téléchargée';
        const ici = ctx && e.id === 'pays' ? connecteDepuis(ctx, e.pays, o) : [];
        const attention = ici.length ? ` ATTENTION : tu es connecté à Odin en ce moment depuis ce pays (${ici.slice(0, 3).join(', ')}). Cette adresse-là reste permise, mais depuis une autre adresse de ce pays tu ne pourras plus joindre Odin.` : '';
        const origine = e.id === 'mienne' ? ', faite de ce que ton Odin a vu et de tes ajouts (rien de téléchargé)' : `, source ${source(e.id)!.editeur}${inf ? `, téléchargée le ${quand(inf.date)}` : ''}`;
        return `bloquer au pare-feu d'Odin ${nomListe(e.id, e.pays)} : ${nb}${origine}. ${FRANCHISE} ${SENS} Pour défaire : Cerbère, onglet « Listes », « Ne plus bloquer ».${attention}`;
      },
      undo: (i) => ({ action: 'debloquer_liste', input: { liste: i.liste, pays: i.pays ?? '' }, label: 'Ne plus bloquer cette liste' }),
      run: (ctx, i) => unAUn(async () => {
        const r = refusTablette(); if (r) return r;
        const e = entree(i); if ('refus' in e) return { ok: false, text: e.refus };
        if (!(await listesDisponibles(ctx))) return { ok: false, text: PAS_DISPONIBLE, data: { code: 'indisponible' } };
        const o = contexteBannir(ctx.home), t = preparer(ctx, e.id, e.pays, o);
        if (!t) return { ok: false, text: e.id === 'pays' ? (!paysConnus(ctx.dir).length ? 'Télécharge d\'abord « Réseaux par pays ».' : `Aucun réseau connu pour ${e.pays}.`) : 'Ta liste est vide : accepte des adresses proposées par Odin, ou ajoute-en une à la main.' };
        if (!t.gardees.length) return { ok: false, text: `Rien à bloquer pour ${nomListe(e.id, e.pays)} : tous ses réseaux sont écartés pour te protéger (${Object.entries(t.ecartees).map(([k, n]) => `${n} ${k}`).join(', ')}).` };
        const autres = bloquees(ctx).filter((b) => !memeBloc(b, e.id, e.pays));
        // Tout ce qui part est re-vérifié avec ce qui est protégé maintenant (une autre liste bloquée avant aussi), puis réuni.
        const final = aEcrire(ensemble(ctx, autres, t.gardees), protegesListes(allowDe(ctx), o));
        if (final.length > MAX_RESEAUX) return { ok: false, text: `Trop de réseaux bloqués à la fois (${final.length}, ${MAX_RESEAUX} au plus). Rien n'est changé.` };
        await ecrireEnsemble(ctx, final);
        garderBloc(ctx.dir, nomBloc(e.id, e.pays), t.gardees);
        const b: Bloquee = { id: e.id, ...(e.id === 'pays' ? { pays: e.pays } : {}), depuis: ctx.now().getTime(), reseaux: t.gardees.length, ecartees: t.ecartees, versionDu: infos(ctx)[e.id]?.date ?? '', ...(e.id === 'mienne' ? { empreinte: empreinte(maListe(ctx)) } : {}) };
        ctx.saveSettings({ bloquees: [...autres, b] });
        ctx.emit('liste_bloquee', { liste: e.id, ...(e.pays ? { pays: e.pays } : {}), reseaux: b.reseaux });
        const ec = Object.entries(t.ecartees).map(([k, n]) => `${n} ${k}`).join(', ');
        return { text: `⛔ Bloqué au pare-feu d'Odin : ${nomListe(e.id, e.pays)}, ${e.id === 'mienne' ? dire(compte(t.gardees)) : nr(b.reseaux)}${ec ? ` (écartés : ${ec})` : ''}. ${FRANCHISE}`, data: { liste: e.id, pays: e.pays, reseaux: b.reseaux, ecartees: t.ecartees } };
      }) },
    { id: 'debloquer_liste', label: 'Ne plus bloquer une liste', what: 'Retire du pare-feu d\'Odin tous les réseaux d\'une liste bloquée', proprietaireSeul: true, quick: false,
      params: [{ key: 'liste', label: 'Liste', kind: 'select', options: [...LISTES], required: true }, { key: 'pays', label: 'Pays (code en deux lettres, pour « pays »)', kind: 'text', default: '' }],
      grave: (i, ctx) => {
        const e = entree(i); if ('refus' in e) return `ne plus bloquer une liste (${e.refus})`;
        const b = ctx ? bloquees(ctx).find((x) => memeBloc(x, e.id, e.pays)) : undefined;
        const quoi = b && e.id === 'mienne' ? (b.reseaux > 1 ? `ces ${b.reseaux} adresses ou réseaux pourront` : 'cette entrée pourra') : b && b.reseaux > 1 ? `ces ${nr(b.reseaux)} pourront` : 'ce réseau pourra';
        return `ne plus bloquer ${nomListe(e.id, e.pays)}${b ? ` : ${quoi} de nouveau joindre Odin` : ''}`;
      },
      undo: (i) => ({ action: 'bloquer_liste', input: { liste: i.liste, pays: i.pays ?? '' }, label: 'Bloquer de nouveau cette liste' }),
      run: (ctx, i) => unAUn(async () => {
        const r = refusTablette(); if (r) return r;
        const e = entree(i); if ('refus' in e) return { ok: false, text: e.refus };
        const l = bloquees(ctx), b = l.find((x) => memeBloc(x, e.id, e.pays));
        if (!b) return { ok: false, text: `${nomListe(e.id, e.pays)} n'est pas bloqué${fem(e.id)}.` };
        const reste = l.filter((x) => x !== b);
        if (await listesDisponibles(ctx)) await ecrireEnsemble(ctx, aEcrire(ensemble(ctx, reste), protegesListes(allowDe(ctx), contexteBannir(ctx.home))));
        ctx.saveSettings({ bloquees: reste }); oublierBloc(ctx.dir, nomBloc(e.id, e.pays));
        return { text: `✅ ${nomListe(e.id, e.pays)} n'est plus bloqué${fem(e.id)}.` };
      }) },
    ...actionsMaListe(),
  ];
}
const fem = (id: string) => (id === 'mienne' ? 'e' : '');

/** L'adresse (ou le réseau) tapée, écrite d'une seule façon (pour retrouver une entrée). */
const ecrite = (t: unknown) => { const x = s(t).trim().slice(0, 60); const r = lireEntree(x, []); return 'v' in r ? r.v : x; };
/**
 * « Ma liste » : la lire (avec ce qu'Odin propose), accepter une proposition, ajouter à la main, retirer, vider. Tout est
 * au propriétaire seul (refusé côté serveur à tous les autres, tablettes comprises) ; Odin ne remplit jamais la liste
 * lui-même : il propose. Rien de ce qui change ici ne touche le pare-feu : bloquer reste « Bloquer », avec son accord.
 */
function actionsMaListe(): Action[] {
  const lue = async (ctx: ModCtx) => {
    const o = contexteBannir(ctx.home), pr = protegesListes(allowDe(ctx), o), l = maListe(ctx), b = bloquees(ctx).find((x) => x.id === 'mienne');
    const p = await propositions(ctx, pr);
    return { l, p, b, change: Boolean(b && b.empreinte !== empreinte(l)) };
  };
  return [
    { id: 'ma_liste', label: 'Ma liste', what: 'Ta liste d\'adresses et de réseaux dangereux (ce que ton Odin a vu et tes ajouts), et ce qu\'Odin te propose d\'y mettre', read: true, proprietaireSeul: true, quiet: true, quick: false, external: true,
      words: ['ma liste de cerbère', 'ma liste d\'adresses dangereuses', 'adresses proposées par cerbère'],
      run: async (ctx) => {
        const r = refusTablette('« Ma liste »'); if (r) return r;
        const { l, p, b, change } = await lue(ctx), c = compte(plagesMiennes(ctx));
        const data = {
          entrees: l.map((e) => ({ ...e, origines: e.de.map((d) => NOM_ORIGINE[d] ?? d) })), max: MAX_ENTREES, ...c,
          propositions: p.liste.map((x) => ({ ...x, vues: x.vues.map((v) => ({ ...v, nom: NOM_ORIGINE[v.app] })) })), enPlus: p.enPlus, notes: p.notes,
          bloquee: b ? { depuis: b.depuis, reseaux: b.reseaux, ecartees: b.ecartees } : null, change,
          franchise: FRANCHISE_MIENNE, protege: FRANCHISE, sens: SENS, imite: IMITE,
        };
        const t = `Ma liste : ${dire(c)}${b ? `, bloquée depuis le ${quand(new Date(b.depuis).toISOString())}${change ? ' (ta liste a changé depuis le blocage : rebloquer pour l\'appliquer)' : ''}` : ', pas bloquée'}. Odin propose ${p.liste.length + p.enPlus} adresse${p.liste.length + p.enPlus > 1 ? 's' : ''}.`;
        return { text: `${t}\n${FRANCHISE_MIENNE}`, data };
      } },
    { id: 'ma_liste_accepter', label: 'Accepter dans Ma liste', what: 'Met dans ta liste des adresses qu\'Odin te propose (rien n\'est bloqué tant que tu ne bloques pas ta liste)', proprietaireSeul: true, quick: false,
      params: [{ key: 'adresses', label: 'Adresses proposées (séparées par des virgules)', kind: 'text', required: true }],
      run: async (ctx, i) => {
        const r = refusTablette('« Ma liste »'); if (r) return r;
        const voulues = [...new Set(s(i.adresses).slice(0, 20_000).split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))].slice(0, MAX_ENTREES);
        if (!voulues.length) return { ok: false, text: 'Aucune adresse.' };
        const { l, p } = await lue(ctx), par = new Map(p.liste.map((x) => [x.ip, x]));
        const ajout: Entree[] = [], pas: string[] = [];
        for (const v of voulues) {
          const x = par.get(v); if (!x) { pas.push(v.slice(0, 45)); continue; }
          const der = x.vues[0];
          ajout.push({ v: x.ip, de: [...new Set(x.vues.map((y) => y.app))] as Origine[], ajoute: ctx.now().getTime(), n: x.vues.reduce((a, y) => a + y.n, 0), raison: der?.raison ?? '' });
        }
        if (l.length + ajout.length > MAX_ENTREES) return { ok: false, text: `Ta liste est pleine (${MAX_ENTREES} entrées au plus). Rien n'est ajouté.` };
        if (ajout.length) ranger(ctx, [...l, ...ajout]);
        const dit = pas.length ? ` ${pas.length} n'${pas.length > 1 ? 'étaient' : 'était'} pas proposée${pas.length > 1 ? 's' : ''} par Odin (rien fait pour ${pas.length > 1 ? 'elles' : 'elle'} : ${pas.slice(0, 5).join(', ')}${pas.length > 5 ? '…' : ''}).` : '';
        return { ok: ajout.length > 0, text: `${ajout.length ? `${ajout.length} adresse${ajout.length > 1 ? 's' : ''} ajoutée${ajout.length > 1 ? 's' : ''} à ta liste.` : 'Rien n\'est ajouté.'}${dit}${ajout.length && bloquees(ctx).some((b) => b.id === 'mienne') ? ' Ta liste est bloquée : rebloque-la pour l\'appliquer au pare-feu.' : ''}` };
      } },
    { id: 'ma_liste_ajouter', label: 'Ajouter à Ma liste', what: 'Ajoute à ta liste une adresse ou un réseau (203.0.113.0/24) écrit par toi', proprietaireSeul: true, quick: false,
      params: [{ key: 'entree', label: 'Adresse ou réseau', kind: 'text', required: true }],
      run: (ctx, i) => {
        const r = refusTablette('« Ma liste »'); if (r) return r;
        const e = lireEntree(s(i.entree), protegesListes(allowDe(ctx), contexteBannir(ctx.home)));
        if ('refus' in e) return { ok: false, text: `Pas ajouté : ${e.refus}.` };
        const l = maListe(ctx); if (l.some((x) => x.v === e.v)) return { ok: false, text: `${e.v} est déjà dans ta liste.` };
        if (l.length >= MAX_ENTREES) return { ok: false, text: `Ta liste est pleine (${MAX_ENTREES} entrées au plus). Rien n'est ajouté.` };
        ranger(ctx, [...l, { v: e.v, de: ['toi'], ajoute: ctx.now().getTime() }]);
        return { text: `${e.v} est dans ta liste.${bloquees(ctx).some((b) => b.id === 'mienne') ? ' Ta liste est bloquée : rebloque-la pour l\'appliquer au pare-feu.' : ' Rien n\'est bloqué tant que tu ne bloques pas ta liste.'}` };
      } },
    { id: 'ma_liste_retirer', label: 'Retirer de Ma liste', what: 'Retire une adresse ou un réseau de ta liste (le pare-feu ne change qu\'au prochain « Bloquer » ou « Ne plus bloquer »)', proprietaireSeul: true, quick: false,
      params: [{ key: 'entree', label: 'Adresse ou réseau', kind: 'text', required: true }],
      run: (ctx, i) => {
        const r = refusTablette('« Ma liste »'); if (r) return r;
        const v = ecrite(i.entree), l = maListe(ctx); if (!l.some((x) => x.v === v)) return { ok: false, text: `${v.slice(0, 45)} n'est pas dans ta liste.` };
        ranger(ctx, l.filter((x) => x.v !== v));
        return { text: `${v} n'est plus dans ta liste.${bloquees(ctx).some((b) => b.id === 'mienne') ? ' Au pare-feu, rien ne change tant que tu ne rebloques pas ta liste.' : ''}` };
      } },
    { id: 'ma_liste_vider', label: 'Vider Ma liste', what: 'Retire toutes les adresses et tous les réseaux de ta liste (le pare-feu ne change pas)', proprietaireSeul: true, quick: false,
      grave: (_i, ctx) => { const n = ctx ? maListe(ctx).length : 0; return ctx && !n ? undefined : `vider ta liste « Ma liste »${n ? ` : ${n} entrée${n > 1 ? 's' : ''} retirée${n > 1 ? 's' : ''}` : ''} (ce qui est déjà bloqué au pare-feu ne change pas : « Ne plus bloquer » pour l'enlever)`; },
      run: (ctx) => {
        const r = refusTablette('« Ma liste »'); if (r) return r;
        const n = maListe(ctx).length; if (!n) return { ok: false, text: 'Ta liste est déjà vide.' };
        ranger(ctx, []);
        return { text: `Ta liste est vide (${n} entrée${n > 1 ? 's' : ''} retirée${n > 1 ? 's' : ''}).${bloquees(ctx).some((b) => b.id === 'mienne') ? ' Au pare-feu, rien ne change : « Ne plus bloquer » pour l\'enlever.' : ''}` };
      } },
  ];
}
/** Les téléchargements en cours (un seul à la fois par liste : un double appui ne télécharge pas deux fois). */
const enCours = new Set<string>();
