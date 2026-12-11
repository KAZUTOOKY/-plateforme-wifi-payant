# Architecture globale — plateforme de Wi-Fi payant

## 1. Portée et état constaté

Ce document est une architecture cible et un plan de réalisation; il ne constitue pas une preuve que les intégrations réseau ou de paiement fonctionnent déjà.

À la date de cette analyse, le dépôt ne contient qu'un `README.md` et les instructions de l'agent. Il n'y a pas de code applicatif, manifeste `package.json`, schéma Prisma, migration, test, configuration d'infrastructure ni documentation métier présents à vérifier. Le README décrit la cible NestJS 11, Prisma 6, PostgreSQL 17, React 19, Vite 7 et pnpm, ainsi qu'un fonctionnement simulé du fournisseur réseau et des paiements. Ces choix sont repris ci-dessous comme proposition de départ, à valider au moment d'initialiser le code.

**Aucun site ni intégration n'est développé par cette analyse.** En particulier, aucun accès Internet ne doit être accordé sur la base d'un paiement simulé.

## 2. Synthèse de l'architecture proposée

```text
Téléphone / ordinateur
        │ Wi-Fi client — VLAN isolé
        ▼
Point d'accès ── Routeur Hotspot MikroTik
                         │
                         ├── RADIUS (authentification + accounting)
                         ├── WireGuard initié depuis le site vers le Cloud
                         └── WAN vers box Huawei MTN / Internet
                                  │
                                  ▼
Cloud : React ── API REST NestJS ── PostgreSQL
                   │       │
                   │       ├── Worker outbox : commandes d'accès / reprises
                   │       ├── Adaptateurs paiement : Orange / MTN / Wave / agrégateur
                   │       └── Adaptateur réseau : RADIUS, RouterOS via VPN privé
                   └── Webhooks de paiement HTTPS
```

Le backend est l'autorité de l'achat, de l'état du droit d'accès et du temps facturable. Le routeur applique les décisions et fournit les événements de session; il n'est pas la source de vérité financière. Les appels d'administration du routeur ne sont joignables que sur le réseau privé WireGuard, jamais depuis Internet ni le VLAN client.

### Flux nominal

1. Le client rejoint le SSID invité et est isolé du réseau de gestion.
2. Le Hotspot redirige vers le portail HTTPS avec un contexte limité et non fiable.
3. Le portail charge les forfaits publics depuis l'API.
4. L'API crée un achat `PENDING` et une tentative de paiement auprès d'un adaptateur fournisseur.
5. Le fournisseur confirme le paiement par webhook authentifié. L'API vérifie la signature selon la documentation du fournisseur et, lorsque disponible, relit le statut via son API.
6. Dans une transaction PostgreSQL, l'API enregistre l'événement de façon idempotente, confirme le paiement, crée un droit d'accès unique et ajoute un travail à l'outbox.
7. Le worker associe le droit à un appareil et rend les identifiants/permissions disponibles au mécanisme réseau. Le portail ne montre « payé » qu'après confirmation serveur.
8. Le routeur/RADIUS authentifie l'appareil et envoie les événements accounting. Le backend met à jour la session et le temps restant.
9. À expiration, le serveur envoie une demande de déconnexion (CoA/Disconnect si prise en charge) et/ou s'appuie sur une limite d'accès imposée localement au routeur.

Les redirections Hotspot et les retours navigateur ne confirment jamais un paiement ou une session.

## 3. Frontend et backend

### Frontend

- React + TypeScript strict; Vite pour le build; React Router pour les vues.
- Portail client distinct logiquement de la console opérateur, avec routes, layouts et politiques de cache séparés.
- Le navigateur affiche l'état renvoyé par l'API; il ne calcule pas la durée officielle, ne confirme pas un paiement et ne commande pas directement le routeur.
- L'URL de retour captive est validée côté serveur avec une politique d'hôtes/schémas autorisés; elle n'est jamais ouverte automatiquement sans validation.
- Les données de portail ne contiennent ni secrets fournisseur, ni identifiants RouterOS/RADIUS, ni mot de passe Wi-Fi.

### Backend

