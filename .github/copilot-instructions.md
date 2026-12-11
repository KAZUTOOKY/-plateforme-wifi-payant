# Instructions de l'agent

## Projet

- Il s'agit d'une plateforme monorepo de Wi-Fi payant pour la Côte d'Ivoire.
- Structure prévue : `apps/api` (NestJS), `apps/web` (React/Vite), `packages/shared` (contrats TypeScript), `infrastructure/docker`, `docs/` et `scripts/`.
- Le backend utilise NestJS 11, TypeScript strict et Prisma 6 avec PostgreSQL 17.
- Le frontend utilise React 19, Vite 7, React Router 7 et TypeScript strict.
- pnpm est le gestionnaire de paquets; utilise les workspaces et les scripts décrits dans le `README.md`.
- Avant toute modification, vérifie les fichiers réellement présents dans le dépôt et suis les conventions locales. Ne suppose pas que l'arborescence décrite existe déjà.

## Règles d'architecture

- Respecte les limites entre API, web et contrats partagés. Place les types, énumérations et DTO réutilisés dans `packages/shared`, pas en double dans les applications.
- Garde l'accès à la base dans la couche Prisma adaptée à l'application; ne contourne pas les transactions ou les verrous de base avec des calculs côté navigateur.
- Conserve les opérations financières et les changements d'état comme des transactions atomiques Prisma.
- Réutilise les conventions NestJS et React déjà présentes au lieu d'introduire une nouvelle bibliothèque ou un nouveau motif pour une tâche locale.
- Documente les décisions d'architecture directement dans `docs/` lorsqu'elles modifient un périmètre ou un comportement important.

## Invariants métier

- Un achat correspond à un seul `access_passes.purchase_id`.
- Ne traite jamais deux fois le même paiement: `payments.external_reference` doit rester unique.
- Une liaison ne doit pas permettre à un forfait de servir plusieurs appareils simultanément.
- Le temps restant ne peut jamais devenir négatif et doit rester figé lors d'une pause.
- Le navigateur ne décide jamais du temps officiel: seuls les calculs serveur déterminent durée, expiration et états.
- Toutes les opérations financières doivent être tracées et toutes les mutations multi-tables doivent être atomiques.
- Préserve les états terminaux du moteur d'accès et enregistre chaque changement d'état ainsi que les opérations sensibles.

## Sécurité

- Ne modifie pas les identifiants, mots de passe, secrets JWT ou variables d'environnement réels.
- Utilise uniquement les fichiers `.env.example` comme modèle; ne lis pas et ne publie pas les valeurs des fichiers `.env` locaux.
- Conserve Argon2id pour les mots de passe, les refresh tokens hachés/révocables et les contrôles d'accès par rôles côté serveur.
- Valide chaque entrée, applique les garde-fous HTTP/CSRF/rate-limit existants et renvoie des erreurs normalisées sans détails techniques.
- Valide les URL de retour du portail captif côté serveur; ne fais pas confiance aux paramètres Hotspot du navigateur.
- Ne publie jamais de mot de passe Wi-Fi ni de configuration réseau sensible.

## Périmètre de simulation

- Les paiements Mobile Money, les webhooks, le fournisseur réseau réel, MikroTik, RADIUS, WireGuard et tout routage réel restent hors périmètre tant qu'ils ne sont pas explicitement demandés.
- L'autorisation réseau est simulée tant que `ACCESS_LIVE_ENABLED` n'est pas activé.
- Identifie clairement toute fonctionnalité simulée dans l'interface et dans la documentation.
- Ne considère jamais `SIMULATION_MODE=true` comme compatible avec un démarrage de production.

## Commandes

Avant d'exécuter une commande, vérifie qu'elle existe dans `package.json` ou dans le `README.md`.

- Dépendances : `pnpm install`
- Développement : `pnpm dev`
- Vérifications globales : `pnpm verify`
- TypeScript : `pnpm typecheck`
- Lint : `pnpm lint`
- Builds : `pnpm build`
- Tests API : `pnpm test:e2e`
- Tests web : `pnpm test:web`

Pour les commandes Prisma ou API dans le bac à sable fourni, utilise explicitement la base de développement:

```bash
DATABASE_URL="postgresql://wifi:dev123@localhost:5432/wifi_platform" pnpm db:migrate:deploy
```

Les tests e2e nécessitent la base `wifi_platform_test`; consulte le `README.md` avant leur exécution.

## Développement et tests

- Fais des changements précis: lis les fichiers voisins, suis les motifs existants et limite les modifications au comportement demandé.
- Ajoute ou mets à jour des tests pour toute nouvelle logique ou toute correction.
- Lance le test ciblé ou le script ciblé le plus petit qui couvre le changement, puis lance les vérifications globales si le changement est partagé ou substantiel.
- Vérifie les migrations Prisma avec leur base appropriée et conserve les migrations versionnées.
- N'effectue pas de modélisation financière ou réseau réelle à la place de la simulation prévue.
- Après chaque modification, indique brièvement les fichiers touchés, les validations exécutées et les limites restantes.
