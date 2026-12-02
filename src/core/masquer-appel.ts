// Les paramètres d'un appel d'outil, masqués avant d'être gardés (l'historique), montrés (la trace d'une mission) ou
// diffusés (les événements). Le texte des réponses et les résultats des outils l'étaient déjà ; les paramètres, non :
// une clé passée directement à un outil restait lisible. L'outil, lui, reçoit toujours la vraie valeur.

const PROFONDEUR_MAX = 12;

// Les noms de champ qui disent « secret », dans les langues que le masqueur connaît déjà (src/heimdall/redact.ts) :
// la valeur rangée sous un de ces noms est masquée entière, même si elle n'a pas l'air d'un secret (« access_token »,
// « client_secret », « motDePasse », « pin »…). Comparés sans casse, sans accents, sans séparateurs ; un nom
// fait de plusieurs mots est reconnu par sa fin (« wifi_password », « refresh_token », « x-api-key »).
// « key », « clé », « clef », « clave » seuls n'en sont pas : dans les applis, ce sont souvent des identifiants (la clé
// d'une ligne d'Urdr, d'une envie de Vénus) ; masqués, le modèle ne les retrouverait plus à l'étape suivante. Seuls
// leurs noms composés le sont (« cle_api », « clé_secrète »). « token » seul, si : un champ qui s'appelle ainsi
// porte presque toujours un jeton d'accès, et le masquer ne coûte que l'affichage (l'outil reçoit la vraie valeur).
const NOMS_SECRETS = [
  'password', 'passwd', 'pwd', 'pass', 'passcode', 'passphrase', 'secret', 'token', 'apikey', 'accesskey', 'secretkey', 'privatekey',
  'authorization', 'bearer', 'cookie', 'otp', 'totp', 'pin', 'mdp', 'motdepasse', 'motsdepasse', 'cleapi', 'clesecrete', 'clepriv', 'cleprivee', 'contrasena',
  'passwort', 'kennwort', 'senha', 'wachtwoord', 'haslo', 'hasło', 'пароль', 'sifre', 'katasandi', 'nenosiri',
  '密码', '密碼', 'パスワード', '비밀번호', 'كلمةالمرور', 'كلمةمرور', 'كلمةالسر',
  // « jeton » et ses équivalents (« token » se dit souvent tel quel ailleurs).
  'jeton', 'токен', 'belirtec', 'tokeni', '令牌', 'トークン', '토큰',
  // « clé d'API » dans les mêmes langues (« cle_api » plus haut) : « clave_api », « chave_api », « API-Schlüssel »…
  'cledapi', 'cledeapi', 'claveapi', 'clavedeapi', 'chaveapi', 'chavedeapi', 'apischlussel', 'apischluessel', 'apisleutel',
  'kluczapi', 'ключapi', 'apiключ', 'apianahtari', 'apianahtarı', 'kunciapi', 'ufunguoapi', 'ufunguowaapi', 'api密钥', 'api密鑰', 'apiキー', 'api키', 'مفتاحapi',
  // Une carte de paiement ou un code de double authentification, seulement sous ces noms précis : « carte » seul est
  // aussi la carte réseau (Thjalfi), « code » seul le code d'un script (python_run) ou des codes HTTP (Vördr).
  'cvv', 'cvc', 'cardnumber', 'numerocarte', 'numerodecarte', '2fa', 'mfa',
];
// Un nom qui finit par « token » mais n'est pas un secret : un numéro de page ou de suite.
const PAS_UN_SECRET = new Set(['pagetoken', 'nexttoken', 'continuationtoken', 'cursortoken', 'synctoken']);
// Des valeurs qui ne sont jamais un secret, même sous un nom de secret.
const VIDES = new Set(['none', 'null', 'nil', 'undefined', 'true', 'false', 'n/a', 'yes', 'no', 'on', 'off', 'enabled', 'disabled', 'required', 'optional', 'default']);
const MIN_VALEUR = 4;