- API REST NestJS avec validation DTO stricte, erreurs normalisées, authentification/autorisation centralisées et limitation de débit.
- Prisma est l'unique accès applicatif à PostgreSQL. Les opérations multi-tables de paiement, achat, droit d'accès et outbox sont transactionnelles.
- Séparer les domaines `auth`, `customers`, `plans`, `purchases`, `payments`, `access`, `routers`, `webhooks`, `audit` et `health`.
- Isoler les fournisseurs derrière des interfaces `PaymentProvider` et `NetworkProvider`; une implémentation `MOCK` reste clairement désignée et ne peut pas être activée comme fournisseur réel par défaut.
- Utiliser un worker durable pour les traitements asynchrones. Une outbox PostgreSQL transactionnelle évite la perte de tâches entre commit métier et envoi réseau. Redis/BullMQ n'est pas requis au départ; le choisir uniquement si le volume ou la planification le justifie.

## 4. Architecture réseau

### Chemin réseau du site

`Internet MTN Fibre → box Huawei MTN → routeur Hotspot → points d'accès → clients`

- Mettre le routeur Hotspot comme passerelle du réseau invité. Si le mode bridge/ONT de la box n'est pas disponible, documenter le double NAT et désactiver l'administration WAN de la box; ne pas exposer RouterOS.
- Séparer au minimum le VLAN clients, le VLAN gestion routeur/AP et, si un serveur local est déployé, son VLAN de service. Bloquer les flux clients vers la gestion et entre clients (isolation L2 quand disponible).
- Le portail et les dépendances captives strictement nécessaires sont les seules destinations accessibles avant authentification (walled garden minimal et versionné).
- Établir WireGuard depuis le routeur/site vers une passerelle Cloud, avec clés par équipement, règles de pare-feu minimales et rotation/révocation documentées. Accès RouterOS API et SSH uniquement à partir des adresses VPN de gestion.
- Un agent de site ou RADIUS local peut être introduit si le site doit continuer à fonctionner lors d'une coupure Cloud. C'est une décision de disponibilité/coût, pas un composant présumé.

### RouterOS et RADIUS

- Privilégier RADIUS pour l'authentification, les limites de session et l'accounting multi-routeur. FreeRADIUS est une option à valider avec le modèle exact et la version RouterOS.
- Accounting `Start`, `Interim-Update` périodique et `Stop` permet de rapprocher les sessions. Utiliser un `Acct-Session-Id` et l'identité du routeur/site pour dédupliquer et réconcilier.
- RouterOS API sert à l'inventaire, au diagnostic, aux actions spécifiques et éventuellement CoA/Disconnect selon les capacités confirmées; pas de requêtes ouvertes à Internet.
- Autoriser sur le routeur un `Session-Timeout` borné par le temps acheté, même si le Cloud devient inaccessible. Le mode de survie exact (refuser nouvelles sessions ou accepter certaines sessions déjà autorisées) est à valider.
- Plusieurs sites/routeurs sont représentés par des `sites` et `routers` distincts, avec des identifiants, politiques et secrets séparés. Ne pas partager les identifiants RouterOS entre sites.

### Portails captifs multiplateformes

Android, iOS et Windows utilisent des mécanismes de détection captive qui changent selon versions et fabricants. Fournir un portail HTTPS accessible depuis le navigateur captif, des redirections conformes au Hotspot, une page simple sans dépendance de tiers, et une action « ouvrir dans le navigateur » avec instructions. Prévoir retour après authentification, expiration du contexte et parcours de récupération si le mini-navigateur se ferme. Ne pas dépendre d'un mécanisme propriétaire comme preuve de connexion.

## 5. Données PostgreSQL

Montants en unités monétaires entières avec devise explicite (pas de flottants). Horodatages en UTC (`timestamptz`); afficher l'heure locale sans en faire la source de calcul. Prévoir UUID, index, clés étrangères, contraintes `UNIQUE` et vérifications au niveau base autant que possible.

