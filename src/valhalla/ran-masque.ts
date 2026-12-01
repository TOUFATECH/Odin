// Ariane : un paquet peut porter un mot de passe en clair (web sans chiffrement, messagerie, FTP, Telnet). Ce qui part
// d'Ariane vers Odin lui-même (son explication), vers le journal ou vers une alerte passe ici d'abord : le masqueur
// d'Odin, puis les formes propres aux paquets — la valeur d'un en-tête d'authentification ou de témoin (cookie), la
// commande « PASS … », un mot qui suit un nom sensible (« password abc », « token: abc »). Le texte est découpé en
// lignes puis en mots : aucune expression ne peut s'emballer. La charge utile brute, elle, ne quitte jamais la page du
// propriétaire.

import { Redactor } from '../heimdall/redact.ts';

const masqueur = new Redactor();
const EN_TETES = new Set(['authorization', 'proxy-authorization', 'cookie', 'set-cookie', 'x-api-key', 'x-auth-token', 'x-csrf-token', 'x-xsrf-token']);
const SENSIBLES = ['password', 'passwd', 'pass', 'pwd', 'motdepasse', 'token', 'secret', 'apikey', 'api-key', 'api_key', 'auth', 'bearer', 'credential', 'credentials', 'session'];
const sensible = (mot: string) => {
  let m = mot.toLowerCase(); while (m.startsWith('-')) m = m.slice(1); while (m.endsWith(':') || m.endsWith('=')) m = m.slice(0, -1);
  if (!m || m.length > 60) return false;
  return SENSIBLES.includes(m) || SENSIBLES.some((k) => m.endsWith(`-${k}`) || m.endsWith(`_${k}`) || m.endsWith(`.${k}`));
};
/** Un nom de champ de paquet dont la valeur est un secret (« Authorization », « Cookie »…). */
export const champSecret = (k: string) => EN_TETES.has(k.trim().toLowerCase()) || sensible(k.trim());

const BASE64 = /^[A-Za-z0-9+/]{4,}={0,2}\.?$/; // une ligne entière en base 64 (bornée : pas de retour en arrière)
/** Le début d'une ligne de « Suivre la conversation » (→ ou ←) : mis de côté avant les contrôles, remis après. */
const sens = (l: string): [string, string] => (l.startsWith('→ ') || l.startsWith('← ') ? [l.slice(0, 2), l.slice(2)] : ['', l]);
function ligne(l0: string, etat: { auth: boolean }): string {
  const [pre, l] = sens(l0); if (!l.trim()) return l0; // une ligne vide ne change rien à ce qu'on attend
  const auth = etat.auth; etat.auth = false;
  // Après un « 334 » (le serveur de messagerie demande l'identifiant puis le mot de passe, en base 64) : la réponse est un secret.
  if (auth && BASE64.test(l.trim()) && l.trim().length < 2000) return `${pre}[SECRET]`;
  if (/^334( |$)/.test(l)) etat.auth = true;
  const deux = l.indexOf(':');
  if (deux > 0 && deux < 40 && EN_TETES.has(l.slice(0, deux).trim().toLowerCase())) return `${pre}${l.slice(0, deux + 1)} [SECRET]`;
  const mots = l.split(' ');
  const cmd = (mots[0] ?? '').toUpperCase();
  if (mots.length >= 2 && ['PASS', 'AUTH', 'AUTHENTICATE', 'AUTHINFO'].includes(cmd)) return `${pre}${mots[0]} [SECRET]`; // FTP, POP, IMAP, SMTP, NNTP
  // IMAP : « a1 LOGIN nom motdepasse » (le premier mot est une étiquette) ; « a1 AUTHENTICATE … »
  if (mots.length >= 3 && ['LOGIN', 'AUTHENTICATE'].includes((mots[1] ?? '').toUpperCase())) return `${pre}${mots[0]} ${mots[1]} [SECRET]`;
  for (let i = 0; i < mots.length - 1; i++) if (sensible(mots[i]) && mots[i + 1] && !sensible(mots[i + 1])) { mots[i + 1] = '[SECRET]'; i++; }
  return `${pre}${mots.join(' ')}`;
}
/** Masque un texte venu d'un paquet (au plus 20 000 caractères gardés). */
export function masquer(t: string): string {
  const etat = { auth: false };
  return masqueur.redact(String(t ?? '').slice(0, 20_000)).split('\n').map((l) => ligne(l, etat)).join('\n');
}