const plat = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const SECRETS = new Set(NOMS_SECRETS.map(plat));
const motsDe = (t: string) => t.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').split(/[\s_.\-:/'’]+/).map(plat).filter(Boolean);

// Le formulaire : un objet dont un champ NOMME ce qu'on remplit (« champ », « name », « label »… ; pas « type », qui dit
// la sorte d'un contenu : « type: code » à côté d'un texte de programme n'est pas un secret) et dont un
// autre porte la VALEUR (« valeur », « value »…). Quand le nom rempli est un secret (« Mot de passe Wi-Fi »,
// « password », « jeton »), la valeur est masquée entière. Dans les langues de la liste ci-dessus.
const NOMMANTS = new Set(['champ', 'nom', 'name', 'label', 'libelle', 'etiquette', 'field', 'key', 'cle', 'campo', 'nombre', 'etiqueta',
  'feld', 'bezeichnung', 'nome', 'rotulo', 'veld', 'naam', 'pole', 'nazwa', 'поле', 'имя', 'alan', 'nama', 'jina',
  '字段', '名称', '名稱', 'フィールド', '名前', '필드', '이름', 'حقل', 'اسم'].map(plat));
const VALEURS = new Set(['valeur', 'value', 'val', 'wert', 'valor', 'waarde', 'wartość', 'значение', 'değer', 'nilai', 'thamani', '值', '値', '값', 'قيمة'].map(plat));

/** Le nom d'un champ dit-il « secret » ? Pur. */
export function nomDeSecret(nom: string): boolean {
  // Les mots du nom : coupés aux séparateurs et aux majuscules (« motDePasse » → mot, de, passe).
  const mots = motsDe(nom);
  // Du nom entier vers son dernier mot : « next_page_token » s'arrête sur « pagetoken » avant d'arriver à « token ».
  for (let i = 0; i < mots.length; i++) {
    const fin = mots.slice(i).join('');
    if (PAS_UN_SECRET.has(fin)) return false;
    if (SECRETS.has(fin)) return true;
  }
  return false;
}

/** Un libellé court (« Mot de passe Wi-Fi », « Jeton d'accès ») nomme-t-il un secret, n'importe où dedans ? Pur. */
function libelleDeSecret(texte: string): boolean {
  if (texte.length > 80) return false;
  const mots = motsDe(texte);
  for (let i = 0; i < mots.length; i++) for (let j = i + 1; j <= Math.min(mots.length, i + 4); j++) {
    const m = mots.slice(i, j).join('');
    if (SECRETS.has(m) && !PAS_UN_SECRET.has(m)) return true;
  }
  // Une carte (« Carte », « Numéro de carte ») ou un code de confirmation (« Code », « Code reçu par SMS ») : dans un
  // formulaire, le libellé seul suffit, sauf ce qui dit autre chose (« carte réseau », « code postal »).
  if (mots.some((m) => CARTES.has(m)) && !mots.some((m) => PAS_CARTE.has(m))) return true;
  if (mots.some((m) => CODES.has(m)) && !mots.some((m) => PAS_CODE.has(m)) && (mots.length === 1 || mots.some((m) => CONFIRMATION.has(m)))) return true;
  return false;
}

