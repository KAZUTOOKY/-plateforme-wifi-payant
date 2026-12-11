# Plateforme Wi-Fi payant — Côte d'Ivoire

Monorepo pour une plateforme de Wi-Fi payant. **Étape actuelle : PROMPT 11 — tableau de bord central administrateur.** La base comprend l'API NestJS, l'administration React, le portail client, PostgreSQL/Prisma, les paiements simulés, les droits d'accès, le chronomètre et les agrégations opérationnelles.

> **SIMULATION uniquement.** Aucun paiement Mobile Money, portail captif de production, RADIUS, routeur MikroTik ou tunnel WireGuard n'est intégré. Les endpoints de simulation ne commandent pas Internet et ne doivent jamais être présentés comme une autorisation réseau réelle. Le serveur refuse le démarrage en production tant que ces intégrations ne sont pas construites.

L'architecture cible et les décisions restant à valider sont décrites dans [docs/architecture.md](docs/architecture.md).

## Stack

| Partie | Technologie |
| --- | --- |
| Monorepo | pnpm workspaces |
| API | NestJS 11, TypeScript strict, API REST |
| Base | PostgreSQL 17, Prisma 6, migrations versionnées |
| Web | React 19, Vite 7, React Router 7, TypeScript strict |
| Auth admin | Argon2id, access JWT court, refresh token HttpOnly rotatif et haché en base |
| Réseau | Adaptateur `SIMULATION` seulement; aucune connexion réelle |

```text
apps/api/           API REST, auth, forfaits, accès simulés, health
apps/web/           portail client, connexion admin et tableau de bord
packages/shared/    statuts et contrats partagés
infrastructure/     PostgreSQL de développement et de test
docs/               architecture cible et notes du portail captif
```

## Prérequis

- Node.js 20.19 ou plus récent.
- pnpm 12.
- Docker avec Docker Compose, ou PostgreSQL 17 local.

## Démarrage local

```bash
pnpm install
pnpm db:up
cp apps/api/.env.example apps/api/.env
```

Dans `apps/api/.env`, définissez un `JWT_ACCESS_SECRET` aléatoire d'au moins 32 caractères et les deux valeurs `BOOTSTRAP_SUPER_ADMIN_EMAIL` / `BOOTSTRAP_SUPER_ADMIN_PASSWORD` (mot de passe d'au moins 12 caractères). Ne partagez pas ce fichier et ne le commitez pas. La valeur de base de données du modèle correspond uniquement au service PostgreSQL local Compose.

Puis :

```bash
pnpm db:migrate:deploy
pnpm api:bootstrap
pnpm dev
```

- Web : <http://localhost:5173>
- Connexion administrateur : <http://localhost:5173/login>
- API : <http://localhost:3000/api>
- Santé : <http://localhost:3000/api/health/live> et `/api/health/ready`

Le compte initial est créé uniquement depuis les variables d'environnement. Le bootstrap ne crée pas de compte universel et n'écrase pas un compte existant.

## Fonctionnalités présentes