| Table | Rôle et relations essentielles |
| --- | --- |
| `admins` | Comptes opérateurs, hash Argon2id, état et rôle; jamais de secret en clair. |
| `refresh_tokens` | Sessions refresh hachées, expiration, révocation, lien vers `admins`. |
| `customers` | Identité minimale et coordonnées vérifiées nécessaires au reçu/récupération. |
| `plans` | Forfaits commercialisés, durée en secondes, prix/devise, état et validité. |
| `purchases` | Client, snapshot du plan/prix/durée, état; une commande peut avoir des tentatives de paiement. |
| `payments` | Tentatives et statut fournisseur; `external_reference` unique par fournisseur/compte selon contrat; lien achat. |
| `provider_webhook_events` | Identifiant fournisseur unique, empreinte/payload expurgé, résultat de vérification et date de traitement; secrets et données sensibles exclus. |
| `access_passes` | Droit associé à un achat; `purchase_id UNIQUE`, durée accordée, état terminal et expiration; ne peut exister avant paiement confirmé. |
| `device_bindings` | Droit et appareil lié, preuve/jeton d'appareil haché, historique de transfert et révocation. Une seule liaison active par droit. |
| `access_sessions` | Sessions réseau, routeur, identifiant accounting, début/dernière activité/fin et temps consommé; contrainte d'une session active par droit. |
| `session_events` | Événements immuables d'état/auth/accounting/expiration, origine et horodatage. |
| `sites` / `routers` | Sites et routeurs enregistrés, état opérationnel et références de secrets externalisés; aucun secret VPN/API en clair dans la base. |
| `outbox_jobs` | Commandes durables à traiter, clés d'idempotence, compteur de reprises, prochaine tentative et état DEAD_LETTER administrable. |
| `audit_logs` | Qui a effectué quelle mutation sensible, cible, résultat et horodatage; données minimales. |