// « carte » et « code » ne sont des secrets que selon le contexte (voir NOMS_SECRETS) : une carte dans un outil de
// paiement ; un code quand son nom ou le nom de l'outil dit « confirmation » (ou vérification, connexion, SMS, 2FA…).
// Jamais une carte réseau, graphique ou mémoire, ni un code postal, de pays, d'appareil, de produit, d'erreur, HTTP.
const CARTES = new Set(['carte', 'card', 'tarjeta', 'karte', 'cartao', 'kaart', 'karta', 'карта', 'kart', 'kartu', 'kadi', '卡', 'カード', '카드', 'بطاقة'].map(plat));
const PAS_CARTE = new Set(['reseau', 'network', 'graphique', 'graphics', 'video', 'son', 'sound', 'sd', 'memoire', 'memory', 'mere', 'motherboard', 'wifi', 'ethernet', 'nic', 'carte_reseau'].map(plat));
const PAIEMENT = new Set(['paiement', 'payer', 'payment', 'pay', 'checkout', 'achat', 'acheter', 'purchase', 'buy', 'pago', 'pagar', 'zahlung', 'bezahlen', 'pagamento', 'betaling', 'betalen', 'platnosc', 'оплата', 'odeme', 'pembayaran', 'malipo', '支付', '付款', '決済', '결제', 'دفع'].map(plat));
// (« código » et « kodu » : comme « code » ; « 验证码 », « 認証コード », « 인증코드 » disent aussi la confirmation, plus bas.)
const CODES = new Set(['code', 'codigo', 'kode', 'код', 'kod', 'kodu', 'msimbo', 'رمز', '验证码', '驗證碼', 'コード', '認証コード', '코드', '인증코드'].map(plat));
const PAS_CODE = new Set(['postal', 'zip', 'postcode', 'pays', 'country', 'appareil', 'device', 'produit', 'product', 'promo', 'erreur', 'error', 'http', 'statut', 'status', 'langue', 'language', 'couleur', 'color', 'source', 'script', 'python', 'barre', 'barcode', 'qr', 'region', 'zone', 'iso'].map(plat));
const CONFIRMATION = new Set(['confirmation', 'confirmer', 'confirm', 'verification', 'verifier', 'verify', 'validation', 'valider', 'validate', 'securite', 'security', 'sms', 'otp', '2fa', 'mfa',
  'connexion', 'login', 'signin', 'auth', 'authentification', 'authentication', 'acces', 'access', 'temporaire', 'temporary', 'verificacion', 'confirmacion', 'bestatigung', 'bestatigen',
  'verifizierung', 'confirmacao', 'verificatie', 'bevestiging', 'weryfikacja', 'подтверждение', 'подтвердить', 'dogrulama', 'onay', 'verifikasi', 'konfirmasi', 'uthibitisho', '验证', '確認', '認証', '인증', '확인', 'تحقق', 'تأكيد',
  '验证码', '驗證碼', '認証コード', '인증코드'].map(plat));

/** Le nom d'un champ (et le nom de l'outil) disent-ils que sa valeur est une carte de paiement ou un code de confirmation ? Pur. */
// Un code de confirmation est court et d'un seul tenant : quand seul le nom de l'OUTIL dit « confirmation » (et pas le
// nom du champ), un texte long ou avec des blancs sous « code » est un programme, pas un code — il reste lisible.
const CODE_COURT = /^[\p{L}\p{N}-]{4,12}$/u;

export function secretParContexte(nom: string, outil?: string, valeur?: string): boolean {
  const mots = motsDe(nom), autour = outil ? motsDe(outil) : [];
  if (CARTES.has(mots.at(-1) ?? '') && !mots.some((m) => PAS_CARTE.has(m)) && autour.some((m) => PAIEMENT.has(m))) return true;
  if (mots.some((m) => CODES.has(m)) && !mots.some((m) => PAS_CODE.has(m)) && !autour.some((m) => PAS_CODE.has(m))
    && (mots.some((m) => CONFIRMATION.has(m)) || (autour.some((m) => CONFIRMATION.has(m)) && (valeur === undefined || CODE_COURT.test(valeur.trim()))))) return true;
  return false;
}

