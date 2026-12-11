# Gestion des forfaits — PROMPT 06

## Cycle de vie et publication

Les forfaits sont gérés depuis `/admin/plans`. Un forfait nouvellement créé ou dupliqué est un brouillon (`DRAFT`); seuls les forfaits `ACTIVE` sont visibles et achetables côté portail. Les autres statuts sont `INACTIVE` et `ARCHIVED`. L'archivage est terminal : le forfait est conservé pour l'historique et ne peut pas être modifié, réactivé ou supprimé par l'API.

Les actions de gestion exigent le rôle `ADMIN` ou `SUPER_ADMIN`. La création, les changements et l'archivage sont enregistrés dans l'audit. Le prix est un entier positif en XOF. La durée d'accès est saisie en heures, minutes et secondes résiduelles et calculée côté serveur en secondes. Une validité calendaire est facultative; si elle est définie, son départ est soit `PAYMENT_CONFIRMED`, soit `FIRST_CONNECTION`.

Les limites de débit et le quota de données peuvent être enregistrés comme paramètres futurs. Ils ne sont pas appliqués au réseau : aucun routeur ou fournisseur réseau réel n'est intégré à cette étape.

## API

| Méthode et route | Accès | Comportement |
| --- | --- | --- |
| `GET /api/plans` | Public | Liste les forfaits actifs, triés par ordre d'affichage |
| `GET /api/plans/:id` | Public | Renvoie un forfait actif, sinon `404` |
| `POST /api/admin/plans` | `ADMIN`, `SUPER_ADMIN` | Crée un brouillon |
| `GET /api/admin/plans` | `ADMIN`, `SUPER_ADMIN` | Recherche, filtre, trie et pagine les forfaits |
| `GET /api/admin/plans/:id` | `ADMIN`, `SUPER_ADMIN` | Détail et nombre de commandes liées |
| `PATCH /api/admin/plans/:id` | `ADMIN`, `SUPER_ADMIN` | Modifie les champs commerciaux ou techniques |
| `PATCH /api/admin/plans/:id/status` | `ADMIN`, `SUPER_ADMIN` | Publie, désactive ou archive |
| `POST /api/admin/plans/:id/duplicate` | `ADMIN`, `SUPER_ADMIN` | Copie les réglages dans un nouveau brouillon |
| `POST /api/customer/me/purchases` | Client authentifié | Prépare une commande uniquement pour un forfait actif |
| `GET /api/customer/me/purchases/:id` | Client propriétaire | Lit le snapshot de sa commande |

`POST /api/plans` est conservé pour la création historique par un administrateur; il crée également un brouillon. Il n'existe pas de suppression de forfait.

## Commande et snapshot

La préparation d'une commande verrouille la ligne du forfait et vérifie son statut dans la transaction. Elle enregistre le nom, les descriptions, le prix, la devise, la durée, la validité, la règle de départ et les conditions du forfait tels qu'ils sont au moment de la commande. Les modifications ultérieures du forfait n'altèrent pas ce snapshot. La relation vers le forfait source est conservée et les références historiques empêchent sa suppression.

La commande préparée reste `PENDING`. Cette opération ne crée ni `Payment` ni `AccessPass` et n'accorde aucun accès. La sélection visuelle d'Orange Money, MTN Mobile Money ou Wave n'effectue aucune demande réelle. Paiements et webhooks restent hors périmètre; les états d'aperçu du paiement ne changent pas le statut de la commande.

L'endpoint de développement/test `POST /api/simulation/purchases` est distinct : il crée explicitement une transaction et un accès simulés. Il ne doit pas être présenté comme un paiement réel.

## Migration et validation

La migration `apps/api/prisma/migrations/20261211122400_plan_management/migration.sql` ajoute les états et paramètres du forfait, convertit les anciens indicateurs actifs et remplit les snapshots de commandes existantes depuis le forfait encore associé. Les conditions commerciales antérieures déjà remplacées avant cette migration ne peuvent pas être reconstituées.

Appliquer la migration à la base de test documentée, puis exécuter :

```bash
DATABASE_URL="postgresql://wifi:wifi_local_dev_only@localhost:5432/wifi_platform_test" pnpm db:migrate:deploy:test
DATABASE_URL="postgresql://wifi:wifi_local_dev_only@localhost:5432/wifi_platform_test" pnpm test:e2e
pnpm test:web
```

Les tests e2e vérifient la cible `wifi_platform_test`; ne les lancez pas contre une base partagée ou de production.
