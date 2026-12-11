# Plateforme Wi-Fi Payant — Côte d'Ivoire

Plateforme Cloud de Wi-Fi payant automatisé : le client ouvre le portail, choisit un forfait,
paie par Mobile Money, et reçoit un accès Internet à durée contrôlée — **une seule connexion
compte le temps, une déconnexion le met en pause**.

> **Étape actuelle (PROMPT 08) — moteur automatique de gestion des accès Wi-Fi.**
> Chaque paiement confirmé produit un droit d'accès unique (idempotent), associé à un seul
> appareil de confiance, provisionné via une file de tâches persistante (Transactional
> Outbox, reprises automatiques, DEAD_LETTER administrable) et piloté par une machine à
> états stricte (`READY → DEVICE_BINDING_PENDING → PENDING_PROVISIONING → PROVISIONING →
> AUTHORIZED → ACTIVE`, pause/reprise, expiration, révocation). L'autorisation réseau reste
> **SIMULÉE** (fournisseur MOCK explicitement identifié — MikroTik RouterOS v7 et RADIUS au
> PROMPT 10 ; `ACCESS_LIVE_ENABLED=true` est refusé au démarrage). Voir
> [docs/acces-automatique.md](docs/acces-automatique.md).

> Rappel des étapes précédentes — comptes clients OTP et forfaits (P05-06), portail
> captif + QR (P04), socle technique et moteur de temps (P02-03). Le portail `/portal`
> détecte les redirections Hotspot (paramètres normalisés via une
> whitelist), enregistre le contexte de navigation avec validation serveur de l'URL de
> retour, propose un parcours de secours pour les mini-navigateurs captifs, et un outil
> opérateur « QR & Portail » (QR du portail + QR Wi-Fi, génération/décodage locaux). Les
> paiements Mobile Money réels, les webhooks, la configuration réelle du MikroTik, RADIUS en
> production et le tunnel WireGuard restent **volontairement hors périmètre** (étapes
> suivantes). Tout ce qui est simulé est explicitement identifié (voir
> [docs/simulation.md](docs/simulation.md), le bandeau visible dans le portail et les
> mentions « Simulation » sur chaque écran concerné).

---

## 1. Vue d'ensemble

| Élément | Choix |
| --- | --- |
| Monorepo | pnpm workspaces — `apps/api`, `apps/web`, `packages/shared` |
| Backend | NestJS 11 + TypeScript strict + Prisma 6 |
| Base de données | PostgreSQL 17 (migrations versionnées, contraintes CHECK) |
| Frontend | React 19 + Vite 7 + react-router 7 (TypeScript strict) |
| Authentification admin | Argon2id + JWT d'accès court + refresh token rotatif **révocable en base** |
| Paiement (étape 2) | **SIMULATION** — agrégateurs Mobile Money aux étapes suivantes |
| Réseau (étape 2) | Passerelle **simulée** derrière une interface abstraite (MikroTik/RADIUS plus tard) |
| QR (PROMPT 04) | Génération + décodage **locaux** (lib `qrcode` + jsQR) — aucun service tiers |

```
apps/
  api/     → NestJS (auth, admins, plans, purchases, access/moteur de temps, audit, stats, health,
             portal — y compris portail captif + contexte de navigation + config QR, PROMPT 04)
  web/     → React (console admin + PORTAIL CLIENT : accueil, forfaits, récapitulatif, paiement,
             session, aide — + détection Hotspot, secours navigateur captif, page « QR & Portail »)
packages/
  shared/  → contrats typés partagés (énumérations, DTO, alias Hotspot, formatage)
infrastructure/
  docker/  → PostgreSQL de développement (docker compose)
docs/      → architecture, API, moteur de temps, périmètre de simulation, portail client,
             intégration MikroTik, walled garden
scripts/   → PostgreSQL embarqué sans Docker, vérification bout-en-bout, captures d'écran,
             finalisation des captures
```

## 2. Démarrage rapide (développement)

Prérequis : Node.js ≥ 20.19 (24 conseillé), pnpm 10 (`npm i -g pnpm@10`),
Docker — ou le mode embarqué ci-dessous.

```bash
# 1. Dépendances
pnpm install

# 2. PostgreSQL (choisir UNE option)
cp infrastructure/docker/.env.example infrastructure/docker/.env
pnpm db:up                    # option A : Docker
pnpm db:up:local              # option B : PostgreSQL embarqué (sans Docker, sans droit root)

# 3. Configuration de l'API
cp apps/api/.env.example apps/api/.env
#    → définir BOOTSTRAP_SUPER_ADMIN_EMAIL / BOOTSTRAP_SUPER_ADMIN_PASSWORD

# 4. Migrations + client Prisma
pnpm db:migrate:deploy

# 5. Premier super administrateur (idempotent, aucun compte universel)
pnpm api:bootstrap

# 6. Forfaits de démonstration (prix PROVISOIRES, modifiables depuis la console)
pnpm api:seed:plans

# 7. Lancer API + web
pnpm dev
#    API : http://localhost:3000/api   (health : /api/health)
#    Web : http://localhost:5173
#    Portail client : http://localhost:5173/portal
#    Console admin  : http://localhost:5173/login
```