- Connexion administrateur, rôles `SUPER_ADMIN`, `ADMIN`, `SUPPORT`, hash Argon2id, protection contre les tentatives répétées, refresh rotatif/révocable et audit.
- Forfaits administrables avec brouillons, publication, désactivation et archivage; aucun prix commercial définitif n'est inclus.
- Une validité calendaire facultative commence à la confirmation du paiement ou à la première connexion, selon le forfait; elle ne prolonge jamais le temps acheté.
- Tableau de bord lisant les statistiques réelles de PostgreSQL, avec un bandeau de simulation permanent.
- Portail client React accessible sous `/portal` : accueil, forfaits actifs de l'API, récapitulatif, paiement visuel, état d'accès et aide.
- L'espace client et l'administration sont routés séparément; le portail ne déclenche pas la restauration de session administrateur.
- Comptes clients créés après vérification OTP, sessions séparées par cookie HttpOnly, achats et accès filtrés selon le client authentifié, historique de session, changement de numéro vérifié et gestion client réservée aux administrateurs.
- L'OTP est un fournisseur de test uniquement : aucun SMS ni paiement réel. Le code est affiché seulement en mode simulation hors production; consultez [docs/customer-accounts-otp.md](docs/customer-accounts-otp.md) avant tout déploiement.
- Les forfaits et états API sont validés à l'exécution côté client. Les erreurs, délais d'attente et réponses invalides sont présentés sans réponse positive de remplacement.
- Le récapitulatif vérifie le forfait côté serveur; un client authentifié peut créer une commande `PENDING` avec snapshot commercial. Le paiement reste une démonstration d'interface, sans transaction de paiement ni droit d'accès.
- Les paiements prennent en charge un adaptateur CinetPay côté serveur et un simulateur mock isolé. Aucun fournisseur réel n'est utilisé par défaut; une confirmation crée un droit d'accès sans activation réseau réelle.
- Le moteur d'accès fournit des états stricts, une liaison réseau hachée à un seul appareil, des événements, des tâches persistantes et un fournisseur mock. Aucun routeur ni autorisation Internet réelle n'est piloté.
- Le chronomètre conserve le temps dans PostgreSQL, consomme uniquement les sessions actives et stocke chaque mouvement dans un ledger. Aucun routeur réel n'alimente encore les sessions.
- Le tableau de bord central agrège les clients, commandes, paiements confirmés, sessions, alertes et santé des services depuis PostgreSQL; les routeurs, RADIUS et WireGuard absents restent clairement non configurés.
- L'état d'accès est lu du serveur de simulation sans décompte local. La réponse expose les durées, l'heure de session et uniquement l'état du lien appareil, jamais son identifiant.
- Le portail valide côté serveur les paramètres reconnus d'un contexte Hotspot simulé, supprime les paramètres de l'URL visible et n'authentifie ni client ni routeur.
- L'URL de retour est optionnelle et validée contre une allowlist exacte; aucune redirection vers cette URL n'est exécutée.
- La page admin `/admin/portal-qr` génère localement un QR de portail à partir de `PORTAL_PUBLIC_URL` et un QR Wi-Fi après saisie/confirmation locale. Aucun mot de passe Wi-Fi n'est transmis à l'API ou persisté.
- Achat et paiement **simulés** réservés au mode développement/test.
- Machine d'accès côté serveur `READY → ACTIVE ↔ PAUSED → EXPIRED`, révocation administrative, journaux d'événements et calcul du temps restant à partir de l'horloge serveur.
- Liaison du forfait à un identifiant d'appareil opaque dont seule l'empreinte est stockée; la MAC n'est pas utilisée comme preuve d'identité.
- Une seule session ouverte par droit, contrainte partielle PostgreSQL, verrous transactionnels et événements idempotents.
- Adaptateur réseau simulé qui répond explicitement `internetAccess: false`.

### Routes REST de l'étape

| Route | Accès | Rôle |
| --- | --- | --- |
| `POST /api/auth/login` | Public, limité en débit | — |
| `POST /api/auth/refresh` / `POST /api/auth/logout` | Cookie HttpOnly + origine autorisée | — |
| `GET /api/auth/me` | Bearer access token | Admin authentifié |
| `POST /api/auth/admins` | Bearer access token | `SUPER_ADMIN` |
| `POST /api/customer-auth/request-otp` | Public, limité en débit | — |
| `POST /api/customer-auth/verify-otp` | OTP de test + origine web autorisée | — |
| `POST /api/customer-auth/logout` | Cookie client + origine web autorisée | — |
| `GET /api/customer/me` | Cookie client HttpOnly | Client authentifié |
| `POST /api/customer/me/purchases` | Cookie client + origine web autorisée | Prépare une commande `PENDING` à partir d'un forfait actif |
| `GET /api/customer/me/purchases` | Cookie client HttpOnly | Client authentifié, données propres |
| `GET /api/customer/me/purchases/:id` | Cookie client HttpOnly | Client propriétaire uniquement, données snapshot |
| `POST /api/customer/me/purchases/:id/payments` | Cookie client + origine web autorisée | Initialise une tentative de paiement |
| `GET /api/customer/me/payments/:id` | Cookie client HttpOnly | Statut vérifié côté serveur |
| `POST /api/customer/me/payments/:id/simulate/:status` | Cookie client + origine web autorisée | Simulation mock uniquement |
| `GET /api/customer/me/access-passes` | Cookie client HttpOnly | Client authentifié, temps serveur |
| `GET /api/customer/me/sessions` | Cookie client HttpOnly | Client authentifié, historique propre |
| `POST /api/customer/me/phone/otp` / `PATCH /api/customer/me/phone` | Cookie client + origine web autorisée | Client authentifié, OTP de test |
| `GET /api/admin/customers` / `GET /api/admin/customers/:id` | Bearer access token | `ADMIN`, `SUPER_ADMIN` |
| `PATCH /api/admin/customers/:id/status` / `POST /api/admin/customers/:id/notes` | Bearer access token | `ADMIN`, `SUPER_ADMIN`; actions auditées |
| `GET /api/plans` | Public | — |
| `GET /api/plans/:id` | Public | Détail d'un forfait actif |
| `POST /api/admin/plans` et `GET/PATCH /api/admin/plans/:id` | Bearer access token | `SUPER_ADMIN`, `ADMIN` |
| `GET /api/admin/plans` et `PATCH /api/admin/plans/:id/status` | Bearer access token | `SUPER_ADMIN`, `ADMIN` |
| `POST /api/admin/plans/:id/duplicate` | Bearer access token | `SUPER_ADMIN`, `ADMIN`; copie créée en brouillon |
| `POST /api/plans` | Bearer access token | `SUPER_ADMIN`, `ADMIN`; création historique en brouillon |
| `GET /api/portal/config` | Public | — |
| `POST /api/portal/context` | Public, limité en débit; simulation seulement | — |
| `GET /api/portal/admin-config` | Bearer access token | `SUPER_ADMIN`, `ADMIN` |
| `POST /api/plans` | Bearer access token | `SUPER_ADMIN`, `ADMIN` |
| `GET /api/dashboard/stats` | Bearer access token | Admin authentifié |
| `GET /api/admin/payments` / `GET /api/admin/payments/:id` | Bearer access token | `SUPER_ADMIN`, `ADMIN` |
| `POST /api/admin/payments/:id/verify` | Bearer access token | Vérification fournisseur auditée |
| `GET /api/customer/me/access-passes` / `GET /api/customer/me/access-passes/:id` | Cookie client HttpOnly | Accès propres avec état, appareil masqué et événements |
| `POST /api/customer/me/access-passes/:id/bind-device` | Cookie client + origine web autorisée | Associe un identifiant réseau vérifié côté backend |
| `POST /api/customer/me/access-passes/:id/request-connection` | Cookie client + origine web autorisée | Crée une tâche mock de provisioning |
| `GET /api/admin/access-passes` / `GET /api/admin/access-passes/:id` | Bearer access token | `SUPER_ADMIN`, `ADMIN` |
| `POST /api/admin/access-passes/:id/suspend` | Bearer access token | Suspension auditable |
| `POST /api/admin/access-passes/:id/revoke` | Bearer access token | Révocation auditable |
| `POST /api/admin/access-passes/:id/reset-device` | Bearer access token | Réinitialisation de l’association appareil |
| `GET /api/admin/access-jobs` / `POST /api/admin/access-jobs/:id/retry` | Bearer access token | Consultation et relance des tâches |
| `POST /api/webhooks/payments/cinetpay` | Webhook public limité | Notification CinetPay validée |
| `POST /api/simulation/purchases` | Développement/test seulement | — |
| `POST /api/simulation/access/:id/connect` | Développement/test seulement | — |
| `POST /api/simulation/access/:id/disconnect` | Développement/test seulement | — |
| `POST /api/simulation/access/:id/exhaust` | Développement/test seulement | — |
| `GET /api/simulation/access/:id` | Développement/test seulement | — |
| `POST /api/admin/access/:id/revoke` | Bearer access token | `SUPER_ADMIN`, `ADMIN` |