/**
 * Une copie de `entree` où chaque texte est passé par `masquer`. Un texte rangé sous un nom (« token », « mot de passe »)
 * est aussi lu avec ce nom devant lui, comme il le serait dans une phrase : la valeur seule ne dit pas toujours qu'elle
 * est un secret. Sous un nom de secret (NOMS_SECRETS), la valeur est masquée entière ; dans un formulaire (voir
 * NOMMANTS), la valeur d'un champ qui nomme un secret aussi. Un nombre de 4 chiffres ou plus rangé sous un nom de
 * secret est masqué ; un nombre de 6 chiffres ou plus passe aussi par le masqueur, qui masque ce qu'il reconnaît.
 * Selon le contexte (`o.outil`, le nom de l'outil) : une carte dans un outil de paiement, un code de confirmation
 * (voir `secretParContexte`). Rien d'autre n'est promis : une valeur que le masqueur ne connaît pas, rangée sous un
 * nom ordinaire (« note », « texte », « cle0 »), ou une carte écrite dans une phrase, reste lisible. Les booléens ne
 * changent pas ; les noms des champs non plus, sauf un nom que le masqueur reconnaît comme une valeur secrète (une clé
 * utilisée comme nom de champ), masqué comme le serait une valeur.
 */
export function masquerEntree<T>(entree: T, masquer: (texte: string) => string, o: { outil?: string } = {}): T {
  const secretSous = (nom: string, valeur: string) => nomDeSecret(nom) || secretParContexte(nom, o.outil, valeur);
  const voir = (v: unknown, nom: string | undefined, profondeur: number): unknown => {
    if (typeof v === 'string') {
      if (nom && v.length >= MIN_VALEUR && !VIDES.has(v.trim().toLowerCase()) && !v.includes('[SECRET]') && secretSous(nom, v)) return '[SECRET]';
      const seul = masquer(v);
      if (!nom || seul !== v) return seul;
      const devant = `${nom}: `, avecNom = masquer(devant + v);
      return avecNom.startsWith(devant) ? avecNom.slice(devant.length) : seul;
    }
    if (typeof v === 'number' && Number.isInteger(v)) {
      const t = String(Math.abs(v));
      if (nom && t.length >= MIN_VALEUR && secretSous(nom, t)) return '[SECRET]';
      if (t.length >= 6) { const m = masquer(t); if (m !== t) return m; }
      return v;
    }
    if (v === null || typeof v !== 'object') return v;
    if (profondeur >= PROFONDEUR_MAX) return '[…]';
    if (Array.isArray(v)) return v.map((x) => voir(x, nom, profondeur + 1));
    const champs = Object.entries(v as Record<string, unknown>);
    const formulaire = champs.some(([k, x]) => NOMMANTS.has(plat(k)) && typeof x === 'string' && libelleDeSecret(x));
    const aCacher = (k: string, x: unknown) => formulaire && VALEURS.has(plat(k)) && ((typeof x === 'string' && x.length > 0 && !VIDES.has(x.trim().toLowerCase())) || typeof x === 'number');
    // Le NOM d'un champ passe aussi par le masqueur, seul : une clé utilisée comme nom (« {"sk-…": true} ») est
    // masquée ; un nom ordinaire (« mission », « ville », « password ») ne change pas. Deux noms masqués de la même
    // façon restent deux champs. Le nom d'origine sert toujours à lire la valeur (nom de secret, formulaire).
    const noms = new Set<string>();
    const nomVu = (k: string) => {
      let base = k;
      try { base = masquer(k); } catch { /* le nom reste tel quel */ }
      let m = base;
      if (base !== k) for (let i = 2; noms.has(m) || Object.hasOwn(v, m); i++) m = `${base} (${i})`;
      noms.add(m);
      return m;
    };
    return Object.fromEntries(champs.map(([k, x]) => [nomVu(k), aCacher(k, x) ? '[SECRET]' : voir(x, k, profondeur + 1)]));
  };
  return voir(entree, undefined, 0) as T;
}

/**
 * Les valeurs exactes que le masquage a cachées dans une entrée : `vue` est sa copie masquée (`masquerEntree`). Une
 * valeur cachée entière est rendue telle quelle ; dans un texte masqué en partie, les morceaux remplacés par
 * « [SECRET] » (retrouvés entre les morceaux gardés). Seulement 4 caractères ou plus. Une référence au coffre
 * (« coffre:Nom/champ », src/heimdall/references-coffre.ts) n'est pas une valeur : elle n'est pas rendue. Pur.
 */
