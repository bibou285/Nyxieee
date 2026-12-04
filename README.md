# NYXIE — backend Raspberry Pi

Le téléphone utilise HTTP sur le port 8080. Le backend et le sketch ESP32 fourni utilisent Mosquitto sur le port 1883. Utiliser le sketch MQTT joint par l'utilisateur sur le robot. Le sketch HTTP historique du dossier firmware utilise un autre protocole côté robot.

## Démarrage

Copier le contenu du dossier bridge sur le Pi dans ~/nyxie-bridge. Depuis ce dossier, avec Node.js 22 ou supérieur et Mosquitto en marche :

```sh
npm install --omit=dev
npm start
```

Le backend se connecte par défaut à mqtt://192.168.45.149:1883. MQTT_URL permet de changer cette adresse. Le port HTTP par défaut est 8080. Limiter son accès au réseau local de démonstration car le pilotage est sans authentification.

## Application

Depuis le PC, dans le dossier du projet :

```powershell
npx.cmd expo start --lan --go
```

Scanner le QR code avec Expo Go compatible SDK 58. Saisir http://192.168.45.149:8080 dans les réglages. Ouvrir http://192.168.45.149:8080/state depuis le navigateur du téléphone pour vérifier la liaison. ready indique que le backend a souscrit aux topics. online reflète le dernier statut MQTT du robot.

## Contrat HTTP et MQTT

GET /state renvoie ready, online, epoch, lastSeq, now et telemetry. Le backend écoute nyxie/status, nyxie/telemetry, nyxie/distance, nyxie/movement et nyxie/obstacle. Le sketch publie le statut retenu et le Last Will offline.

POST /command accepte un objet JSON avec cmd (F, B, L, R ou S), epoch de la session, seq strictement croissant et until en millisecondes selon l'horloge du serveur. L'application construit ces valeurs. Une commande valide reçoit HTTP 202 et est publiée sur nyxie/command sous forme d'un seul octet en QoS 0 sans rétention. Le backend rejette les commandes expirées, anciennes ou hors session.

## Vérification

Sur le Pi, observer les messages avec `mosquitto_sub -h 192.168.45.149 -t "nyxie/#" -v`. Roues soulevées, maintenir puis relâcher un bouton et vérifier S sur MQTT et sur le moniteur série de l'ESP32 à 9600 bauds. L'UART Arduino utilise 38400 bauds.

Le backend envoie S après 350 ms sans renouvellement d'une direction si la liaison MQTT fonctionne. Le watchdog du sketch fourni est désactivé. Une coupure du backend peut empêcher cet arrêt : vérifier aussi l'arrêt autonome de l'Arduino avant un essai au sol.

Tests locaux : npm.cmd test et npm.cmd run typecheck.
