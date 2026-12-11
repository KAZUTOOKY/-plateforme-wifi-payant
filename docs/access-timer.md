# Chronomètre intelligent — PROMPT 09

## Principe

Le serveur conserve le temps de connexion officiel dans `AccessPass.remainingSeconds`. Les sessions actives conservent leur début, leur dernier accounting et le compteur comptable routeur.

Le navigateur ne calcule jamais le temps officiel. Il peut afficher un compte à rebours animé à partir d'une valeur fournie par `GET /api/customer/me/access-passes/:id/time`, puis resynchroniser régulièrement.

## Calcul

Chaque mouvement comptable utilise des secondes entières. Pour un Interim-Update ou un Stop, le moteur prend la valeur cumulative `Acct-Session-Time` du routeur et soustrait uniquement la différence depuis le dernier compteur accepté.

```text
remainingAfter = max(0, remainingBefore - (reportedSessionSeconds - lastReportedSessionSeconds))
```

Une même référence d'événement ne peut produire qu'un mouvement dans `AccessTimeLedger`. Un compteur inférieur au précédent marque la session à réconcilier et refuse la déduction sans fausse expiration.

## Pause et reprise

`ACCOUNTING_STOP` ferme la session, conserve le temps restant et place l'accès en `PAUSED` ou `EXPIRED`.

`ACCOUNTING_START` sur le même droit crée une nouvelle session réseau sans créer un nouveau forfait. Il reprend sur le temps restant. Une reprise est refusée si le temps est nul, si la validité calendaire est expirée ou si l'accès est révoqué.

## Sessions et accounting

Le contrat simulation accepte Start, Interim et Stop avec :

- `eventId`;
- `accessPassId`;
- `routerId`;
- `radiusSessionId`;
- `trustedDeviceIdentifier`;
- `reportedSessionSeconds`;
- `accountingType`.

L'endpoint est `POST /api/simulation/accounting`. Il doit être désactivé en mode de production.

La préparation RADIUS réelle aura les mêmes identifiants: `Acct-Session-Id`, `Acct-Status-Type`, `Acct-Session-Time`, `Acct-Interim-Interval`, `Acct-Delay-Time`, `NAS-Identifier`, `NAS-IP-Address` et `User-Name`. Aucun événement réseau réel n'est reçu à cette étape.

## Réconciliation

Une tâche périodique marque les sessions sans accounting depuis cinq minutes comme nécessitant une réconciliation. Elle ne clôture pas automatiquement une session ni ne déduit du temps sans preuve.

Une session orpheline reste traçable dans `AccessSession.reconciliationRequired`. Les événements comptables retardés sont traités par compteur cumulatif afin d'éviter une double déduction.

## Ledger

`AccessTimeLedger` conserve chaque déduction ou ajustement avec:

- événement unique;
- mouvement;
- secondes consommées;
- reste avant;
- reste après;
- horodatage.

Les ajustements manuels sont réservés à `SUPER_ADMIN`, exigent une justification et produisent un `AuditLog`.

## Configuration

```text
ACCESS_ACCOUNTING_INTERVAL_SECONDS=60
ACCESS_GRACE_SECONDS=120
ACCESS_SESSION_CONTROL_SECONDS=60
```

Ces valeurs sont des paramètres de départ pour le futur routeur/RADIUS. Elles ne modifient pas la vitesse du temps en production.
