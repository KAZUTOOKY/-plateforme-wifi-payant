# Portail captif et préparation MikroTik RouterOS v7

## Périmètre livré

Le portail client React est accessible sous `/portal`. Il lit `GET /api/portal/config` et les forfaits actifs depuis `GET /api/plans`. Lorsqu'il reçoit un contexte reconnu dans l'URL, il le transmet à `POST /api/portal/context`; le serveur valide les champs et toute URL de retour, puis la page retire ces paramètres de la barre d'adresse.

Le contexte est **non fiable et non persistant**. Il n'authentifie personne, ne crée pas de session d'achat, ne déclenche aucun achat et ne commande aucun routeur. `trusted: false` et `simulationMode: true` sont systématiquement renvoyés. L'adresse IP reçue reste une déclaration du client. L'identifiant technique d'appareil n'est ni retourné ni traité comme une preuve d'identité.

L'URL de retour est optionnelle. Si elle est fournie, son origine doit correspondre exactement à une entrée de `PORTAL_ALLOWED_RETURN_ORIGINS`; les URL avec identifiants, fragment ou paramètres d'authentification sensibles sont rejetées. Elle n'est jamais exécutée comme redirection par le portail. Les réponses d'erreur n'incluent pas la query string de la requête.

| Route | Accès | Rôle |
| --- | --- | --- |
| `GET /api/portal/config` | Public | Configuration minimale : nom, identifiant réseau éventuel, URL publique éventuelle, disponibilité `UNKNOWN` et simulation |
| `POST /api/portal/context` | Public, limité à 20 requêtes/minute | Validation de paramètres simulés; aucune écriture en base |
| `GET /api/portal/admin-config` | Bearer admin | `SUPER_ADMIN` ou `ADMIN`; URL/SSID/domaines, jamais de mot de passe Wi-Fi |
| `GET /api/plans` | Public | Forfaits actifs, déjà filtrés côté API |

## Contexte de redirection accepté

Le client ne transmet que les paramètres explicitement reconnus; les paramètres inconnus, notamment les champs d'authentification Hotspot, sont ignorés.

| Paramètre de portail | Alias accepté | Traitement |
| --- | --- | --- |
| `networkId` | `network_id` | Valeur de déclaration comparée à `PORTAL_NETWORK_ID` |
| `routerId` | `router_id` | Valeur de déclaration comparée à `PORTAL_ROUTER_ID` |
| `clientIp` | `ip` | Adresse IP validée en syntaxe, mais non vérifiée |
| `sessionId` | `session_id` | Identifiant opaque temporaire, non persisté |
| `deviceId` | `device_id`, `mac` | Seule la présence est renvoyée; l'identifiant ne devient pas une identité |
| `returnUrl` | `dst` | URL contrôlée côté serveur par protocole, origine et paramètres |

Exemple de parcours **fictif de développement** :

```text
/portal?networkId=demo-network&routerId=demo-router&ip=192.0.2.10&sessionId=demo-session
```

Le bouton « Tester un contexte de redirection simulé » utilise une adresse réservée à la documentation (`192.0.2.10`). Ne pas configurer ce contexte sur un point d'accès réel. Aucun identifiant, mot de passe, `chap-id`, challenge CHAP, jeton ou champ `username` n'est accepté comme donnée d'authentification. En particulier, `link-login-only` et `link-orig` ne sont pas exécutés.

## Configuration

Les paramètres API sont des variables d'environnement décrites dans [`apps/api/.env.example`](../apps/api/.env.example) :

| Variable | Usage |
| --- | --- |
| `PORTAL_NETWORK_NAME` | Nom affiché; défaut générique `Réseau Wi-Fi` |
| `PORTAL_NETWORK_ID` / `PORTAL_ROUTER_ID` | Identifiants de configuration, comparés sans authentifier le client |
| `PORTAL_WIFI_SSID` | SSID optionnel, maximum 32 octets UTF-8; aucun mot de passe associé |
| `PORTAL_PUBLIC_URL` | Vide par défaut; si défini, HTTPS public vers `/portal`, sans IP, localhost, identifiants, query ni fragment |
| `PORTAL_ALLOWED_RETURN_ORIGINS` | Liste séparée par virgules d'origines exactes sur un nom d'hôte public; HTTPS en général, HTTP loopback uniquement en simulation locale; IP et localhost interdits hors boucle locale de développement |
| `PORTAL_WALLED_GARDEN_HOSTS` | Liste séparée par virgules de noms d'hôtes exacts, sans wildcard, schéma, port ni chemin |
| `SIMULATION_MODE` | Doit rester `true`; les opérations de contexte refusent la production et toute désactivation |

