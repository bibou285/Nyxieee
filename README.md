# NYXIE — backend Raspberry Pi

Le téléphone utilise HTTP sur le port 8080. Le backend et le sketch ESP32 fourni utilisent Mosquitto sur le port 1883. Utiliser le sketch MQTT joint par l'utilisateur sur le robot. Le sketch HTTP historique du dossier firmware utilise un autre protocole côté robot.

## Démarrage

Copier le contenu du dossier bridge sur le Pi dans ~/nyxie-bridge. Depuis ce dossier, avec Node.js 22 ou supérieur et Mosquitto en marche :

```sh
npm install --omit=dev
npm start
```

Le backend se connecte par défaut à mqtt://192.168.45.149:1883. MQTT_URL permet de changer cette adresse. Le port HTTP par défaut est 8080. Limiter son accès au réseau local de démonstration car le pilotage est sans authentification.

## Architecture 2WD, chemins et processus

- **Bridge Raspberry Pi :** `~/nyxie-bridge` (copié depuis le dossier `bridge` ; Node.js >= 22 sur `:8080` et Mosquitto sur `:1883`)[cite: 1].
- **Firmware & Application :** dossier `firmware` (utiliser le sketch MQTT ESP32/Arduino, distinct du sketch HTTP historique) et dossier projet Expo (SDK 58, `npx.cmd expo start --lan --go`) sur le PC[cite: 1].
- **Matériel 2WD :** ESP32 (moniteur série `9600` bauds) relié en UART (`38400` bauds) à l'Arduino, pilote moteur **L298N** + moteurs 2WD, capteurs **ultrason** et **IR** (et **ESP32-CAM** / jumeau 3D optionnels ; position virtuelle approximative sans encodeurs)[cite: 1, 4].
- **Processus :**
  1. L'application envoie `F`, `B`, `L`, `R` ou `S` (`POST /command`) → le bridge publie 1 octet (QoS 0, sans rétention) sur `nyxie/command` → l'ESP32 transmet à l'Arduino à `38400` bauds → l'Arduino pilote le L298N[cite: 1, 4].
  2. Les capteurs ultrason / IR détectent un obstacle ou `350 ms` s'écoulent sans renouvellement de direction → arrêt et publication sur `nyxie/obstacle`, `nyxie/movement`, `nyxie/distance` et `nyxie/telemetry` (avec statut retenu et Last Will offline)[cite: 1, 4].
  3. Vérifier l'arrêt autonome de l'Arduino avant un essai au sol en cas de coupure du bridge[cite: 1].

```mermaid
flowchart TB
    subgraph ClientLayer["Client & Chemins"]
        App["Expo App (SDK 58)\nHTTP :8080\n/state & /command"]
        Twin["Jumeau 3D / Web\n(Optionnel)"]
    end

    subgraph PiLayer["Raspberry Pi (~/nyxie-bridge)"]
        Bridge["Bridge Node.js (>=22)\nPort 8080"]
        Broker["Mosquitto MQTT\nPort 1883"]
    end

    subgraph RobotLayer["Robot 2WD (firmware/ - Sketch MQTT)"]
        ESP32["ESP32\nSerial 9600 baud\nnyxie/#"]
        Arduino["Arduino\nUART 38400 baud\nArrêt autonome"]
        L298N["Pilote L298N\n+ Moteurs 2WD"]
        Sensors["Capteurs Ultrason & IR\n(+ ESP32-CAM opt.)"]
    end

    App -- "POST /command (F,B,L,R,S)\nGET /state" --> Bridge
    Bridge -- "nyxie/command (1B, QoS 0)\nStop auto après 350 ms" --> Broker
    Broker -- "nyxie/command" --> ESP32
    ESP32 -- "UART 38400 baud" --> Arduino
    Arduino -- "PWM / Dir" --> L298N
    Sensors -- "Obstacle / Distance" --> Arduino
    Arduino -- "État / Distance / Obstacle" --> ESP32
    ESP32 -- "nyxie/status, telemetry,\ndistance, movement, obstacle" --> Broker
    Broker --> Bridge
    Bridge --> App
    Bridge -. "État / Jumeau 3D" .-> Twin
```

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
