# Les données des applis d'Odin dans une vraie base PostgreSQL — plan

Décision du propriétaire (14/11, 09:47) : « tout ce qui est base de données, il ne faut pas utiliser Odin, il faut
utiliser la base de données ». Les applis qui rangent leurs **données** en fichiers JSON passent sur une base
PostgreSQL gérée par Alexandrie (`urdr`). Odin lit ces bases (lecture seule, vues prévues) pour répondre ; il ne sert
plus lui-même de base. Zéro SQLite, zéro Docker.

## 0. La règle (décision du propriétaire, 15/11/2026) — vaut pour TOUTE appli, présente ou future (Vénus comprise)

- **Toutes les données d'une appli sont dans Alexandrie**, dans **SA base**, nommée d'après son nom affiché, sans
  accents ni espaces, en majuscules, suivi de `_ODIN` : Phénix → `PHENIX_ODIN`, Alexandrie → `ALEXANDRIE_ODIN`,
  Vénus → `VENUS_ODIN`, Persona → `PERSONA_ODIN`, Bifröst → `BIFROST_ODIN`.
- **Une seule fonction** calcule ce nom : `nomBase()` dans `src/valhalla/base/noms.ts` (utilisée partout : création,
  renommage, lecture par Odin, liste d'Alexandrie, sauvegardes, fiches du Cerveau).
- Le **compte PostgreSQL de l'appli porte le même nom** (`PHENIX_ODIN`) et n'entre que dans sa base.
- PostgreSQL met en minuscules un nom écrit sans guillemets : les noms sont **toujours entre guillemets** dans le SQL
  (`ident()`), et passés tels quels aux programmes (`pg_dump -d PHENIX_ODIN`, `createdb`) qui gardent la casse.
- Une donnée qui reste en fichier doit être **déclarée avec sa raison** dans `src/valhalla/base/inventaire.ts`
  (réglages de démarrage, secret, gros fichiers binaires, nécessaire pour démarrer la base, cœur d'Odin) ; la liste
  « à faire » (pas encore migrée) est fermée. **`test/bases-odin.test.ts` parcourt `allModules()`** : une nouvelle
  appli absente de l'inventaire, avec une donnée en fichier sans raison, ou dont la base ne suit pas la règle (unique,
  majuscules, `_ODIN`), fait échouer les essais.

## 1. Principes

- **Une base PostgreSQL par appli** (`NOM_ODIN`, voir §0), **un schéma par partie** dans cette base (`pegase`,
  `journaux`…), **un compte par appli** (même nom que sa base) qui n'a de droits que sur sa base. Un compte
  `odin_lecture` qui ne voit **que les vues** `v_*` prévues pour Odin (jamais les colonnes sensibles : empreintes de
  jetons, adresses IP, réglages privés). Avant le 15/11, toutes les applis partageaient une base `odin` (un schéma
  par appli) : voir §9 (déménagement).
- **Requêtes paramétrées seulement** : la couche commune refuse un texte SQL qui contient une valeur collée (guillemet
  simple) ; seules les migrations (écrites dans le code) passent par le protocole simple.
- **Même interface qu'avant** pour chaque appli : la mémoire de l'appli reste la même (lectures synchrones), seul le
  « support » change (fichiers → base). Une appli migrée change peu de code.
- **Rien n'est perdu** : chaque écriture part d'abord dans un petit journal d'attente sur le disque (`.attente-base.jsonl`,
  ajout + `fsync`), puis dans la base (une transaction, numéro d'ordre noté dans la base : rejouer deux fois ne
  double rien). Base arrêtée : les écritures s'accumulent dans ce journal et partent quand elle revient.