L'URL publique n'est pas préremplie avec un domaine d'exemple. Configurez-la seulement après avoir choisi et déployé un domaine avec TLS valide. Le client accepte une base API optionnelle `VITE_API_BASE_URL` dans [`apps/web/.env.example`](../apps/web/.env.example), qui doit être une URL publique HTTPS terminant par `/api`; en développement local, laisser la variable vide utilise le proxy Vite `/api`.

La validation des noms d'hôtes est syntaxique : l'application rejette les IP littérales, localhost et certains suffixes locaux, mais ne résout pas le DNS et ne peut pas garantir qu'un domaine configuré pointe vers une adresse publique. Vérifiez la résolution DNS, le certificat TLS et l'hébergement avant diffusion.

## QR codes

L'outil est disponible à `/admin/portal-qr` pour `SUPER_ADMIN` et `ADMIN`.

- Le QR principal est généré localement à partir de `PORTAL_PUBLIC_URL`. Si cette variable est vide, aucun QR de portail n'est créé.
- Le QR Wi-Fi est distinct. L'administrateur saisit le SSID et choisit WPA/WPA2 ou réseau ouvert, confirme explicitement son autorisation, puis génère/télécharge le PNG ou l'imprime.
- Le mot de passe Wi-Fi n'est jamais lu depuis une variable, transmis à l'API, ajouté à une URL ou persisté. Il reste dans l'état mémoire de la page et dans l'aperçu du QR tant que celui-ci est affiché. Effacer l'aperçu retire le QR et la confirmation.
- Le format Wi-Fi suit la convention de scan `WIFI:T:WPA;S:<SSID>;P:<mot-de-passe>;H:false;;` ou `WIFI:T:nopass;S:<SSID>;H:false;;`, avec échappement des délimiteurs. WEP n'est pas proposé.
- Les fichiers PNG sont générés avec le package local `qrcode`; aucune API QR externe ou ressource CDN n'est appelée.

Un QR qui contient le SSID et le mot de passe permet de rejoindre le Wi-Fi, pas d'obtenir une autorisation Internet. Ne l'affichez que dans un lieu et à des personnes autorisés.

## Walled Garden minimal

La configuration réelle sera faite sur le routeur, pas par cette application. Pour la future intégration, la liste initiale devrait se limiter à :

1. Le nom d'hôte exact du portail public.
2. Le nom d'hôte exact de l'API, si elle n'est pas servie sur la même origine.
3. Les origines des ressources statiques du portail si elles sont hébergées séparément.
4. Les domaines du fournisseur de paiement choisi, uniquement après validation de sa documentation et quand le client engage ce parcours.

Aucun CDN tiers n'est utilisé par le portail livré. N'autorisez pas tous les sous-domaines, toutes les destinations Internet ou une plage IP large par facilité. `PORTAL_WALLED_GARDEN_HOSTS` permet de préparer une liste de noms d'hôtes, et l'hôte de `PORTAL_PUBLIC_URL` y est ajouté dans la configuration administrateur. Les règles effectives doivent aussi tenir compte du DNS, du TLS, d'IPv4/IPv6 et des contrôles de connectivité captifs propres aux systèmes mobiles; ces contrôles ne sont pas configurés ou testés ici.

## Préparation RouterOS v7 / RADIUS

Un Hotspot RouterOS peut fournir un contexte de redirection et des paramètres tels que destination, adresse IP ou MAC. Ces valeurs doivent être traitées comme des déclarations non fiables. Les liens Hotspot de connexion et les données de challenge ne peuvent pas être remplacés par une simple redirection HTTP : la page dédiée RouterOS, le challenge/réponse pris en charge, les restrictions du profil Hotspot ou une authentification RADIUS devront être étudiés et testés avec le matériel et la version RouterOS exacts.

Pour l'étape d'intégration réseau :

- créer un adaptateur Hotspot/RADIUS séparé du code métier du portail;
- définir comment les identifiants d'accès sont émis et transmis au mécanisme réellement pris en charge;
- activer l'accounting et réconcilier début, fin et interruptions de session avec l'horloge serveur;
- gérer les microcoupures et les événements idempotents côté API;
- isoler l'administration du routeur du réseau public, sans exposer l'API RouterOS à Internet;
- documenter les tests sur un routeur de laboratoire avant d'activer une configuration live.

## Navigateurs captifs et limites de test

Le portail propose un lien ouvrant la page sans paramètres Hotspot dans un nouvel onglet et un texte de secours pour copier l'adresse. Android, iOS et Windows peuvent utiliser des assistants captifs intégrés avec des restrictions différentes (onglets, redirections, cookies, ouverture d'applications, durée de vie de la page). L'interface n'affirme pas que ce lien fonctionnera dans tous les assistants et aucun parcours de paiement externe n'est présent.

Le mode actuel est uniquement une simulation logicielle. Aucun test n'a été exécuté avec un MikroTik, RADIUS, Android, iOS, Windows ou un fournisseur de paiement réel. Les tests de QR génèrent des PNG et décodent leur contenu avec un décodeur local.