La simulation d'achat crée un paiement `SIMULATED` confirmé et un droit d'accès dans une transaction. Elle ne contacte aucun fournisseur. Les endpoints de simulation refusent de fonctionner si `SIMULATION_MODE` n'est pas `true` ou si `NODE_ENV=production`.

### Portail client — PROMPT 03

| Route web | Écran |
| --- | --- |
| `/portal` | Accueil du réseau |
| `/portal/plans` | Forfaits actifs chargés depuis `GET /api/plans` |
| `/portal/checkout?planId=…` | Récapitulatif revalidé contre les forfaits actifs |
| `/portal/payment?purchaseId=…` | Commande authentifiée en attente; choix visuel d'Orange Money, MTN Mobile Money ou Wave |
| `/portal/session` | Consultation de `GET /api/simulation/access/:id` (développement/test seulement) et aperçu local des états |
| `/portal/help` | Aide, conditions et informations de contact sans coordonnées inventées |

La préparation crée uniquement une commande `PENDING` pour le client authentifié; elle ne crée ni paiement ni droit d'accès et ne contacte aucun fournisseur Mobile Money. Les états de paiement sont locaux et ne peuvent pas confirmer un règlement. L'endpoint distinct `POST /api/simulation/purchases` reste réservé au développement/test et crée un paiement et un accès explicitement simulés.

### Portail captif et QR — PROMPT 04

La page `/portal` accepte uniquement un petit ensemble de paramètres de contexte reconnus, les valide via l'API et les retire ensuite de la barre d'adresse. Les valeurs sont non fiables, non persistées et n'activent aucun accès. Les paramètres d'authentification Hotspot/CHAP ne sont pas acceptés. Le détail des paramètres, variables d'environnement, contraintes d'URL de retour, Walled Garden et préparation RouterOS v7/RADIUS est dans [docs/captive-portal-mikrotik.md](docs/captive-portal-mikrotik.md).

