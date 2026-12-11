# Comptes clients et OTP

## Périmètre livré

Le compte client est créé après validation d'un code à usage unique. Le numéro de téléphone est l'identifiant unique du compte, normalisé au format E.164; les numéros locaux sans indicatif utilisent `+225`. Les achats, droits d'accès et événements sont reliés au `Customer` existant et filtrés côté API depuis l'identité de session. Le client ne transmet pas d'identifiant pour sélectionner ses propres données.

Le fournisseur actuellement configuré (`CUSTOMER_OTP_PROVIDER=test`) est strictement un simulateur. Aucun SMS n'est envoyé. En mode développement/test, l'API renvoie le code de test afin de permettre les parcours et tests; l'interface avertit que ce code ne prouve pas la possession du numéro. Cette configuration est refusée hors de `SIMULATION_MODE=true` et en production. Ne déployez pas le fournisseur de test.

## Sessions et protections

- Le navigateur reçoit un jeton opaque aléatoire dans un cookie `wifi_customer` HttpOnly, `SameSite=Strict`, limité à `/api` et `Secure` en production.
- La base conserve uniquement le hash SHA-256 du jeton. Les sessions expirent après 14 jours, peuvent être révoquées à la déconnexion, au changement de numéro ou à la suspension du compte. Une session arrivée à échéance est révoquée lorsqu'elle est ensuite présentée à l'API.
- Les mutations de session client et de numéro exigent une origine web autorisée; l'administration exige un jeton Bearer et un rôle autorisé. Les contrôles d'accès client et administrateur sont distincts.
- Le code OTP à six chiffres est conservé sous forme de HMAC avec `CUSTOMER_OTP_PEPPER`; les challenges enregistrent le hash du téléphone et sont à usage unique, à durée limitée et limités en tentatives.
- Un verrou transactionnel par empreinte de numéro sérialise demande/vérification et empêche la création concurrente de comptes. Les changements de téléphone, révocations de sessions et écritures d'audit sont atomiques.
- L'API ne renvoie pas le numéro complet. Les opérations sensibles et changements de statut sont audités sans inclure le code ou le numéro en clair.
- `ADMIN` et `SUPER_ADMIN` peuvent rechercher, consulter, suspendre/réactiver et annoter les comptes. Les suspensions révoquent les sessions actives.

## Paramètres de développement

Les valeurs d'exemple se trouvent dans `apps/api/.env.example`. Définissez un `CUSTOMER_OTP_PEPPER` aléatoire d'au moins 32 caractères avant d'utiliser les OTP; ne partagez pas de secret et ne copiez pas une valeur d'exemple en production.

| Variable | Valeur d'exemple | Rôle |
| --- | --- | --- |
| `CUSTOMER_OTP_PROVIDER` | `test` | Fournisseur simulé; aucun fournisseur SMS réel n'existe |
| `CUSTOMER_OTP_PEPPER` | valeur de remplacement | Secret HMAC des codes OTP, minimum 32 caractères |
| `CUSTOMER_OTP_TTL_SECONDS` | `300` | Expiration du code, bornée entre 60 et 600 secondes |
| `CUSTOMER_OTP_RESEND_SECONDS` | `60` | Délai avant renvoi au même numéro et pour le même motif |
| `CUSTOMER_OTP_MAX_DAILY` | `5` | Nombre maximal de demandes sur 24 h par numéro |
| `CUSTOMER_OTP_MAX_ATTEMPTS` | `5` | Nombre maximal d'essais de vérification par challenge |

Les garde-fous applicatifs valident les plages configurables. Les requêtes publiques sont également limitées par IP; la demande de changement de numéro est limitée par session. Ne baissez pas les protections pour contourner un test.

## Routes

| Méthode et route | Accès | Comportement |
| --- | --- | --- |
| `POST /api/customer-auth/request-otp` | Public, limité en débit | Demande un OTP de connexion de test |
| `POST /api/customer-auth/verify-otp` | Public, origine autorisée | Vérifie le challenge et ouvre une session client |
| `POST /api/customer-auth/logout` | Cookie client, origine autorisée | Révoque la session et expire le cookie |
| `GET /api/customer/me` | Cookie client | Profil avec numéro masqué |
| `GET /api/customer/me/purchases` | Cookie client | Achats paginés du client courant |
| `GET /api/customer/me/access-passes` | Cookie client | Accès et temps calculés côté serveur |
| `GET /api/customer/me/sessions` | Cookie client | Événements paginés du client courant |
| `POST /api/customer/me/phone/otp` | Cookie client, origine autorisée | Demande d'OTP de test pour un nouveau numéro |
| `PATCH /api/customer/me/phone` | Cookie client, origine autorisée | Vérifie et remplace le numéro; révoque les sessions |
| `GET /api/admin/customers` et `/api/admin/customers/:id` | `ADMIN`, `SUPER_ADMIN` | Recherche et fiche sans téléphone en clair |
| `PATCH /api/admin/customers/:id/status` | `ADMIN`, `SUPER_ADMIN` | Suspension/réactivation avec justification auditée |
| `POST /api/admin/customers/:id/notes` | `ADMIN`, `SUPER_ADMIN` | Ajoute une note interne auditée |

## Base de données et vérification

La migration versionnée ajoute le statut du compte, les sessions client, les challenges OTP et les notes administratives. Appliquez-la d'abord à la base de test, puis exécutez les tests API :

```bash
DATABASE_URL="postgresql://wifi:wifi_local_dev_only@localhost:5432/wifi_platform_test" pnpm db:migrate:deploy:test
DATABASE_URL="postgresql://wifi:wifi_local_dev_only@localhost:5432/wifi_platform_test" pnpm test:e2e
pnpm test:web
pnpm typecheck
pnpm lint
```

Le code actuellement retourné par le fournisseur de test est destiné uniquement au développement. Avant une intégration SMS, choisir un fournisseur réellement disponible en Côte d'Ivoire, obtenir ses accès sandbox et production, vérifier ses mécanismes de livraison/état, et modifier l'interface pour ne jamais afficher le code. Évaluer séparément la politique de rétention/suppression des challenges et des événements selon les exigences légales et opérationnelles.