- **Migration automatique** au premier passage (base prête + fichiers présents) : tout est écrit dans la base en une
  transaction, relu et compté ; les fichiers sont **copiés** dans `avant-base-<date>/` (copie de secours), puis un
  repère `en-base.json` dit « les données sont dans la base ». **Retour possible** : action d'Alexandrie qui réécrit
  les fichiers depuis la base et enlève le repère (l'appli repart en fichiers).

## 2. Où tourne la base d'Odin (ordre de choix, gardé dans `valhalla/urdr/base-odin.json`)

1. Déjà choisie (fichier ci-dessus + mot de passe dans les secrets d'Alexandrie et le coffre Thésauros).
2. **Un PostgreSQL déjà présent sur la machine** qui tourne (127.0.0.1:5432) et qu'Odin peut administrer (Odin lancé
   en root : compte `odin` créé par le compte système `postgres`, sans mot de passe sur la ligne de commande).
3. **Les programmes PostgreSQL présents** (initdb, pg_ctl) : Odin crée **son propre serveur** (dossier protégé,
   127.0.0.1 seulement, port libre, SCRAM-SHA-256), le démarre à chaque lancement.
4. Sinon **Hringhorni** (moteur de conteneurs d'Odin, pas Docker) : le serveur `odin-pg` existant d'Alexandrie.
5. Rien de tout ça : les applis restent en fichiers et Odin le dit (Alexandrie : « installe PostgreSQL ou laisse
   Hringhorni le faire »).

Mot de passe administrateur : généré, jamais affiché, dans `valhalla/urdr/secrets.json` (fichier bloqué
`SECRET_FILES`) et rangé dans le coffre (« Base · Données des applis d'Odin »).

## 3. Inventaire (grep des écritures : `saveSettings`, `writeFileSync`, `appendFileSync`, `ecrireAtomique`)

Volume : P = petit (< 100 ko), M = moyen (< 10 Mo), G = gros. Fréquence : R = rare (réglage), J = quelques fois par
jour, C = continu (synchro, journal). Sensibilité : S = secret (clé, mot de passe, jeton), Pr = privé (vie privée),
N = normal.

| Appli (id) | Données | Vol. | Fréq. | Sens. | Décision |
|---|---|---|---|---|---|
| Pégase (`pegase`, `pegase/store.ts`) | favoris, onglets, espaces, bureaux, agenda, réglages, téléchargements, profil par personne ; historique de navigation (journal par jour) ; préférences (voir/agenda) ; appareils (empreinte du jeton) ; copies quotidiennes | M→G | C | Pr (historique), S (empreintes de jetons) | **base** (schéma `pegase`) ; empreintes de jetons en base mais hors des vues |
| Pégase (réglages du module) | groupes IA, installateurs, version, résumés | P | R | N | fichier (réglages de démarrage) |
| Agora (pas encore fusionnée) | catalogue, installations | P | J | N | **base** quand elle sera fusionnée (même socle) |
| Persona (`var`, `sso/*`) | personnes (empreintes de mots de passe), sessions (empreintes de jetons), droits, applis clientes, règles du portail | P | J | **S** | fichier bloqué : nécessaire pour se connecter avant que la base existe, et secret |
| Persona | journal des connexions (500 dernières) | P | C | Pr | **base** (schéma `journaux`) |
| Persona / SSO | clé de signature, sauvegardes chiffrées des applis | P/G | R | **S** | fichier chiffré (coffre) |
| Valhalla (`service.ts`) | fil d'alertes `alertes.jsonl` | M | C | N | **base** (`journaux.entrees`, journal `alertes`) |
| Valhalla | alertes vues, manips (500) | P | J | N | base ensuite (petit, lu partout) |
| Mascotte (`notices.ts`) | bulles `bulles.jsonl` | P | C | N | **base** (journal `bulles`) |
| Alexandrie (`urdr`) | liste des bases `bases.json` | P | R | N | fichier : nécessaire **avant** la base (où est-elle ?) |
| Alexandrie | mots de passe des bases `secrets.json` | P | R | **S** | fichier bloqué + coffre |
| Alexandrie | journal des requêtes `journal.jsonl` | M | J | Pr | base (EN DERNIER : agent « applis ») |
| Arche (`skuld`) | historique des sauvegardes `historique.jsonl` ; archives `.dump` | P ; G | J | N ; S | historique → **base** ; archives = gros fichiers binaires → fichiers |
| Rödd (`rodd`) | historique | P | J | N | base (journal) |
| Iðunn (`idunn`) | événements des sites | P | J | N | base (journal) |
| Forge (`forge`) | historique des constructions | P | J | N | base (journal) |
| Loki (`loki`) | attaques vues (par IP) | M | C | Pr (IP) | base (journal), IP hors des vues |
| Garmr (`garmr`) | bannis, échecs, journaux | M | C | Pr | base (après les journaux) |
| Víðarr (`vidarr`) | DNS : historique des requêtes, listes | G | C | Pr | base pour l'historique ; listes de blocage = fichiers téléchargés |
| Gná / Gladsheim | positions (par jour), tuiles de carte | M ; G | C ; R | **Pr** | positions → base ; tuiles = binaires → fichiers |
| Durinn (`durinn`) | suivi, vitesses, test en cours | P | J | N | base (journal) |
| Hlín (`hlin`) | fiches, demandes, résultats ; lettres et photos | P ; G | J | Pr | fiches/demandes → base ; lettres/photos = fichiers |
| Völva (`volva`) | historique de recherche | P | J | Pr | base |
| Vörðr (`vordr`) | sondes, problèmes, historique | M | C | N | base |
| Frigg (`frigg`) | réservations, horaires, services | P | J | Pr | base |
| Achille (`achille`) | échanges, refus et rejeux (en-têtes secrets masqués, corps jamais gardés) ; autorité locale `ca.json` (clé chiffrée) | P | J | **S** | journal `achille` → base `ACHILLE_ODIN` ; `ca.json` = fichier |
| Atalante (`atalante`) | historique des téléchargements (hôte et chemin, sans paramètres) ; file d'attente `file.json` (liens chiffrés) ; fichiers reçus | P ; G | J | Pr | journal `atalante` → base `ATALANTE_ODIN` ; file et fichiers = fichiers |
| Dodone (`dodone`) | collections et environnements (versions), historique des envois ; secrets `coffre.json` (chiffrés) | P | J | **S** | journaux `dodone` et `dodone_envois` → base `DODONE_ODIN` ; coffre = fichier |
| Mathésis (`mathesis`) | liste de curiosité, journal « ce qu'Odin a appris tout seul » (cherché, lu, retenu, laissé), empreintes « déjà analysé », état des pages lues et des fichiers des dossiers ouverts, consignes des robots en cache, budgets du jour | M | C | Pr | **base** `MATHESIS_ODIN` (schéma `mathesis`, table `documents` au contenu CHIFFRÉ, vue `v_compteurs` seulement) ; repli en fichiers chiffrés tant qu'elle n'est pas prête |
| Kvasir, Syn, Heidrun, Aegir, Midgard, Hermod, Askr… | réglages de l'appli + petites listes | P | R | N | fichiers (réglages) ; listes → base au cas par cas |
| Snotra, Ivaldi, Hel (agent « applis ») | dossiers, documents | P ; G | R | Pr | EN DERNIER, petits changements ; documents = fichiers |
| Thésauros (`brisingamen`) | coffre chiffré `coffre.bin` | P | R | **S** | fichier chiffré (c'est le coffre) |
| Þjálfi, Svalinn, Valgrind, Bru… | secrets (`secrets.json`, clés ACME, jetons de tunnel) | P | R | **S** | fichiers bloqués `SECRET_FILES` |
| Hringhorni, Ymir | état des conteneurs et machines, images | P ; G | J | N | fichiers : nécessaires pour démarrer la base elle-même |
| Sól, Leikvangr, Bragi, Himinbjörg, Dvalinn, Skíðblaðnir, Champollion | index de médias, dépôts, clips, photos, fichiers synchronisés | G | J | Pr | fichiers (binaires) ; index → base plus tard |
| Zeus (`zeus`) | prévisions gardées chaque jour par source, mesures (archive Open-Meteo) ; sans nom ni position du lieu (empreinte courte) | P | J | N | base (journal `zeus`, `ZEUS_ODIN`) |
| Mesures (`metrics.ts`) | courbes | M | C | N | base plus tard (séries) |
| Réglages d'Odin et des applis (`config.json`, `réglages.json`, réglages de la mémoire : réveil…) | réglages | P | R | N/Pr/S | **base** `ODIN_ODIN` (table `reglages.reglages`, §12) ; le fichier reste comme copie de secours ; réglages d'une appli qui garde des secrets : fichier seulement |

## 4. Ce qui RESTE en fichier, et pourquoi

1. **Secrets et clés** : mots de passe des bases, coffre, clés de signature, jetons, clés ACME, empreintes de mots de
   passe de Persona → coffre ou fichiers bloqués (`SECRET_FILES`), **jamais en clair en base**.
2. **Ce qu'il faut pour joindre la base** (l'amorce) : `base-odin.json` (où est le serveur), `bases.json`, les mots de
   passe des bases (`secrets.json`, fichier bloqué), état de Hringhorni. Les **réglages** eux-mêmes sont dans la base
   depuis le 16/11/2026 (décision du propriétaire : « au démarrage, ils lisent Alexandrie avant de démarrer », §12) ;
   leurs fichiers restent comme **copie de secours**, tenue à jour à chaque enregistrement.
3. **Gros fichiers binaires** : archives d'Arche, photos, clips, tuiles, ISO, documents, médias.
4. **Le journal d'attente** (`.attente-base.jsonl`) : les écritures pas encore parties dans la base.
5. **La copie de secours** (`avant-base-<date>/`) : les fichiers d'avant la migration, pour le retour.

## 5. Schéma

```
base "PEGASE_ODIN"        (compte "PEGASE_ODIN")
└── pegase
    ├── _migrations(version, nom, faite) · _demenagement(source, lignes, fait)
    ├── enregistrements(profil, col, id, data jsonb, maj, appareil, suppr, jour)  PK(profil, col, id)
    ├── prefs(profil PK, voir, agenda_cle)
    ├── appareils(id PK, profil, nom, plateforme, cree, vu, ip, jeton, sso, revoque, synchro, envoyes, recus)
    ├── copies(profil, id, date, raison, nombres jsonb, cols jsonb)  PK(profil, id)
    └── vues : v_historique (seulement les profils qui laissent voir), v_donnees, v_agenda, v_appareils (sans jeton ni IP)
base "FORSETI_ODIN", "PERSONA_ODIN", "ARCHE_ODIN", "ALEXANDRIE_ODIN", "ECHO_ODIN", "ARACHNE_ODIN", "HERMES_ODIN",
     "ANDROMEDE_ODIN", "NEBULEUSE_ODIN", "SIRENES_ODIN", "GENESE_ODIN", "MASCOTTE_ODIN"…   (compte du même nom)
└── journaux
    ├── entrees(n bigserial, uid PK, journal, quand, donnees jsonb)  — seulement les journaux de CETTE appli
    └── vues : v_alertes, v_bulles, v_sauvegardes, v_connexions (sans IP), v_evenements_sites, v_installations (Genèse : une ligne par installation, la dernière écrite ; sans IP)
```

Journal → base : `alertes` → FORSETI_ODIN, `bulles` → MASCOTTE_ODIN, `connexions` → PERSONA_ODIN, `arche` →
ARCHE_ODIN, `requetes` et `liens_bases` → ALEXANDRIE_ODIN, `rodd` → ECHO_ODIN, `idunn` → ARACHNE_ODIN,
`forge_<appli>` → la base de l'appli, `loki` → SIRENES_ODIN, `thjalfi` et `thjalfi_etapes` → GENESE_ODIN, `skidbladnir` →
NEBULEUSE_ODIN (`proprietaireJournal()` dans `noms.ts`).

Rôles : `odin` (admin, crée les bases et les comptes, propriétaire des bases), `"<NOM>_ODIN"` (propriétaire de ses
schémas, CONNECT sur sa base seulement : `REVOKE ALL ON DATABASE … FROM PUBLIC`, `REVOKE ALL ON SCHEMA public`),
`odin_lecture` (CONNECT sur chaque base, USAGE sur les schémas, SELECT sur les vues `v_*` seulement).

## 6. Le socle (`src/valhalla/base/`)

- `serveur.ts` : choix et démarrage du serveur (§2), création de la base `odin`, des comptes, inscription dans la liste
  d'Alexandrie (« Données des applis d'Odin », compte `odin_lecture`).
- `pool.ts` : connexions (une petite réserve par compte), transactions, requêtes paramétrées seulement.
- `migrations.ts` : migrations versionnées par appli, chacune dans une transaction.
- `attente.ts` : le journal d'attente sur le disque, reprise dans l'ordre, sans doublon.
- `sauvegarde.ts` : `pg_dump -Fc` de la base `odin`, **chiffré** (AES-256-GCM, même format que les sauvegardes
  d'Odin), relu (`pg_restore --list`), chaque nuit, gardé 7 jours + 4 semaines ; s'ajoute aux sauvegardes rapides
  (copies de Pégase) et aux plans d'Arche.
- `journal.ts` : un journal générique (ajout, N derniers, recherche) en base, avec repli fichier.
- Odin démarre même sans base : la base est préparée en arrière-plan ; les applis le disent (« base pas prête ») ;
  les écritures restent en fichier ou attendent puis sont reprises.

## 7. Ordre de migration

1. **Pégase** (données synchronisées, le plus gros volume, le plus de valeur).
2. **Agora** quand elle sera fusionnée (même modèle que Pégase).
3. **Persona** sauf secrets : le journal des connexions.
4. **Journaux et historiques** : alertes, bulles, historique d'Arche, puis Rödd, Iðunn, Forge, Loki, Durinn.
5. **Les autres** (Vörðr, Frigg, Gná, Völva, Hlín, mesures…), une à la fois.
6. EN DERNIER, petits changements : Snotra, Ivaldi, Alexandrie (journal), Hel, Agora (agents en cours).

Chaque appli migrée : ses essais au vert + essai de migration (données identiques avant/après) + essai « base arrêtée
puis revenue ».

## 8. État (14/11, fin de la première passe)

| Appli | État | Essais (vrai PostgreSQL) |
|---|---|---|
| Socle (`src/valhalla/base/`) | fait : serveur (machine / à Odin / Hringhorni), comptes, migrations, attente, sauvegardes chiffrées, actions d'Alexandrie | `test/base.test.ts` |
| Pégase | **en base** | `test/pegase-base.test.ts` |
| Persona | journal des connexions **en base** ; le reste en fichier bloqué (secrets) | `test/journaux-base.test.ts` |
| Alertes, bulles, historique d'Arche, requêtes d'Alexandrie | **en base** | `test/journaux-base.test.ts` |
| Rödd, Iðunn, Forge (historiques) | **en base** (même journal commun) | `test/journaux-base.test.ts` |
| Agora | à faire après sa fusion (même modèle que Pégase : `DefAppli` + support) | — |
| Les autres (§3) | à faire, une à la fois | — |

## 9. Une base par appli (15/11) : nommage, déménagement, renommage

- **Création** (`BaseOdin.baseDe()`, `src/valhalla/base/index.ts`) : au premier branchement d'une appli, sa base
  `"NOM_ODIN"` et son compte du même nom sont créés (mot de passe généré, rangé dans les secrets sous `base-<id>`),
  la base est inscrite dans la liste d'Alexandrie (entrée `odin-<id>`, compte `odin_lecture`).
- **Déménagement** (`demenagement.ts`) : si l'ancienne base commune `odin` existe, ce qu'elle contient pour l'appli est
  **copié** dans sa base (mêmes tables, migrations déjà passées), recompté, puis noté dans `<schéma>._demenagement` :
  le refaire ne double rien. L'ancienne base n'est **jamais modifiée ni effacée** : elle reste dans Alexandrie comme
  « Ancienne base commune d'Odin (copie de secours) » ; on pourra l'effacer à la main quand tout sera vérifié.
  L'ancien journal d'attente commun (`valhalla/journaux/.attente-base.jsonl`) est réparti dans celui de chaque appli
  (`valhalla/journaux/<appli>/`), l'ancien fichier est gardé à côté (`.reparti-<date>`).
- **Renommage** (`renommage.ts`) : quand le nom affiché d'une appli change, ou qu'une base a été créée sans guillemets
  (minuscules), Odin fait `ALTER DATABASE "ancien" RENAME TO "NOUVEAU"` (plus de nouvelle connexion, connexions
  restantes fermées, puis rouvertes), et renomme le compte (mot de passe remis). Idempotent ; les deux noms existent :
  rien n'est touché. Les noms sont gardés dans `valhalla/urdr/noms-bases.json` (nom, nom précédent).
  **Retour arrière** : action d'Alexandrie « Renommer la base d'une appli » avec `nom = ancien` (le nom est alors
  gardé, Odin ne remet pas la règle).
- **Sauvegardes** : la sauvegarde chiffrée de chaque nuit fait un `pg_dump` **par base** (`<NOM>-<date>.dump.odinbk`),
  restaurable à côté (`<NOM>_RESTAUREE_<date>`). Arche (`skuld`) passe le nom de la base tel quel à `pg_dump` /
  `pg_restore` / `createdb` : la casse est gardée (essai dans `test/bases-odin.test.ts`).
- **Bases des logiciels installés par Argo** (`app_<nom>`, créées par `provision()` pour n8n, Nextcloud…) : **pas
  renommées** pour l'instant. Leur nom est écrit dans la configuration du conteneur (variables `DATABASE_URL`…) : il
  faut renommer la base ET changer la configuration du conteneur ensemble, conteneur arrêté. À faire avec l'accord du
  propriétaire, appli par appli (la fonction `renommerBase()` est prête).

## 10. Odin a accès à toutes les bases (lecture seule) et garde la trace de tous les liens

- **Action d'Alexandrie « Lire la base d'une appli »** (`base_lire`, `lecture.ts`) : l'appli est trouvée par son nom
  (« la base de Phénix » → `PHENIX_ODIN`) ; sans requête, les vues lisibles et leur nombre de lignes ; avec une
  requête, une seule instruction `SELECT` / `WITH … SELECT` (tout mot qui écrit est refusé avant d'aller à la base),
  lancée dans une transaction `READ ONLY` avec délai, par le compte `odin_lecture` (vues seulement), 200 lignes au
  plus ; les colonnes secrètes (mot de passe, jeton, clé, empreinte, chiffré, adresse IP…) et les valeurs qui
  ressemblent à un jeton sont masquées. L'agent de discussion sait l'utiliser (description de l'outil `valhalla`).
- **Traçabilité** (`trace.ts`, journal `liens_bases` dans `ALEXANDRIE_ODIN`, repli `valhalla/urdr/liens-bases.jsonl`) :
  chaque lecture/écriture d'Odin dans la base d'une appli (par `base_lire` ou par Alexandrie Studio), chaque création,
  migration, déménagement et renommage : qui, quelle base, quelles tables, quand, pourquoi, nombre de lignes —
  **jamais les valeurs**. Action « Liens d'Odin avec les bases » (`base_traces`).
- **Mémoire** : chaque consultation est retenue par Mnémosyne (sujet « base <appli> ») : Odin peut répondre « quand
  as-tu regardé la base de Phénix ? ».
- **Cerveau** : la fiche de chaque appli (`fiches.ts`) a une partie « Sa base » : nom de la base, tables, ce qui reste
  en fichier et pourquoi, liens (Odin la lit, Alexandrie l'héberge, sauvegardée chaque nuit).

## 11. Inventaire au 15/11 (détail : `src/valhalla/base/inventaire.ts`, action « Où sont les données des applis »)

| | Applis |
|---|---|
| **Déjà en base** (avant le 15/11) | Pégase (`PEGASE_ODIN`) ; journaux : alertes (`FORSETI_ODIN`), bulles (`MASCOTTE_ODIN`), connexions de Persona (`PERSONA_ODIN`), historique d'Arche (`ARCHE_ODIN`), requêtes d'Alexandrie (`ALEXANDRIE_ODIN`), Écho, Arachné, Hermès / Andromède (forge) |
| **Migrées le 15/11** (même mécanisme `journalDe` : copie de secours, repère, retour en fichiers possible) | Sirènes (attaques vues, `SIRENES_ODIN`), Genèse (historique des installations, et fil des étapes, blocages, annulations et mots de passe refusés : journaux `thjalfi` et `thjalfi_etapes`, `GENESE_ODIN`), Nébuleuse (journal des synchronisations, `NEBULEUSE_ODIN`), traçabilité des liens (`ALEXANDRIE_ODIN`) |
| **Ajoutée le 30/11** | Hestia : le plan de la maison 3D (`HESTIA_ODIN`, table `maison3d.plans`, chiffré, trois dernières versions, copie de secours en fichier chiffré) ; jamais essayé sur un vrai PostgreSQL |
| **Restent en fichiers, à migrer** (liste fermée, une à la fois) | Pythie, Chronos, Pharos, Plume, Dédale, Agora, Pulsar, Atlas, Tirésias, Cerbère, Méduse, Sphinx, Hestia, Ulysse, Gygès | (Hestia : ses positions et tuiles de carte)
| **Restent en fichiers, pour une raison** | réglages de démarrage (toutes les applis), secrets (Persona, Thésauros, Zéphyr, Vortex, Bifröst, Genèse, Satellites…), gros fichiers (Phénix : dépôt des sauvegardes ; Hélios, Olympie, Cyclope, Vénus, Perséphone, Ariane, Asclépios…), démarrage de la base (Argo, Hydre, liste des bases), cœur d'Odin (mémoire, Cerveau, Logos, Athéna, Talos) |

Aucun SQLite (seul `muninn/migrate.ts` sait lire l'ancien `odin.db`, pour le convertir une fois), aucune autre base.

**Vénus** (`freyja`, base prévue `VENUS_ODIN`) : dans Odin, Vénus n'a que des réglages et des médias (fichiers). Le
serveur Venus (dépôt à part) doit, s'il garde des données, demander sa base à Alexandrie sous ce nom ; Odin la lira
alors comme les autres (`base_lire`, appli « Vénus »).

## 12. Les réglages dans Alexandrie (16/11/2026) — `src/reglages-base.ts`

Décision du propriétaire : « C'est possible de mettre les réglages dans Alexandrie. Au démarrage, ils lisent Alexandrie
avant de démarrer. »

- **Où** : la base d'Odin lui-même, `ODIN_ODIN` (`nomBase('odin')`, compte du même nom), schéma `reglages`, table
  `reglages(cle text PK, valeur jsonb, maj timestamptz, empreinte text)` ; vue `v_reglages(cle, maj)` pour
  `odin_lecture` (sans les valeurs). Clés : `config.json`, `valhalla/réglages.json`, `valhalla/<appli>/réglages.json`,
  `memoire:<clé>` (réveil `alarm`, `discretion`, `cerveau-liens-actif`, `dry-run`).
- **Démarrage** (`odin gateway` / `odin web`, `src/cli/main.ts`) : `amorcerReglages()` prépare la base (la même
  `BaseOdin`, reprise ensuite par `demarrerBaseOdin`), attend qu'elle réponde (20 s si elle a déjà servi, 3 s sinon),
  lit les réglages, les recopie dans les fichiers, PUIS `createOdin()` démarre le reste (qui lit les fichiers comme
  avant). Les réglages de la mémoire sont mis d'accord juste après l'ouverture de la mémoire.
- **Enregistrement** : `setConfigValue`, `saveSettings` des applis et de Valhalla, `setKv` des réglages de la mémoire
  écrivent le fichier puis le signalent (`reglages-note.ts`) ; le réglage part dans la base par le journal d'attente
  (`reglages-base/.attente-base.jsonl`) : base arrêtée, rien n'est perdu.
- **Qui fait foi** : la base. Exception : un fichier plus récent que la base (modifié à la main, ou par une commande
  `odin …` lancée sans la passerelle) y est envoyé au lieu d'être écrasé. Comparaison par empreinte du contenu
  déchiffré, clés triées ; la plus récente gagne aussi dans la base (`maj`).
- **Base absente au démarrage** (pas installée, panne) : Odin démarre avec la copie locale et l'alerte « Réglages lus
  dans la copie locale » (Alexandrie). Quand la base revient : ce qui attendait part, la base fait foi, la copie est
  resynchronisée ; si des réglages ont changé, les services sont relancés ; l'alerte se referme (« de nouveau dans la
  base »). `ODIN_BASE=non` : tout reste en fichiers, comme avant.
- **Migration** : au premier démarrage avec la base, les réglages des fichiers y sont copiés (les fichiers restent).
- **Jamais de secret** : les réglages des applis qui gardent des secrets (inventaire : raison « secret » — Persona,
  Thésauros, Bifröst, Hermod, Zéphyr…) restent seulement en fichier ; tout réglage qui contient un mot de passe, un
  jeton, une empreinte (`hash`) ou une valeur de clé d'API connue de l'environnement d'Odin n'est pas envoyé.
- **Données privées chiffrées** (`src/prive.ts`, clé de la machine du coffre : `chiffrerChamp`) : propriétaires des
  messageries (identifiants Telegram, numéros, adresses), numéro Signal, `phoneId` WhatsApp, compte mail et agenda,
  numéros du réveil, position de la maison (Hestia, arrondie à ~100 m), positions de la famille (`positions.json`
  chiffré entier) ; en fichier, dans les copies d'annulation (`undo/*.bak`) et dans la base. Odin les lit déchiffrées en
  mémoire. Les valeurs déjà en clair sont chiffrées au premier démarrage (`prive-migration.ts`).
