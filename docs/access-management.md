# Gestion automatique des accès — PROMPT 08

## Architecture

Après confirmation d’un paiement, `PaymentsService` crée au plus un `AccessPass`. Le droit est initialement `READY` et conserve les durées du snapshot de commande.

Le module `AccessModule` ajoute :

- une machine à états strictement validée;
- une liaison à un seul appareil via un identifiant réseau de confiance haché;
- des événements `AccessEvent`;
- des tâches persistantes `AccessProvisioningJob`;
- un `MockAccessControlProvider`;
- des opérations suspendre, reprendre, révoquer et réinitialiser réservées aux administrateurs.

Les futures intégrations MikroTik et RADIUS doivent implémenter `AccessControlProvider`. Aucun fournisseur réel n’est activé à cette étape.

## États

```text
READY → DEVICE_BINDING_PENDING → PENDING_PROVISIONING → PROVISIONING
      → AUTHORIZED → ACTIVE ↔ PAUSED
                          ↓
                       EXPIRED

tous les états opérationnels peuvent conduire à REVOKED selon les droits administratifs.
```

`PROVISIONING_FAILED` permet une reprise vers `PENDING_PROVISIONING`. Les transitions arbitraires sont refusées côté serveur.

## Identité de l’appareil

Le navigateur ne peut transmettre qu’un jeton réseau déjà fourni par le contexte de confiance; il ne peut pas déclarer une adresse IP ou une adresse MAC comme preuve. Le backend hache l’identifiant avec SHA-256 et ne conserve pas le jeton en clair.

Une liaison active empêche une identité différente d’être associée. Les tentatives concurrentes utilisent le verrou PostgreSQL et une contrainte d’unicité sur `DeviceBinding.accessPassId`.

Le changement d’appareil est réservé aux administrateurs, avec justification, jusqu’à l’ajout d’une procédure de récupération client limitée configurée.

## Provisioning

Chaque demande crée une tâche persistante idempotente par clé `provision:<accessPassId>`. Une tâche contient le nombre de tentatives, la prochaine tentative, le code d’erreur sécurisé et son état.

Le poll mock vérifie les tâches toutes les 30 secondes. Les tentatives temporaires utilisent un délai exponentiel borné. Une tâche atteint `DEAD_LETTER` après sa limite configurable, puis peut être relancée depuis l’administration après audit.

Le fournisseur mock retourne une autorisation simulée avec `internetAccess: false`. Il ne doit jamais être présenté comme une autorisation Internet réelle.

## API

| Route | Accès |
| --- | --- |
| `GET /api/customer/me/access-passes` | Liste des droits du client |
| `GET /api/customer/me/access-passes/:id` | Détail propriétaire |
| `POST /api/customer/me/access-passes/:id/bind-device` | Association par jeton réseau de confiance |
| `POST /api/customer/me/access-passes/:id/request-connection` | Création de la demande mock |
| `GET /api/admin/access-passes` | Liste paginée des droits |
| `GET /api/admin/access-passes/:id` | Détail, événements et jobs |
| `POST /api/admin/access-passes/:id/suspend` | Suspension auditable |
| `POST /api/admin/access-passes/:id/revoke` | Révocation auditable |
| `POST /api/admin/access-passes/:id/reset-device` | Réinitialisation auditable |
| `GET /api/admin/access-jobs` | Liste des tâches |
| `POST /api/admin/access-jobs/:id/retry` | Relance auditable |

## Configuration

```text
ACCESS_LIVE_ENABLED=false
NETWORK_PROVIDER_MODE=mock
```

Le mode réel est interdit tant que `ACCESS_LIVE_ENABLED=true` n’est pas explicitement demandé avec un fournisseur réseau réel. Actuellement seul le fournisseur mock est implémenté.