> Astuce (conteneur/aperçu) : montage utilisé dans le bac à sable — l'API écoute sur **4000**,
> le web sur **3000** et proxifie `/api` vers 4000 :
>
> ```bash
> # API (port 4000) — le conteneur expose une variable DATABASE_URL parasite :
> # on la force explicitement à chaque commande impliquant l'API ou Prisma.
> DATABASE_URL="postgresql://wifi:dev123@localhost:5432/wifi_platform" PORT=4000 \
>   pnpm --filter @wifi/api run dev
>
> # Web (port 3000, proxy /api → 4000)
> PORT=3000 API_PROXY_TARGET=http://localhost:4000 pnpm --filter @wifi/web run dev
> ```
>
> Les tests e2e exigent la base de test :
> `DATABASE_URL="postgresql://wifi:dev123@localhost:5432/wifi_platform_test" pnpm test:e2e`.

Connexion à la console : `http://localhost:5173/login` avec les identifiants choisis au point 3.

## 3. Scripts principaux

| Commande | Rôle |
| --- | --- |
| `pnpm dev` | API (node --watch + ts-node) + web (Vite) en parallèle |
| `pnpm build` | Builds de production des trois paquets |
| `pnpm typecheck` / `pnpm lint` | Vérification TypeScript / ESLint (flat config) |
| `pnpm db:up` / `pnpm db:down` | PostgreSQL via Docker |
| `pnpm db:up:local` / `pnpm db:down:local` | PostgreSQL embarqué (développement sans Docker) |
| `pnpm db:migrate:dev` | Nouvelle migration depuis `apps/api/prisma/schema.prisma` |
| `pnpm db:migrate:deploy` | Applique les migrations à la base de développement |
| `pnpm db:migrate:deploy:test` | Applique les migrations à la base de test |
| `pnpm api:bootstrap` | Initialise le premier super administrateur (idempotent) |
| `pnpm api:seed:plans` | Forfaits de démonstration (prix provisoires, upsert idempotent) |
| `pnpm test:e2e` | Tests e2e API (base `wifi_platform_test` requise, cf. CI) |
| `pnpm test:web` | Tests du portail et de la console (Vitest + Testing Library) |
| `pnpm verify` | typecheck + lint + tests e2e + tests web + builds (ce que fait la CI) |
| `bash scripts/verify-flow.sh` | Démonstration bout-en-bout sur l'API démarrée |
| `node scripts/screenshot-portal.mjs` | Captures d'écran multi-largeurs + contrôle responsive (0 débordement) — `--wifi-demo` pour la démo QR Wi-Fi (API relancée avec `WIFI_QR_ENABLED=true`) |
| `node scripts/finalize-p04-captures.mjs <dossier>` | Fusionne les passes de captures en un dossier de référence |

## 4. Tests

**33 tests e2e API** (Jest + supertest, vraie base PostgreSQL de test) couvrant les 14 scénarios
exigés au PROMPT 02 (création admin, connexion, refus d'identifiants, permissions, forfaits,
achats simulés, activation, pause/reprise, expiration, double événement, deux appareils, temps
jamais négatif, persistance après redémarrage, révocation, tableau de bord réel) **+ 3 tests de
la surface publique du portail** (PROMPT 03) **+ 14 tests du portail captif** (PROMPT 04 :
config publique sans secret, contexte direct/hotspot simulé, URL de retour autorisée vs
malveillante (5 vecteurs), validation MAC/IP/whitelist, 404/410, CSRF, rate limiter unitaire,
achat avec contexte, config console, et **séparation simulation/production vérifiée en
conditions réelles** — suite dédiée construite avec `SIMULATION_MODE=false`).

**40 tests web** (Vitest + Testing Library) couvrant les 11 exigences du PROMPT 03 : accueil,
navigation, chargement des forfaits, sélection, récapitulatif, choix du moyen de paiement,
états de paiement, états de connexion, erreurs API, responsive (voir captures), non-régression
de la console d'administration **+ 15 tests PROMPT 04** : contexte direct/hotspot simulé,
URL bloquée, états 8-9 (déjà connecté / expiré), secours navigateur captif, séparation
simulation/production côté client, et **QR round-trip réel en environnement Node**
(génération → décodage jsQR → payload exact) + page console QR.

```bash
pnpm db:up            # ou db:up:local
pnpm db:migrate:deploy:test
pnpm test:e2e         # API
pnpm test:web         # portail + console
```

La CI (GitHub Actions, `.github/workflows/ci.yml`) exécute exactement cette chaîne sur
`postgres:17` : install → migrations → typecheck → lint → tests e2e API → tests web → builds.
**Aucun déploiement automatique en production à cette étape.**

## 5. Sécurité — points clés