export function valeursCachees(entree: unknown, vue: unknown): string[] {
  const out = new Set<string>();
  const garder = (v: string) => { const t = v.trim(); if (t.length >= MIN_VALEUR && !'[SECRET]'.includes(t) && !/^coffre:\S[^\r\n]*$/i.test(t)) out.add(t); };
  const voir = (e: unknown, m: unknown, profondeur: number): void => {
    if (profondeur > PROFONDEUR_MAX) return;
    if (typeof m === 'string' && m.includes('[SECRET]') && (typeof e === 'string' || typeof e === 'number')) {
      const t = typeof e === 'number' ? String(Math.abs(e)) : e;
      if (m === '[SECRET]') { garder(t); return; }
      // Masqué en partie : les morceaux gardés, retrouvés dans l'ordre ; ce qui est entre eux a été caché.
      const gardes = m.split('[SECRET]');
      if (!t.startsWith(gardes[0])) return;
      let k = gardes[0].length;
      for (let i = 1; i < gardes.length; i++) {
        const j = i === gardes.length - 1 ? (t.endsWith(gardes[i]) ? t.length - gardes[i].length : -1) : t.indexOf(gardes[i], k);
        if (j < k) return;
        garder(t.slice(k, j));
        k = j + gardes[i].length;
      }
      return;
    }
    if (!e || !m || typeof e !== 'object' || typeof m !== 'object') return;
    // Un nom de champ masqué (voir `masquerEntree`) : les champs vont deux à deux, dans l'ordre ; le nom caché est rendu
    // comme une valeur, et sa valeur est lue sous son vrai nom.
    const ee = Object.entries(e as Record<string, unknown>), mm = Object.entries(m as Record<string, unknown>);
    if (!Array.isArray(e) && ee.length === mm.length && ee.some(([k], i) => k !== mm[i][0])) {
      ee.forEach(([k, x], i) => { if (k !== mm[i][0]) voir(k, mm[i][0], profondeur + 1); voir(x, mm[i][1], profondeur + 1); });
      return;
    }
    for (const [k, x] of mm) voir((e as Record<string, unknown>)[k], x, profondeur + 1);
  };
  voir(entree, vue, 0);
  return [...out];
}

// Les valeurs cachées dans les entrées des appels d'UN tour (une demande d'une tâche : l'objet du tour, créé à chaque
// tour) : connues jusqu'à la fin de ce tour, puis oubliées avec lui. Jamais d'un tour à l'autre ni d'une tâche à l'autre.
// `toutes` : pour les sorties des outils, leurs erreurs, les raisons de refus et les sorties déjà gardées du tour.
// `uniques` : les seuls codes à usage unique dont le NOM le dit sans ambiguïté (« otp », « totp », « 2fa », « mfa »,
// « passcode », « 验证码 »…) ; ce sont les seules valeurs retirées du TEXTE d'Odin (sa réponse). Un mot de passe
// qu'il vient de choisir, un jeton, un « code » reconnu seulement par le nom de l'outil y restent : le propriétaire
// doit pouvoir les lire.
export interface CachesTour { toutes: Set<string>; uniques: Set<string> }
const DU_TOUR = new WeakMap<object, CachesTour>();
/** Les valeurs cachées du tour `tour` (vides au premier appel). */
export function cachesDuTour(tour: object): CachesTour {
  let s = DU_TOUR.get(tour);
  if (!s) { s = { toutes: new Set(), uniques: new Set() }; DU_TOUR.set(tour, s); }
  return s;
}

const UNIQUES = new Set(['otp', 'totp', '2fa', 'mfa', 'passcode', '验证码', '驗證碼', '認証コード', '인증코드'].map(plat));
// Un des mots du nom (ou plusieurs à la suite) est-il dans `liste` ? (« otpCode », « code_2fa », « cle_api ».)
const contient = (nom: string, liste: Set<string>, sauf?: string) => {
  const mots = motsDe(nom);
  for (let i = 0; i < mots.length; i++) for (let j = i + 1; j <= Math.min(mots.length, i + 4); j++) {
    const m = mots.slice(i, j).join('');
    if (liste.has(m) && !PAS_UN_SECRET.has(m) && m !== sauf) return true;
  }
  return false;
};