La page `/admin/portal-qr` est protégée par les rôles `ADMIN` et `SUPER_ADMIN`. Les QR sont générés dans le navigateur, sans service tiers. Le QR de portail exige une URL HTTPS publique configurée; le QR Wi-Fi nécessite une confirmation explicite et ne fait pas office d'autorisation d'accès Internet. Les parcours restent simulés et n'ont pas été testés sur un routeur réel ou un assistant captif mobile. Aucune capture d'écran navigateur authentique n'est incluse.

### Comptes clients — PROMPT 05

| Route web | Écran |
| --- | --- |
| `/portal/account/login` | Demande et vérification OTP; code affiché uniquement en mode test |
| `/portal/account` | Profil masqué, achats, accès, temps fourni par le serveur, déconnexion et changement de numéro |
| `/portal/account/history` | Historique paginé des achats et événements de session |
| `/admin/customers` | Recherche et liste de clients pour `ADMIN` et `SUPER_ADMIN` |
| `/admin/customers/:id` | Fiche, suspension/réactivation, notes et audit |

Le compte est lié au numéro normalisé en E.164; le préfixe par défaut est `+225`. Les données de compte et toutes les consultations d'achats/d'accès sont autorisées à partir de la session serveur, jamais d'un identifiant client fourni par le navigateur. Les numéros restent masqués dans les réponses et vues administratives. La connexion par OTP, y compris le changement vérifié de numéro, est simulée et ne constitue pas une preuve réelle de possession tant qu'un fournisseur SMS n'est pas intégré. Configuration, contrôles et limitations sont détaillés dans [docs/customer-accounts-otp.md](docs/customer-accounts-otp.md).

### Gestion des forfaits — PROMPT 06

L'administration des forfaits, les statuts, les snapshots de commande, les routes et les limites des paramètres réseau sont décrits dans [docs/plan-management.md](docs/plan-management.md). La migration `20261211122400_plan_management` conserve les références historiques et ne doit être appliquée qu'après validation de la cible de base.

## Base de données et tests

Compose crée les bases `wifi_platform` et `wifi_platform_test`. Appliquez la migration de test, puis lancez les tests contre **la base de test uniquement** :

```bash
DATABASE_URL="postgresql://wifi:wifi_local_dev_only@localhost:5432/wifi_platform_test" pnpm db:migrate:deploy:test
DATABASE_URL="postgresql://wifi:wifi_local_dev_only@localhost:5432/wifi_platform_test" pnpm test:e2e
pnpm test:web
pnpm typecheck
pnpm lint
DATABASE_URL="postgresql://wifi:wifi_local_dev_only@localhost:5432/wifi_platform_test" pnpm verify
```

`pnpm verify` exécute typecheck, lint, tests e2e API, tests web et builds. Les tests e2e vérifient explicitement que `DATABASE_URL` cible `wifi_platform_test`; ils échouent sinon. Les tests manipulent des données de test et ne doivent pas être dirigés vers une base partagée ou de production.

Si un volume Compose préexistant a été initialisé avant la création de `wifi_platform_test`, créez cette base une seule fois avec `docker compose -f infrastructure/docker/docker-compose.yml exec postgres createdb -U wifi wifi_platform_test`. `pnpm db:down` arrête Compose; les données persistent dans son volume.

## Commandes

| Commande | Description |
| --- | --- |
| `pnpm dev` | API et interface web |
| `pnpm build` | Builds des workspaces |
| `pnpm typecheck` / `pnpm lint` | Vérification TypeScript / ESLint |
| `pnpm db:up` / `pnpm db:down` | PostgreSQL local via Compose |
| `pnpm db:generate` | Génération du client Prisma |
| `pnpm db:migrate:dev` | Créer une migration locale |
| `pnpm db:migrate:deploy` | Appliquer les migrations à la base indiquée par `DATABASE_URL` |
| `pnpm db:migrate:deploy:test` | Même migration, avec `DATABASE_URL` pointant sur la base de test |
| `pnpm api:bootstrap` | Créer le premier super administrateur depuis l'environnement |
| `pnpm test:e2e` / `pnpm test:web` | Tests API avec PostgreSQL / tests React |
| `pnpm verify` | Ensemble des vérifications et builds |

## Hors périmètre et suite

Les paiements réels, leurs webhooks, la redirection/authentification Hotspot de production, la liaison RADIUS, l'API RouterOS, le tunnel WireGuard, les sauvegardes Cloud et le déploiement public ne sont pas implémentés. Aucun paiement ne peut autoriser l'accès Internet à cette étape. L'API d'administration du routeur ne doit pas être exposée sur Internet.

Avant toute intégration réelle, valider le matériel réseau et la version RouterOS, les comptes sandbox, le parcours d'identité/récupération d'appareil, la politique de durée/tolérance, le domaine HTTPS public, la configuration Walled Garden et les exigences d'exploitation. La base actuelle permet de poursuivre l'interface et les parcours portail sans prétendre qu'une intégration réelle existe.