Relations cardinales: `customer 1—N purchases`; `plan 1—N purchases` (mais snapshot au moment d'achat); `purchase 1—N payments`; `purchase 1—0..1 access_pass`; `access_pass 1—N session_events`; `access_pass 1—N access_sessions` dans le temps, une seule ouverte; `site 1—N routers`; `router 1—N access_sessions`.

Les contraintes de non-double traitement doivent inclure le contexte fournisseur: une même référence externe ne peut confirmer deux paiements distincts. Les transactions concurrentes verrouillent la ligne d'achat/droit (`SELECT ... FOR UPDATE`) avant la transition d'état.

## 6. API REST proposée

Les routes sont indicatives et devront être alignées sur les conventions du dépôt lors du développement.

| Zone | Routes principales |
| --- | --- |
| Portail public | `GET /api/portal/config`, `GET /api/plans`, `POST /api/purchases`, `GET /api/purchases/:id`, `POST /api/purchases/:id/payment-attempts`, `GET /api/access/:publicToken/status` |
| Paiement | `POST /api/webhooks/payments/:provider` (webhook entrant, authentification fournisseur, idempotence); état client lu via achat sans exposer de références secrètes |
| Session appareil | `POST /api/access/:id/bind`, `POST /api/access/:id/recover-device` (preuve renforcée, OTP/rate-limit si activé), endpoints de statut/reconnexion selon flux RADIUS retenu |
| Administration | `POST /api/admin/auth/login`, `POST /refresh`, `POST /logout`; CRUD forfaits, achats, clients, droits, routeurs/sites, opérations de révocation et tableaux de bord protégés par rôle |
| Réseau interne | Endpoint d'ingestion accounting authentifié sur réseau privé, ou RADIUS directement; endpoints d'état/commande réservés aux workers et équipements, jamais publics |
| Opérations | `GET /api/health/live`, `GET /api/health/ready`; métriques et diagnostic réseau non publics ou expurgés |

Les verbes d'écriture acceptent une clé d'idempotence lorsqu'une reprise client peut répéter l'opération. Pagination, filtres et schémas de réponse explicites sont requis pour les API d'administration. Les webhooks ne doivent pas faire confiance au navigateur, à l'IP seule ou au seul statut de redirection.

## 7. Appareils et chronomètre

### Liaison d'appareil

Une MAC privée/aléatoire peut changer et n'est pas une identité forte. Elle sert au mieux d'indice réseau temporaire, combiné à l'identifiant de session et à une preuve d'appareil détenue par le client (jeton aléatoire signé côté serveur, stocké de manière sécurisée et révocable). À la première liaison, contrôler l'achat et l'authentification réseau; conserver le jeton haché côté serveur. Un transfert d'appareil exige une preuve de possession du compte/numéro ayant payé et une procédure auditée avec limite de fréquence. La politique de nombre de transferts et le mécanisme de récupération sont à valider avant implémentation.

### Temps officiel et microcoupures

- Stocker `granted_seconds`, `remaining_seconds`, `last_accounting_at`, état et période de grâce sur le serveur; jamais accepter une durée restante du navigateur.
- À l'ouverture d'une session, enregistrer l'heure serveur. À chaque accounting, calculer une consommation non négative à partir de temps monotone/UTC côté serveur et des compteurs RADIUS, en plafonnant au temps restant.
- Un `Interim-Update` fréquent borne l'incertitude d'un arrêt brutal; le routeur applique en parallèle `Session-Timeout` pour couper même si l'API est indisponible.
- À la réception d'un Stop ou à perte d'accounting, marquer la session comme suspecte et démarrer une tolérance configurable. Si la session reprend dans la fenêtre, réconcilier les compteurs et éviter la création de deux sessions simultanées. Si elle ne reprend pas, clôturer et figer le restant à partir des dernières données confirmées.
- La politique de facturation pendant une microcoupure doit être contractualisée: ne pas facturer un intervalle sans preuve d'activité. La fenêtre de grâce retarde la clôture et réduit les interruptions visibles; sa précision dépend de la cadence des accounting et du comportement réel RouterOS/RADIUS.
- À expiration: transition terminale idempotente, commande de coupure mise en outbox et durée restante à zéro. Un droit expiré ne redevient jamais actif.
- Sur redémarrage du routeur ou du backend, reconstruire l'état à partir de la base et des accounting; ne pas redémarrer les droits à leur durée initiale.

États indicatifs: paiement `PENDING / CONFIRMED / FAILED / CANCELLED / REFUNDED`; droit `READY / DEVICE_BINDING_PENDING / PENDING_PROVISIONING / PROVISIONING / AUTHORIZED / ACTIVE / PAUSED / EXPIRED / REVOKED / FAILED`. Les transitions terminales sont gardées côté serveur et journalisées.

## 8. Paiements Mobile Money

Créer un adaptateur par fournisseur avec opérations `createPayment`, `verifyWebhook`, `getPaymentStatus` et, si contractuellement disponible, `refund`. Stocker des références métier internes distinctes des références fournisseurs. La confirmation est atomique et idempotente; un webhook répété retourne un succès technique au fournisseur sans répéter la création d'accès. En cas de webhook en retard, rapprocher par interrogation de statut et tâche de réconciliation. Aucun accès avant confirmation vérifiée.

**Shortlist à instruire, pas intégrations déclarées opérationnelles :**

- **Orange Money** : API Web Payment Orange Developer comme piste d'intégration directe; le compte marchand, l'éligibilité Côte d'Ivoire, l'environnement sandbox, les signatures et les exigences contractuelles doivent être obtenus auprès d'Orange.
- **MTN MoMo** : portail officiel MTN MoMo Developer propose des produits Request to Pay, Payment Status et autres API. Le pays, la devise, l'accès marchand, le produit et les callbacks disponibles doivent être confirmés pour le compte Côte d'Ivoire.
- **Wave** : candidat direct uniquement après confirmation par Wave d'une API marchande Côte d'Ivoire, des conditions d'onboarding, des webhooks et du sandbox; aucun endpoint ni capacité ne sont présumés ici.
- **CinetPay ou autre agrégateur local** : évaluer s'il permet de couvrir Orange, MTN et Wave avec un seul contrat. Exiger une matrice pays/opérateurs/moyens de paiement, documentation de signature de webhook, règles de remboursement/réconciliation, frais, délais de règlement et accès sandbox/production.

Sources officielles à consulter pendant l'onboarding (l'accès public ou l'éligibilité pays n'a pas pu être confirmée par cette analyse):