- Mots de passe administrateur : **Argon2id** (`@node-rs/argon2`), jamais de mot de passe en
  clair, jamais de compte universel ; initialisation par variables d'environnement uniquement.
- Jetons : access JWT 15 min ; refresh **rotatif** stocké haché (SHA-256) — la déconnexion
  **révoque la session en base**, le jeton encore valide en signature est refusé aussitôt.
- Verrouillage du compte après échecs répétés (par e-mail) + limitation de débit sur `/auth/login`.
- Rôles : `SUPER_ADMIN`, `ADMIN`, `SUPPORT` — appliqués côté serveur par une garde globale.
- Validation d'environnement au démarrage : en production, `SIMULATION_MODE=true` **refuse de
  démarrer** ; secrets de développement refusés.
- Secrets uniquement dans `.env` (gitignoré) ; `.env.example` versionné sans valeur sensible.
- Journal d'audit des opérations sensibles (créations, modifications, révocations, connexions).
- Helmet + validation systématique des entrées (whitelist) + erreurs normalisées sans fuite
  technique.
- Le temps officiel ne vient JAMAIS du navigateur : seul le serveur calcule (voir
  [docs/timer-engine.md](docs/timer-engine.md)).
- **Portail captif (PROMPT 04)** : URL de retour validée côté serveur (schéma http/https, pas
  d'userinfo, hostname ≤ 253, pas de boucle) et jamais ouverte automatiquement ; whitelist
  stricte des paramètres Hotspot (MAC/IP/identifiants) ; `hotspotLoginUrl` stocké mais jamais
  renvoyé ; origine non approuvée → 403 `CSRF_SUSPECT` ; limitation de débit propre au portail
  (30/min/IP par défaut, en plus du throttleur global) ; URL publique provisoire refusée en
  production (https + domaine public exigés) ; aucun mot de passe Wi-Fi publié sans
  configuration explicite de l'exploitant.

## 6. Invariants métier garantis

1. Un achat → **un** accès actif (`access_passes.purchase_id` UNIQUE en base).
2. Un paiement confirmé ne peut pas être traité deux fois (`payments.external_reference` UNIQUE).
3. Un forfait ne peut pas servir deux appareils à la fois (liaison `device_bindings` + verrou
   transactionnel + index unique partiel « une session OPEN par forfait »).
4. Le temps restant ne peut jamais être négatif (CHECK `remaining_seconds >= 0` + plafonnement applicatif).
5. Un forfait expiré ne redevient pas actif (machine à états à états terminaux ; révocation admin seule exception).
6. Une session suspendue ne consomme plus de temps (le restant est figé en base à la pause).
7. Chaque changement d'état est enregistré (session_events + audit_logs).
8. Le navigateur ne décide jamais du temps restant (aucun endpoint n'accepte une durée cliente).
9. Toutes les opérations financières sont tracées (purchases + payments + audit).
10. Les opérations multi-tables sont atomiques (transactions Prisma + verrous `FOR UPDATE`).

## 7. Documentation complémentaire

- [docs/architecture.md](docs/architecture.md) — décisions d'architecture (issue du PROMPT 01).
- [docs/api.md](docs/api.md) — endpoints, codes d'erreur, exemples.
- [docs/timer-engine.md](docs/timer-engine.md) — machine à états du moteur de temps.
- [docs/simulation.md](docs/simulation.md) — ce qui est réel, ce qui est simulé.
- [docs/portail.md](docs/portail.md) — interface client du PROMPT 03 : écrans, composants, décisions.
- [docs/integration-mikrotik.md](docs/integration-mikrotik.md) — **PROMPT 04** : préparation de
  l'intégration MikroTik RouterOS v7 (servlet Hotspot, variables, walled garden, RADIUS).
- [docs/walled-garden.md](docs/walled-garden.md) — **PROMPT 04** : liste minimale des domaines
- [docs/comptes-clients.md](docs/comptes-clients.md) — **PROMPT 05** : comptes clients,
  authentification OTP, espace « Mon compte », console Clients, protection des données.
- [docs/forfaits.md](docs/forfaits.md) — **PROMPT 06** : gestion commerciale des forfaits,
  statuts, snapshots d'achat, parcours de commande, validité calendaire.
  autorisés avant authentification.

## 8. Feuille de route (prochaines étapes)

| Étape | Contenu prévu |
| --- | --- |
| PROMPT 03 (fait) | Interface client du portail : 6 écrans, composants réutilisables, états d'interface de paiement |
| PROMPT 04 (fait) | Portail captif : contexte de navigation, URL de retour validée, secours navigateur captif, QR portail + QR Wi-Fi, walled garden documenté |
| 05 | Vrais paiements Mobile Money (Orange, MTN, Wave) + webhooks + réconciliation |
| 06 | Intégration réseau : RADIUS + MikroTik RouterOS v7 (hAP ac² ou équivalent) |
| 07 | Tunnel WireGuard routeur ↔ cloud |
| 08+ | Exploitation, sauvegardes, supervision, déploiement public |
