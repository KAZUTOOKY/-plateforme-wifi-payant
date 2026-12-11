# Tableau de bord central — PROMPT 11

## Indicateurs

Le tableau de bord agrège côté backend les comptes clients, les commandes, les paiements confirmés, les droits d'accès, les sessions réseau et les tâches de provisioning.

- Les ventes payées sont comptées sur `Purchase.status = PAID`.
- Les encaissements sont calculés uniquement sur `Payment.status = CONFIRMED` avec un fournisseur différent de `SIMULATED`.
- Les clients connectés viennent des `AccessSession` ouvertes.
- Les forfaits populaires viennent des achats payés et utilisent le snapshot du forfait.
- Les routeurs, RADIUS et WireGuard ne sont pas simulés comme opérationnels : ils retournent `NOT_CONFIGURED` tant qu'une intégration réelle n'existe pas.

## API

| Route | Rôles | Fonction |
| --- | --- | --- |
| `GET /api/admin/dashboard/overview` | SUPER_ADMIN, ADMIN, SUPPORT | Indicateurs principaux |
| `GET /api/admin/dashboard/revenue` | SUPER_ADMIN, ADMIN, SUPPORT | Série d'encaissements |
| `GET /api/admin/dashboard/sales` | SUPER_ADMIN, ADMIN, SUPPORT | Commandes payées |
| `GET /api/admin/dashboard/sessions` | SUPER_ADMIN, ADMIN, SUPPORT | Activité des sessions |
| `GET /api/admin/dashboard/payment-methods` | SUPER_ADMIN, ADMIN, SUPPORT | Répartition confirmée |
| `GET /api/admin/dashboard/popular-plans` | SUPER_ADMIN, ADMIN, SUPPORT | Forfaits payés |
| `GET /api/admin/dashboard/activity` | SUPER_ADMIN, ADMIN, SUPPORT | Activité paginée |
| `GET /api/admin/dashboard/alerts` | SUPER_ADMIN, ADMIN, SUPPORT | Alertes dérivées |
| `GET /api/admin/dashboard/system-health` | SUPER_ADMIN, ADMIN, SUPPORT | Santé vérifiable |
| `GET /api/admin/dashboard/export.csv` | SUPER_ADMIN, ADMIN | Export CSV |

## Périodes

Les filtres acceptés sont `7d`, `30d`, `90d`, `year` et `custom`. Les périodes personnalisées exigent `from` et `to`. Les dates sont calculées en UTC côté backend et présentées dans `Africa/Abidjan`.

## Actualisation

Le tableau recharge ses données toutes les 30 secondes. La date de dernière actualisation est affichée. Ce mécanisme est du polling, pas une garantie de données en temps réel.

## Sécurité

Les exports financiers sont réservés aux rôles `SUPER_ADMIN` et `ADMIN`. Le rôle `SUPPORT` peut consulter les indicateurs mais pas exporter ni modifier des données sensibles. Aucun secret ou numéro de téléphone complet n'est retourné par les agrégats.