- [Portail MTN MoMo Developer](https://momodeveloper.mtn.com/)
- [Orange Developer — Orange Money Web Payment](https://developer.orange.com/apis/om-webpay/)
- [Wave Developer](https://developer.wave.com/)
- [CinetPay](https://cinetpay.com/)

Les pages documentaires seules ne prouvent ni l'accès à la production ni la disponibilité d'un moyen en Côte d'Ivoire. Aucun secret, identifiant marchand ou clé API n'est fourni dans le dépôt. Prévoir environnements séparés, secrets dans un gestionnaire dédié et webhooks TLS avec validation cryptographique suivant la spécification effective de chaque fournisseur.

## 9. Sécurité, exploitation et fiabilité

- Admin: Argon2id, access JWT court, refresh token rotatif haché/révocable, MFA recommandé, rôles `SUPER_ADMIN`, `ADMIN`, `SUPPORT`, verrouillage/rate-limit et audit.
- API: DTO whitelist, limites de taille, CORS explicite, Helmet, protection CSRF si cookies, rate-limit, contrôle d'accès serveur, erreurs sans détails internes et requêtes Prisma paramétrées.
- Paiement: signature webhook vérifiée sur le corps brut selon contrat, protection contre rejeu, unicité externe, vérification de statut indépendante et secrets dédiés par environnement.
- Réseau: aucun port d'administration routeur public; VPN avec clés uniques; pare-feu VLAN; accès sortant minimum; rotation/révocation; logs expurgés.
- Secrets et données: coffre de secrets, `.env.example` sans valeur réelle, chiffrement et rétention minimisée des données personnelles, procédure de rotation, sauvegardes chiffrées et testées.
- Fiabilité: outbox et reprises avec backoff borné, DEAD_LETTER visible, commandes réseau idempotentes, rapprochement périodique paiements/sessions, alertes sur les échecs et files qui stagnent.
- Disponibilité: endpoints liveness/readiness, supervision de PostgreSQL, workers, VPN, RADIUS et routeurs; alertes à l'exploitant. Définir RPO/RTO et exercice de restauration avant production.
- Pannes: si Cloud indisponible, les sessions déjà autorisées expirent localement selon leur `Session-Timeout`; ne jamais ouvrir une session non confirmée. Au retour, accounting et webhooks sont réconciliés sans double effet. La disponibilité des nouvelles ventes dépend du chemin captive et du serveur; éviter de promettre une disponibilité hors ligne non construite.

## 10. Organisation cible du dépôt

```text
apps/
  api/                 # modules REST, auth, paiements, accès, workers
  web/                 # portail client et console opérateur
packages/
  shared/              # contrats, DTO partagés si sans dépendance runtime
infrastructure/
  docker/              # environnement local; aucun secret réel versionné
  deployment/          # déploiement Cloud, VPN, pare-feu et supervision
docs/                  # architecture, API, sécurité, simulation, exploitation
scripts/               # outils de dev/test sûrs et reproductibles
```

Les adaptateurs fournisseurs et réseau restent dans la couche backend, derrière des interfaces et tests de contrat. N'ajouter les dossiers qu'au moment où le code et l'infrastructure correspondants sont validés.

## 11. Dépendances envisagées

| Besoin | Choix de départ / condition |
| --- | --- |
| API | Node.js LTS, TypeScript strict, NestJS, `class-validator`/`class-transformer` selon la convention Nest retenue |
| Base | PostgreSQL, Prisma; migrations versionnées |
| Web | React, TypeScript, Vite, React Router |
| Sécurité admin | Argon2id; bibliothèque JWT maintenue; gestion de session cohérente avec cookies sécurisés ou bearer |
| Réseau | RouterOS Hotspot, RADIUS (FreeRADIUS à valider), WireGuard |
| Worker | Outbox PostgreSQL au départ; Redis/BullMQ seulement si les besoins opérationnels le justifient |
| Tests | Jest/Supertest côté API si Nest conventionnel; Vitest/Testing Library côté web; PostgreSQL de test isolé |
| Opérations | Docker Compose en local; gestionnaire de secrets, sauvegardes, métriques, logs et alertes à sélectionner pour l'hébergeur |

Le présent dépôt ne possède pas de manifeste de dépendances; aucune version ni bibliothèque n'est installée ou validée.

## 12. Plan de développement en 15 étapes

1. Confirmer exigences, modèle commercial, appareils, durée, tolérance et politique de transfert.
2. Choisir routeur/AP, topologie VLAN, mode de la box MTN et pilote sur matériel de test.
3. Valider fournisseur(s) paiement, contrats, moyens Côte d'Ivoire, sandbox et procédures de rapprochement.
4. Définir threat model, données personnelles, rétention, RPO/RTO et exigences de conformité.
5. Créer le monorepo, conventions, CI, configurations et environnements isolés.
6. Définir schéma PostgreSQL, migrations, contraintes métier et données de test.
7. Implémenter auth admin, rôles, audit et gestion des secrets.
8. Implémenter plans, achats et API portail, sans autorisation réseau.
9. Implémenter interface paiement simulée explicitement étiquetée et tests d'idempotence.
10. Intégrer un seul fournisseur en sandbox, vérifier webhooks et rapprochements; pas d'accès avant confirmation.
11. Construire états d'accès, device binding/récupération et moteur de temps avec tests concurrents.
12. Déployer RADIUS/Hotspot sur un routeur de laboratoire et vérifier accounting / reboot / perte Cloud.
13. Ajouter tunnel WireGuard, commandes RouterOS privées, outbox, reprises et mode panne.
14. Tester portail Android/iOS/Windows, sécurité, charge, sauvegarde/restauration et pilote terrain.
15. Revue de sécurité et mise en production contrôlée, observabilité, procédure d'incident et critères go/no-go.

## 13. Risques et mesures

| Risque | Mesure proposée |
| --- | --- |
| Les événements accounting sont perdus ou tardifs | `Interim-Update`, persistance, réconciliation, session timeout local et tests de panne. |
| Double webhook ou callback falsifié | Signature par fournisseur, protection anti-rejeu, référence unique et transaction idempotente. |
| Changement de MAC privée | Jeton d'appareil révocable et récupération par preuve de possession, MAC seulement comme indice. |
| Routeur inaccessible depuis le Cloud | VPN initié depuis le site, outbox/retry, état de commande vérifiable et alertes. |
| Cloud/panne Internet pendant session | limite locale au routeur; comportement conservateur pour nouvelles autorisations; réconciliation au retour. |
| Paiement reçu mais accès non provisionné | outbox transactionnelle, reprises et DEAD_LETTER opérable; aucune nouvelle facturation lors du retry. |
| Contournement du portail | isolation client, règles firewall strictes, walled garden minimal, autorisation uniquement par état réseau. |
| Écarts entre fournisseurs/pays | adapter par fournisseur et contrat; ne pas coder sur la base de captures d'écran ou d'exemples non officiels. |
| Box MTN ne permet pas le bridge ou réseau entrant | test préalable; double NAT documenté; tunnel sortant, jamais exposer l'API routeur. |
| Perte de données ou abus opérateur | sauvegarde chiffrée, restauration testée, RBAC, audit append-only opérationnel. |
| Faux sentiment de prêt à la production | distinguer statut testé, sandbox et production; bloquer les modes simulés en configuration de production. |

## 14. Plan de tests

- **Unitaires** : transitions valides/invalides, calcul sans temps négatif, pauses/reprises, grâce, expiration, normalisation d'erreurs, règles d'idempotence.
- **Intégration DB** : contraintes uniques, paiement+achat+droit+outbox atomiques, concurrence de deux webhooks et de deux appareils, rollback.
- **Paiement** : signature valide/invalide, répétition/rejeu, mauvais montant/devise/référence, retard, échec, annulation, statut incohérent, timeout fournisseur, rapprochement.
- **Réseau/RADIUS** : accept/reject, accounting Start/Interim/Stop, doublons, ordre inversé, perte de Stop, CoA/Disconnect, routeur redémarré et session timeout hors ligne.
- **Appareils** : MAC privée modifiée, jeton révoqué/volé, tentative simultanée, récupération et limites de transfert.
- **API/Sécurité** : authentification/permissions, validation, injection, CSRF/CORS, rate-limit, webhook, traversal/URL de retour, secrets absents des réponses/logs.
- **Web** : états de commande/paiement, attente webhook, perte réseau, portail captif sur Android/iOS/Windows, affichage simulation distinct.
- **Résilience** : indisponibilité DB, worker, VPN, RADIUS, routeur et fournisseur; reprise outbox; restauration backup; alertes.
- **E2E pilote** : achat en sandbox puis session autorisée en laboratoire; vérifier qu'aucun accès ne précède la confirmation fournisseur et que l'expiration coupe l'accès.
- **Charge** : pointes portail/webhooks, accounting régulier multi-routeurs, contention sur achats/sessions et files de travail.

## 15. Décisions, blocages et prérequis avant le prompt 02

### Décisions à valider

1. Modèle client: achat sans compte ou compte vérifié; canal de récupération; données et durée de conservation.
2. Politique exacte d'appareil: jeton, OTP, nombre de transferts autorisés, délais et preuve exigée.
3. Tolérance microcoupure: durée, intervalle accounting, facturation ou non du trou, comportement UX et coût métier.
4. Matériel/modèle RouterOS, nombre initial de sites, AP, VLAN et mode de box.
5. RADIUS sur site ou Cloud via VPN; comportement en perte Cloud pour sessions existantes et nouvelles ventes.
6. Fournisseur paiement principal et secondaire, frais, disponibilité opérateur/pays, devise, délais et rapprochement.
7. Hébergeur, localisation des données, exigences disponibilité, RPO/RTO, conformité et supervision.
8. Confirmation des technologies et versions proposées, qui sont actuellement des choix du README et non des dépendances présentes dans le dépôt.

### Blocages constatés

- Le dépôt n'a pas de code, manifeste, schéma, tests, CI ni infrastructure pour valider l'architecture par lecture de l'implémentation.
- Aucun accès marchand, sandbox ou contrat Orange Money, MTN MoMo, Wave ou agrégateur n'est fourni. Les capacités et l'éligibilité Côte d'Ivoire ne sont donc pas confirmées.
- Aucun modèle de routeur/AP, accès RouterOS, serveur RADIUS, tunnel VPN ou lien de test MTN Fibre n'est disponible.
- L'architecture ne peut pas garantir le comportement exact de microcoupures/captive portal sans test des modèles et versions réels.

### Matériel nécessaire

- Routeur MikroTik supporté par une version RouterOS maintenue et compatible Hotspot/RADIUS/WireGuard; confirmer modèle, mémoire et débit selon le nombre d'utilisateurs.
- Point(s) d'accès capables de VLAN invité et isolation clients, alimentation/PoE adaptée.
- Box/ONT MTN Fibre et accès à ses paramètres; confirmer mode bridge, DMZ et contraintes opérateur.
- Pour tests réalistes: appareils Android, iOS et Windows, SIM/comptes de test des moyens de paiement.
- Éventuellement un mini-serveur local si l'étude de disponibilité montre qu'un service RADIUS local est nécessaire.

### Accès externes nécessaires

- Onboarding marchand/documentation de test Orange Money, MTN MoMo, Wave ou agrégateur choisi; clés de sandbox séparées et interlocuteur pour validation production.
- Compte Cloud, DNS/TLS, coffre de secrets, sauvegarde et supervision.
- Accès opérateur/administrateur du routeur et de la box en laboratoire; aucune administration WAN publique.
- Environnements de test, moyens de rapprochement et contacts d'escalade fournisseur.

### À préparer pour le prompt 02

- Valider les 8 décisions ci-dessus, ou accepter des hypothèses explicitement documentées.
- Choisir le routeur et réaliser le schéma VLAN/WAN/VPN sur matériel de laboratoire.
- Obtenir au moins une sandbox de paiement et ses spécifications officielles.
- Confirmer parcours client, identité minimale, recovery, règles de forfait et tolérance réseau.
- Définir les critères de réussite du socle: repo et CI, schéma/migrations, auth admin, API de base et tests; maintenir paiements et accès en simulation clairement étiquetée tant que les environnements réels ne sont pas validés.