/**
 * Range dans le tour les valeurs cachées d'un appel (`entree` et sa copie masquée `vu`, voir `valeursCachees`).
 * Prudence pour ce qui sera nettoyé après coup dans des textes gardés pour de bon : une valeur reconnue seulement
 * par le contexte (« code » dans un outil qui confirme, « code_verification », un libellé « Code » de formulaire) ou
 * rangée sous « pin » n'est retenue que si elle est faite de 4 à 8 chiffres seulement (un code de confirmation). Une
 * référence de réservation (« AF12K7 »), de commande (« CMD-4821 ») ou une heure (« 12:30 ») reste lisible ailleurs
 * (la sortie de l'appel qui l'a reçue en est toujours nettoyée, comme avant). Un nom de secret sans ambiguïté (mot de
 * passe, jeton, clé d'API, otp…) : retenue telle quelle.
 */
export function retenirCaches(tour: object, entree: unknown, vu: unknown): void {
  const c = cachesDuTour(tour), faibles = new Set<string>(), fortes = new Set<string>(), uniques = new Set<string>();
  const feuille = (v: unknown, nom: string) => {
    if (typeof v !== 'string' && !(typeof v === 'number' && Number.isInteger(v))) return;
    const t = (typeof v === 'number' ? String(Math.abs(v)) : v).trim();
    if (contient(nom, UNIQUES)) uniques.add(t);
    if (!/^\d{4,8}$/.test(t) && !contient(nom, SECRETS, 'pin')) faibles.add(t); else fortes.add(t);
  };
  const voir = (v: unknown, nom: string | undefined, profondeur: number): void => {
    if (profondeur > PROFONDEUR_MAX || v === null || typeof v !== 'object') { if (nom) feuille(v, nom); return; }
    if (Array.isArray(v)) { for (const x of v) voir(x, nom, profondeur + 1); return; }
    const champs = Object.entries(v as Record<string, unknown>);
    // (Un formulaire : la valeur est lue sous le libellé du champ qu'elle remplit.)
    const libelle = champs.find(([k, x]) => NOMMANTS.has(plat(k)) && typeof x === 'string' && libelleDeSecret(x))?.[1] as string | undefined;
    for (const [k, x] of champs) voir(x, libelle !== undefined && VALEURS.has(plat(k)) ? libelle : k, profondeur + 1);
  };
  voir(entree, undefined, 0);
  for (const v of valeursCachees(entree, vu)) {
    if (faibles.has(v) && !fortes.has(v)) continue;
    c.toutes.add(v);
    if (uniques.has(v)) c.uniques.add(v);
  }
}

/** Ce que `nettoyerGardes` touche dans la mémoire des conversations (src/muninn/store.ts). */
export interface MessagesGardes<L extends { id: number; content: string }> {
  allMessages(sessionId: string): L[];
  remplacerMessages(lignes: L[], o?: { siTailleConnue?: boolean }): number;
}

/** Les messages gardés pendant un tour (numéro de ligne et message), et ceux qui attendent encore leur réécriture. */
export interface GardesTour<M> { lignes: Array<{ id: number; m: M }>; enAttente: Map<number, string> }

