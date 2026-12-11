# Paiements Mobile Money — PROMPT 07

## Choix du fournisseur

CinetPay est retenu comme fournisseur agrégateur de la V1. L'adaptateur utilise le SDK `cinetpay-js` côté serveur. Cette sélection reste indépendante du moteur de commande et peut être remplacée ultérieurement par une autre implémentation de `PaymentProvider`.

Les moyens visés sont Orange Money Côte d'Ivoire, MTN Mobile Money Côte d'Ivoire et Wave Côte d'Ivoire. Ils ne sont exposés comme actifs que si l'adaptateur configuré les déclare disponibles. Une intégration visible dans l'interface ne signifie pas que le compte marchand est activé.

Ressources vérifiées :

- SDK CinetPay : https://github.com/cinetpay/cinetpay-js
- Documentation CinetPay : https://docs.cinetpay.com/
- Wave Business : https://docs.wave.com/business
- PayDunya : https://developers.paydunya.com/index.php/doc/FR/introduction
- Orange Developer : https://developer.orange.com/apis/om-webpay/
- MTN Côte d'Ivoire : https://www.mtn.ci/momo/developpeurs/

La documentation CinetPay officielle n'est pas accessible dans certains environnements réseau. Le code n'est donc activé avec CinetPay que lorsque `PAYMENT_LIVE_ENABLED=true`, `PAYMENT_PROVIDER=cinetpay`, les clés CI valides et une URL HTTPS publique sont configurées. Aucun test sandbox réel n'a été exécuté sans clés sandbox.

## Architecture

Le frontend appelle l'API pour initialiser une transaction. Le backend lit exclusivement le montant et la devise du snapshot de la commande. Il crée une tentative avec une référence marchand unique et une clé d'idempotence. Une nouvelle tentative pour la même commande et le même moyen ne crée pas un nouveau paiement tant que l'ancienne est retrouvée.

L'adaptateur fournit les opérations `initializePayment`, `getPaymentStatus`, `verifyWebhook`, `normalizePaymentStatus` et `handleProviderError`. Le mode mock est l'adaptateur par défaut. Il est refusé dès que `PAYMENT_LIVE_ENABLED=true` et `NODE_ENV=production` si les prérequis ne sont pas réunis.

## Modèle

Les nouvelles colonnes de `Payment` comprennent le moyen de paiement, la référence marchande unique, la référence externe, l'identifiant fournisseur, le jeton de notification haché, l'URL de checkout, la clé d'idempotence, les dates de confirmation et d'expiration.

`PaymentEvent` conserve un identifiant fournisseur, le statut fournisseur, le type d'événement, l'empreinte du payload, la vérification de signature et le traitement. Les anciens paiements sont backfillés avec une référence marchande dérivée de l'ancien identifiant externe et un moyen conservateur de simulation.

`Purchase.paidAt` conserve la date de confirmation côté serveur.

## Confirmation

Une page de retour ne confirme jamais un paiement. Le backend vérifie une notification ou interroge le fournisseur, puis verrouille la tentative et la commande dans une transaction PostgreSQL. Un statut `SUCCESS`/confirmé fiable vérifie la référence marchande, le montant enregistré, la devise XOF et le fournisseur attendu.

Après confirmation :

1. `Payment` passe à `CONFIRMED`.
2. `Purchase` passe à `PAID` avec `paidAt`.
3. Un seul `AccessPass` est créé avec la durée du snapshot.
4. Un audit `PAYMENT_CONFIRMED` est enregistré.
5. Le système prépare uniquement le droit d'accès; aucune activation réseau n'est effectuée.

Une confirmation répétée ne recrée pas le droit. Si plusieurs tentatives distinctes deviennent confirmées pour la même commande, le système conserve le droit existant et ajoute un audit `DOUBLE_PAYMENT_REVIEW` pour traitement administratif.

## Webhook

La route publique est `POST /api/webhooks/payments/cinetpay`. Elle rejette les notifications invalides, incomplets ou inconnus. CinetPay fournit un `notify_token`; il est haché en base et comparé avec le token reçu via une comparaison timing-safe. Le webhook est rejoué de manière idempotente par `(provider, providerEventId)`.

Le contenu brut utile est limité à une empreinte SHA-256; les données personnelles ne sont pas enregistrées dans les événements.

## Vérification automatique

Toutes les 60 secondes, les paiements CinetPay `INITIALIZED`, `PENDING` ou `UNKNOWN` encore dans la fenêtre de reprise sont interrogés auprès du fournisseur. Les statuts finaux ne sont pas écrasés par des notifications tardives. À expiration de la fenêtre, le paiement passe à `EXPIRED`.

Le redémarrage du serveur ne perd pas les transactions: les paiements restent persistés en base et sont repris par le poll.

## API

| Route | Accès | Comportement |
| --- | --- | --- |
| `GET /api/payments/config` | Public limité | Retourne la configuration sans secrets |
| `POST /api/customer/me/purchases/:id/payments` | Client authentifié | Initialise une tentative |
| `GET /api/customer/me/payments/:id` | Client propriétaire | Interroge le statut réel côté serveur |
| `POST /api/customer/me/payments/:id/simulate/:status` | Client authentifié | Simulation mock uniquement |
| `POST /api/webhooks/payments/cinetpay` | Webhook public limité | Valide et traite CinetPay |
| `GET /api/admin/payments` | Admin | Liste, recherche, filtres et pagination |
| `GET /api/admin/payments/:id` | Admin | Fiche et historique |
| `POST /api/admin/payments/:id/verify` | Admin | Demande une vérification fournisseur auditée |

## Variables

```text
PAYMENT_PROVIDER=mock
PAYMENT_DEFAULT_CURRENCY=XOF
PAYMENT_LIVE_ENABLED=false
CINETPAY_ENV=sandbox
CINETPAY_API_KEY_CI=
CINETPAY_API_PASSWORD_CI=
```

La forme exacte des clés sandbox/live doit être validée avec CinetPay avant production. Le SDK exige HTTPS, des clés CI séparées et une URL publique valide pour les notifications.