/**
 * Les messages déjà gardés pendant ce tour qui citent une valeur cachée APRÈS eux (un code lu dans un courriel, puis
 * tapé à l'étape suivante) : nettoyés par `cacherValeurs` — la sortie d'un outil de toutes les valeurs du tour, un
 * texte d'Odin des seuls codes à usage unique (voir `cachesDuTour`), jamais un message d'une personne. Dans `journal`
 * (le journal du tour : une copie remplace le message à sa place) et dans la mémoire (une seule réécriture,
 * `remplacerMessages`, seulement si aucun autre processus d'Odin n'a écrit dans le fichier entre-temps). Le message
 * lui-même n'est pas changé : l'historique que lit le modèle garde la sortie d'origine d'une étape d'AVANT (il doit
 * pouvoir retaper le code) ; les sorties des étapes d'après et ses propres textes, eux, lui arrivent déjà nettoyés.
 * Une réécriture ratée ne change rien : elle est retentée une fois, à la fin du tour (`finDeTour`) ; si elle rate
 * encore, une ligne au journal technique, sans la valeur, et ces lignes restent telles quelles sur le disque. En mode
 * privé (lignes en mémoire vive seulement), rien n'est réécrit. Rend le nombre de messages nettoyés à ce passage.
 */
export function nettoyerGardes<M extends { role: string; content: string }, L extends { id: number; content: string }>(tour: object, gardes: GardesTour<M>, journal: M[], memoire: MessagesGardes<L>, sessionId: string, o: { finDeTour?: boolean } = {}): number {
  const c = cachesDuTour(tour), toutes = [...c.toutes], uniques = [...c.uniques];
  let nouveaux = 0;
  if (toutes.length) for (const g of gardes.lignes) {
    const v = g.m.role === 'tool' ? toutes : g.m.role === 'assistant' ? uniques : [];
    if (!v.length) continue;
    const propre = cacherValeurs(g.m.content, v);
    if (propre === g.m.content) continue;
    const copie = { ...g.m, content: propre }, i = journal.indexOf(g.m);
    if (i >= 0) journal[i] = copie;
    g.m = copie;
    gardes.enAttente.set(g.id, propre);
    nouveaux++;
  }
  if (!gardes.enAttente.size || (!nouveaux && !o.finDeTour)) return nouveaux;
  const lignes = memoire.allMessages(sessionId).filter((l) => gardes.enAttente.has(l.id)).map((l) => ({ ...l, content: gardes.enAttente.get(l.id)! }));
  try {
    if (lignes.length) memoire.remplacerMessages(lignes, { siTailleConnue: true });
    gardes.enAttente.clear();
  } catch (e) {
    if (o.finDeTour) {
      console.error(`[masquage du tour] ${gardes.enAttente.size} message(s) gardé(s) citent encore une valeur tapée pendant le tour : la mémoire n'a pas pu être réécrite (${String((e as Error)?.message ?? e).slice(0, 160)}) ; ils restent tels quels sur le disque`);
      gardes.enAttente.clear();
    }
  }
  return nouveaux;
}

const AUTOUR = /[\p{L}\p{N}_]/u;
/**
 * `texte` sans les `valeurs` (remplacées par « [SECRET] ») là où elles sont entières : pas collées à une lettre, un
 * chiffre ou « _ ». Une valeur courte (moins de 8 caractères) suit la règle de `Redactor.add` (src/heimdall/redact.ts) :
 * seulement avec un caractère qui n'est pas une lettre, et jamais une année seule — « test » ou « 2024 » cachés dans
 * l'entrée ne font pas disparaître tous les « test » et « 2024 » du texte. Pur.
 */
export function cacherValeurs(texte: string, valeurs: string[]): string {
  let out = texte;
  for (const v of [...valeurs].sort((a, b) => b.length - a.length)) {
    if (!v || !out.includes(v)) continue;
    if (v.length < 8 && (!/[^\p{L}]/u.test(v) || /^(?:19|20)\d\d$/.test(v))) continue;
    const d = AUTOUR.test(v[0]), f = AUTOUR.test(v.at(-1)!);
    let r = '', k = 0;
    for (let i = out.indexOf(v); i >= 0; i = out.indexOf(v, i + 1)) {
      if (i < k || (d && AUTOUR.test(out[i - 1] ?? '')) || (f && AUTOUR.test(out[i + v.length] ?? ''))) continue;
      r += out.slice(k, i) + '[SECRET]'; k = i + v.length;
    }
    out = r + out.slice(k);
  }
  return out;
}
