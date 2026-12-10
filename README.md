# Cœur du Donjon — prototype

Dungeon crawler multijoueur asymétrique, jouable dans le navigateur : les héros jouent à la première personne, le Maître du Donjon vu de dessus.
**1 à 4 héros** doivent détruire le cœur du donjon avant la fin du temps ;
**1 Maître du Donjon** pose pièges et monstres pour les en empêcher.

## Jouer sous Windows (le plus simple)

Double-clique sur **CoeurDuDonjon.exe** (aucune installation). Au premier
lancement, Windows peut afficher « Windows a protégé votre ordinateur » :
clique **Informations complémentaires**, puis **Exécuter quand même**. Si le
pare-feu demande l'accès réseau, clique **Autoriser**.

- **Héberger une partie** : ton PC fait serveur. Le salon affiche deux liens :
  **Par Internet** (amis ailleurs, tunnel Cloudflare gratuit, sans compte) et
  **Même box / Wi-Fi** (amis chez toi). Envoie le bon lien.
- **Rejoindre une partie** : colle le lien reçu. Tes amis peuvent aussi
  simplement l'ouvrir dans Chrome ou Edge, sans installer l'appli.
- F11 : plein écran.

Construire l'appli (depuis n'importe quel système, Node 20+) :

```bash
npm run setup
cd desktop && npm install && npm run dist   # → desktop/release/CoeurDuDonjon.exe
```

`npm start` dans `desktop/` lance l'appli sans la packager.

## Jouer sur Mac

Prends **CoeurDuDonjon-Mac-AppleSilicon.zip** (puces M1 à M4) ou
**CoeurDuDonjon-Mac-Intel.zip**, double-clique pour le décompresser et glisse
**Coeur du Donjon.app** dans Applications. L'appli n'est pas signée par un
compte développeur Apple : au premier lancement, fais **clic droit → Ouvrir**,
puis **Ouvrir**. Si macOS dit qu'elle est « endommagée », tape une fois dans
le Terminal :

```bash
xattr -cr "/Applications/Coeur du Donjon.app"
```

Construire les deux versions (depuis Linux ou Mac) :

```bash
cd desktop && npm install && npm run dist:mac   # → desktop/release/CoeurDuDonjon-Mac-*.zip
```

Sur Apple Silicon, une appli doit au moins porter une signature « ad hoc »
pour s'ouvrir : sur Mac, `codesign --force --deep -s - "Coeur du Donjon.app"` ;
sous Linux, `rcodesign sign "Coeur du Donjon.app"` (`cargo install apple-codesign`),
puis recompresser avec `zip -qry` (le `-y` garde les liens du framework).

## Lancer le jeu

Prérequis : [Node.js](https://nodejs.org) 20 ou plus récent.

```bash
npm install          # outils racine
npm run setup        # dépendances serveur + client
npm run dev          # serveur (port 2567) + client Vite (port 5173)
```

Ouvre http://localhost:5173, clique **Créer une partie**, puis envoie le lien
(bouton **Copier**) aux autres joueurs. Pour tester seul, ouvre deux onglets :
un héros et un Maître. Sans Maître, la partie se lance en mode test solo.

**Jouer en réseau local** (la même box) : les autres joueurs ouvrent
`http://<IP-de-ton-PC>:5173`. Pense à autoriser Node dans le pare-feu.

**Version « production »** (un seul port, sert le client compilé) :

```bash
npm run build
npm start            # http://localhost:2567
```

## Jouer en ligne avec des amis

### Tout de suite, depuis ton Mac (gratuit, sans compte)

Un « tunnel » Cloudflare donne une adresse publique à la partie qui tourne sur
ton Mac. Installe-le une fois (avec [Homebrew](https://brew.sh)) :

```bash
brew install cloudflared
```

Puis, à chaque session de jeu :

```bash
npm run online
```

Dans les lignes qui s'affichent, repère l'adresse en
`https://….trycloudflare.com` : ouvre-la, crée la partie et envoie le lien
d'invitation (bouton **Copier**) à tes amis. L'adresse change à chaque
lancement, et la partie s'arrête si ton Mac se met en veille ou si tu fermes le
terminal. Ton Mac fait serveur : garde-le branché, idéalement en Ethernet.

### Un serveur permanent (Render, gratuit)

Le projet contient un `Dockerfile` (le serveur sert aussi le jeu) et un
`render.yaml`.

1. Mets le projet sur GitHub (dépôt privé possible).
2. Sur [render.com](https://render.com) : **New +** → **Blueprint** → choisis
   le dépôt → **Apply**. Render construit et met en ligne le jeu.
3. Partage l'adresse `https://coeur-du-donjon-xxxx.onrender.com`.

Avec l'offre gratuite, le serveur s'endort après 15 min sans joueur : la
première connexion prend alors environ une minute. Pour éviter ça, prends
l'offre payante la moins chère ou un petit VPS (le même `Dockerfile` marche
partout : `docker build -t cdd . && docker run -p 80:2567 cdd`).

**Coupures réseau** : si la connexion d'un joueur saute, il se reconnecte tout
seul et retrouve sa place (le serveur la garde 20 s). Ses coéquipiers le voient
« déconnecté » en attendant.

## Comptes et progression

Depuis le menu principal (en bas, à côté du nom), **Compte** permet de créer un
compte (nom de joueur + mot de passe) ou de s'y connecter. Avec un compte :

- on joue sous son nom de compte ;
- la **renommée** (Maître et héros) et la **maîtrise de chaque classe** sont
  gardées **sur le serveur** : c'est lui qui calcule et crédite les gains de fin
  de partie, le client ne peut plus les gonfler ;
- à la création, la progression déjà gardée dans le navigateur peut être
  reprise (plafonnée : l'équivalent d'une quarantaine de parties par camp).

Sans compte, on joue en **invité** : la progression reste dans le navigateur
(clé `cdd-profile`), comme avant.

Les comptes sont gardés par **le serveur qui sert le jeu**, dans
`~/CoeurDuDonjon/comptes.json` (ou `$CDD_DATA/comptes.json`). Les mots de
passe sont hachés (scrypt) et les jetons de session aussi ; le fichier est
réécrit de façon atomique. Conséquence : un compte créé sur un serveur n'existe
pas sur le PC d'un ami qui héberge sa propre partie (on y joue en invité), et
sur l'offre gratuite de Render le disque est effacé à chaque redémarrage
(il faut un disque persistant ou une base de données pour y garder les comptes).

Code : `shared/profile.ts` (profil versionné, gains), `server/src/accounts.ts`
(comptes, routes `/api/account/*`), `client/src/profile.ts` et
`client/src/accountui.ts`. Test : `npm run test:comptes -- http://localhost:2567 <dossier CDD_DATA>`
(serveur lancé avec `CDD_TEST=1 CDD_DATA=<dossier jetable>`).

### Le Refuge : progression d'une partie à l'autre

Le bouton **Le Refuge** du menu principal rassemble la progression (règles
dans `shared/progression.ts`, rythme calé sur une centaine de parties). On y
progresse en **options**, jamais en puissance brute :

- **Arbre des Ténèbres** (Maître) : la Liche, la Reine araignée, la doctrine
  Seigneur de guerre et les pouvoirs Marquer une proie, Sabotage et Ténèbres
  s'achètent avec des **Éclats du cœur**, une fois le rang de Maître requis
  atteint. Au départ : le Gardien, le Nécromant, Gel, Bourrasque et le pouvoir
  de la doctrine. Le serveur refuse au salon ce qui n'est pas débloqué.
- **Rangs** : 12 rangs de Maître (jusqu'à 11 000 de renommée) et 10 titres de
  héros (jusqu'à 6 000).
- **Maîtrise de classe** : niveaux 1 à 20 par classe (environ 25 parties), un
  titre de classe aux niveaux 5, 10, 15 et 20, affiché au salon.
- **Éclats du cœur** : par partie, victoire, première partie du jour, niveau de
  maîtrise, rang de Maître, contrat rempli, haut fait.
- **Contrats du jour** : 3 par camp, les mêmes pour tout le monde ce jour-là,
  renouvelés à minuit.
- **Hauts faits** : 22, dont des cachés.

L'écran de fin détaille la renommée, la maîtrise, les Éclats gagnés ligne à
ligne, les contrats remplis et les hauts faits. Test :
`npm run test:progression` (règles seules), ou
`npm run test:progression -- http://localhost:2567` (serveur `CDD_TEST=1`).

La suite est décrite dans [ROADMAP.md](ROADMAP.md).

> **Note** : plusieurs sections ci-dessous datent d'avant la simplification du
> 07/12 et la vue à la première personne (sorts Ténèbres / Malédiction /
> Éboulement, bibliothèque, prison, touches du Maître). Leur réécriture est la
> tâche 1.4 de la roadmap, en cours.

## Contrôles

| Héros | |
|---|---|
| ZQSD / WASD / flèches | se déplacer |
| Clic gauche (maintenu) | attaque de classe vers la souris |
| Clic droit / E | compétence spéciale (Mac : clic à deux doigts ou E) |
| F | sort de grimoire (après un passage à la bibliothèque) |
| Espace / Maj | esquive (invulnérable pendant l'élan) ; une touche pressée jusqu'à 0,15 s avant la fin d'une recharge part dès que possible |
| G / clic molette | ping d'équipe : marque l'endroit visé (« Danger ! » sur un monstre, « Coffre » sur un coffre) ; le Maître ne le voit pas |
| 1 à 9 | dépenser un point de compétence (au camp) |
| M | couper / remettre le son (aussi : bouton en haut à droite) |
| Bouton « Réglages » | volumes, secousses, éclairs, curseur (voir plus bas) |

| Maître du Donjon | |
|---|---|
| 1 à 4 | monstres : squelette, archer, ogre, nécromancien |
| 5 à 7 | pièges : pointes, mur de flammes, trappe |
| 8, 9, 0 | sorts : Ténèbres, Malédiction, Éboulement |
| C | Mimique : piéger un coffre fermé (clic sur le coffre) |
| R, T, Y | ordres au boss réveillé (voir plus bas) |
| E | incarner le boss réveillé / le relâcher |
| Clic gauche | poser · (sans outil : glisser pour déplacer la caméra) |
| Clic gauche, main vide | sur un **piège** : le saisir pour le reposer ailleurs · sur un **monstre** : le gifler |
| Clic droit / Échap | annuler (Mac : clic à deux doigts ou Échap) |
| ZQSD / flèches, molette | caméra, zoom (trackpad : glisser à deux doigts) |
| Espace (Maj+Espace) | caméra sur le héros suivant (précédent) |
| X | caméra au dernier événement signalé dans les fils |
| Maj + clic | garder en main une mimique, une meute, un champion, un nid ou une herse pour en poser plusieurs (repaires et pièges restent déjà en main) |

Outil en main, le Maître voit en rouge où il ne peut pas poser (autour des
héros, à la bonne distance pour cet outil ; autour du cœur ; salle d'entrée),
et la raison du refus s'écrit sous la main avant même de cliquer. Un **fil
d'événements** (en haut à droite) raconte ce que font ses pièges, sa main et
ses caisses (« Pointes → Brann −24 ×2 », « Trappe : Brann retourne à
l'entrée ») ; tout le monde y voit qui tombe K.O., et à cause de quoi. Un
clic sur une ligne de ce fil, ou du journal sous la minicarte, y mène la
caméra.

Côté héros, un coup qui achève un monstre laisse une **croix rouge** sur le
réticule, avec un son à lui. Un tireur (archer, roi des os, liche) qui vous
met en joue hors du champ s'annonce par un chevron et une **mire rouge** au
bord de l'écran, et par un son placé du bon côté.

**Conseils de première fois.** Une bulle explique chaque nouveauté la
première fois qu'on la rencontre (premier levier, premier point de
compétence, mana pleine du Maître…), une seule fois par navigateur.
Réglages → Aide : les couper ou les revoir.

**Journal des parties.** Le serveur ajoute une ligne par partie à
`~/CoeurDuDonjon/parties.jsonl` (ou au fichier `CDD_LOG`) : lieux et causes
des K.O., temps de recherche de chaque levier, temps passé par le Maître à
mana pleine, etc. `npm run journal` en fait le bilan, pour équilibrer sur
des chiffres plutôt qu'au jugé.

## Classes de héros

Chaque héros choisit sa classe dans le salon (plusieurs héros peuvent prendre la même).

| Classe | Rôle | Attaque | Compétence (clic droit / E) |
|---|---|---|---|
| **Guerrier** | Tank, mêlée — 125 PV | Épée en arc ; le 3e coup enchaîné est un coup final | **Tourbillon** (6 s) : frappe tout autour et repousse |
| **Archère** | Distance, rapide — 80 PV | Flèches à longue portée | **Volée** (5 s) : 7 flèches en éventail |
| **Mage** | Zone, contrôle — 75 PV | Boule de feu qui explose | **Nova de givre** (8 s) : gèle puis ralentit les monstres proches |
| **Prêtre** | Soutien — 100 PV | Masse ; **aura** : les alliés proches régénèrent | **Lumière sacrée** (10 s) : soigne l'équipe proche, brûle les monstres |

Toutes les valeurs sont dans `shared/constants.ts` (`CLASSES`, `SKILLS`, `HERO_PROJ`).

## Améliorations (à chaque niveau)

Chaque niveau (et chaque levier actionné) donne un **point de compétence**. Comme
dans un MOBA, on le dépense **au camp** : la salle d'entrée, les abords d'un levier
actionné (là où l'on réapparaît), ou pendant les secondes de réapparition. Au camp,
la fiche (touche **Tab** : carte, compétences, effets actifs, équipement ; la souris
y est libre) liste toutes les compétences de ta classe : clic ou touches **1 à 9**.
Les points non dépensés restent.

**Leviers enchaînés.** Rester 6 s près d'un levier actionné l'enchaîne : le Maître ne
peut plus le saboter (pouvoir Sabotage, annoncé 4 s ; un héros qui revient au levier
l'interrompt). Un levier saboté puis relancé ne redonne pas de point.

| Pour tous | Guerrier | Archère | Mage | Prêtre |
|---|---|---|---|---|
| Vigueur (+20 PV max) | Fendoir (portée et arc) | Flèches perçantes | Brasier (explosions plus larges) | Sanctuaire (aura plus large et forte) |
| Puissance (+15 % dégâts) | Peau de fer (−15 % dégâts subis) | Tir triple | Morsure du givre (nova) | Rayonnement (Lumière sacrée) |
| Célérité, Frénésie, Concentration, Vol de vie | Cyclone (tourbillon) | Barrage (+4 flèches de volée) | Feu glacé (explosions ralentissent) | Résurrection (relève les alliés K.O. à portée) |

Liste et valeurs : `PERKS` dans `shared/constants.ts`.

## Monstres et pièges du Maître

| | Coût (préparation / en jeu) | Comportement |
|---|---|---|
| **Squelette** | 20 or / 15 mana | Fonce au contact. |
| **Archer** | 30 / 25 | Garde ses distances et tire (ligne rouge = tir imminent). |
| **Ogre** | 55 / 45 | Lent, très résistant, gros coup qui repousse. |
| **Nécromancien** | 60 / 50 | N'attaque pas : il fuit les héros et **relève les squelettes tombés** (jusqu'à 2 par incantation), ou en invoque un. Pendant l'incantation (cercle violet), un coup l'interrompt. Cible prioritaire ! |
| **Pointes** | 15 / 12 | Sortent quand un héros approche. |
| **Mur de flammes** | 25 / 20 | 3 cases posées automatiquement **en travers du couloir**. Il crépite (avertissement), crache du feu 1,6 s, puis s'arrête 2,2 s : il faut passer au bon moment. |
| **Trappe** | 35 / 30 | Presque invisible. Le héros qui marche dessus tombe et **revient à l'entrée** (−12 PV). Usage unique ; une esquive passe par-dessus. |
| **Mimique** | 35 / 30 | Se pose **sur un coffre fermé** (2 au plus). Le héros qui l'ouvre est mordu (−28 PV, projeté) et le coffre devient un monstre vif (110 PV). Voir plus bas. |

### La main du Maître

Le curseur du Maître est un **gantelet** qui change de pose selon ce qu'il
fait : main ouverte au repos, pince qui tient le monstre ou le piège choisi
(avec son aperçu translucide au sol), doigts qui crépitent pour un sort,
poing fermé quand on fait glisser la carte, tremblement quand une action est
refusée.

- **Déplacer un piège** : main vide, clic sur un piège au repos (il se
  surligne) → il est dans la main ; clic ailleurs pour le reposer, clic droit
  pour le laisser où il était. Gratuit en préparation, **5 mana** une fois
  les portes ouvertes (et jamais à moins de 4 cases d'un héros, comme une
  pose normale).
- **Gifler un monstre** : main vide, clic sur un monstre (pas le boss). Il
  perd 10 % de ses PV mais fonce **50 % plus vite pendant 4 s** : de quoi
  rattraper des héros qui filent vers le cœur.

**Vue par les héros.** Pendant l'exploration, chaque geste du Maître à moins
de 15 cases d'un héros se trahit : une **ombre de gantelet géante** descend
du plafond à l'endroit visé (main ouverte pour une pose, pince qui transporte
le piège déplacé, revers pour une gifle, doigts écartés pour un sort), touche
le sol avec un choc sourd, puis se retire. On la devine même à travers le
brouillard : elle ne dit pas *ce qui* a été posé, seulement *où* le Maître
vient d'agir. Plus loin, rien ne filtre.

### La Mimique

Outil **C** de la palette : le Maître clique sur un **coffre fermé** (ils se
cerclent de violet) et le coffre se met à mordre. Deux mimiques au plus en
même temps, jamais dans la salle d'entrée, et comme pour un piège jamais à
moins de 4 cases d'un héros une fois les portes ouvertes.

- Le Maître voit ses coffres piégés (dents, teinte violette, souffle lent).
  Les héros voient un coffre ordinaire : la liste ne quitte jamais le serveur
  que vers le Maître.
- **L'indice** : toutes les 4 à 8 secondes, un coffre piégé **tressaille**.
  Un héros attentif qui l'observe un instant avant d'ouvrir peut s'en méfier.
- Ouvrir le coffre réveille la Mimique : morsure immédiate, puis un monstre
  rapide qui frappe à 18. **Une esquive lancée sur le coffre évite la
  morsure** (le monstre se réveille quand même).
- Le butin n'est pas perdu : à sa mort, la Mimique recrache un coffre, bien
  réel cette fois, avec l'objet d'origine.

## Les boss du cœur (au choix du Maître)

Quand le cœur tombe à **50 % de ses PV**, le boss s'en arrache : une onde
repousse les héros proches et, **tant que le boss est debout, le cœur est
invulnérable** (bouclier bleuté, les coups rebondissent). Il faut l'abattre
pour finir le travail. Il ne se réveille qu'une fois par partie.

Le **Maître choisit son boss** dans le salon (encadré « Boss du cœur ») ou
pendant la préparation (rangée « Boss » au-dessus de sa palette). Les héros
voient le choix, mais pas pendant l'exploration : à eux de s'adapter au réveil.

Tous les boss ont une barre de vie dédiée en haut de l'écran, gagnent +75 %
de PV par héros supplémentaire, sont insensibles aux étourdissements et
passent en **rage sous 50 % de leurs PV** (avec un rugissement qui repousse
les héros collés à eux). Chaque attaque est annoncée (cône, couloir, cercle
ou éventail) : on peut toujours l'esquiver.

### Le Maître commande son boss

Une fois le boss réveillé, une rangée **« Ordres au boss »** apparaît dans la
palette du Maître. Chaque ordre coûte de la mana et a sa propre recharge ; le
boss continue de se battre seul entre deux ordres. On clique l'ordre (ou
**R / T / Y**) puis le point visé (dans le cercle rouge autour du boss) ;
l'invocation part immédiatement.

| Boss | R | T | Y |
|---|---|---|---|
| Gardien | Charge vers le point (15 mana, 7 s) | Onde de choc, même hors rage (20, 11 s) | 3 squelettes (30, 18 s) |
| Liche | Salve d'âmes vers le point (15, 5 s) | Téléportation au point (20, 9 s) | 3 squelettes (30, 18 s) |
| Reine | Bond sur le point (15, 7 s) | Toile au point (15, 6 s) | 4 araignées (30, 16 s) |

Pour que le camp du Maître reste agréable jusqu'au bout :
- chaque **héros mis K.O. rend 18 mana** au Maître (âmes) ;
- quand le **cœur passe sous 50 %**, la mana se régénère **×1,4** ;
- réserve de mana portée à **120** ;
- le Maître est prévenu (message) quand un héros lit un grimoire, forge son
  arme, trouve un objet rare ou libère le prisonnier.

Valeurs : `BOSS_ORDERS` et `GAME` dans `shared/constants.ts`.

### Incarner son boss

Avec **E** (ou le bouton « Incarner »), le Maître **prend le contrôle direct**
de son boss réveillé : l'IA se tait, la caméra le suit et la palette laisse
place aux commandes du boss.

La caméra **plonge** vers le boss (zoom animé, bandes de cinéma, halo violet)
et revient à la vue d'ensemble quand il est relâché.

| Boss incarné | |
|---|---|
| ZQSD / flèches | déplacer le boss (30 % plus vif que sous IA) |
| Clic gauche | attaque de base vers la souris (masse, salve d'âmes ou morsure) |
| R, T, Y | ordres, lancés tout de suite vers la souris (même coût en mana) |
| E / Échap | relâcher le boss (l'IA reprend la main) |

Les héros voient un **sceau violet** sous le boss incarné, et la liste
d'équipe indique « incarné ». Sans touche pressée, le boss incarné reste
immobile : à toi de jouer ! S'il meurt, l'incarnation s'arrête toute seule.

## Progression du Maître

Le Maître gagne de l'**expérience** pendant l'exploration :

| Source | XP |
|---|---|
| Dégâts infligés aux héros (monstres, pièges, sorts, boss, onde du cœur) | 1 par PV |
| Héros mis K.O. | +25 |
| Dégâts subis par le cœur (on apprend de ses revers) | 0,05 par PV |
| Temps qui passe | 0,5 par seconde |

Niveau suivant : 120 XP, puis +120 à chaque niveau (niveau 10 au maximum).
Chaque niveau donne **100 or** (et chaque héros abattu 15 or) à dépenser chez le
**marchand des ombres** (touche N) : un talent (100 or le rang), un rang de pouvoir
(II : 110 or, III : 170 or ; recharge −20 % et mana −15 % par rang) ou un 4e
emplacement de grimoire (150 or). Au salon, le Maître choisit les **3 pouvoirs de
son grimoire** parmi Gel, Bourrasque, Marquer une proie, Sabotage et le pouvoir de
sa doctrine. Les talents acquis s'affichent sous la barre de mana ; les
héros voient le niveau du Maître dans leur liste d'équipe.

| Talent | Effet (par rang) | Rangs |
|---|---|---|
| Réserves abyssales | +30 mana max (et +30 mana tout de suite) | 2 |
| Flux ténébreux | Régénération de mana +20 % | 2 |
| Horde aguerrie | Nouveaux monstres +25 % de PV | 2 |
| Crocs empoisonnés | Monstres +20 % de dégâts | 2 |
| Pacte d'avarice | Monstres et pièges −15 % de coût | 2 |
| Mécanismes cruels | Pièges +40 % de dégâts | 2 |
| Arcanes interdites | Recharge des sorts −25 % | 2 |
| Moisson d'âmes | Héros abattu : +60 % de mana | 2 |
| Boss colossal | Boss +20 % de PV max (même déjà réveillé) | 2 |
| Tyran | Ordres au boss : recharge −30 %, coût −20 % | 1 |
| Élites | 20 % de chances qu'un monstre posé soit une **élite** (doré, plus gros, PV ×2, dégâts +30 %, XP ×2 pour les héros) | 2 |
| Regard de l'abîme | Monstres posés 15 % plus près des héros | 2 |
| Sablier noir | Le temps restant diminue de 15 s | 1 |

Les icônes des talents ont été générées avec Higgsfield (`client/public/ui/talents/`).
Valeurs : `DM_PROG`, `dmXpForLevel`, `TALENTS`, `DM_T`, `ELITE` et `POSSESS`
dans `shared/constants.ts`.

### Renommée : la progression d'une partie à l'autre

En plus des niveaux (remis à zéro à chaque partie), le Maître accumule de la
**renommée** qui, elle, reste : elle donne un **titre** et débloque des
**talents de départ**, acquis au rang 1 dès le début de la partie.

Renommée gagnée à la fin de chaque partie jouée en Maître :
20 (partie) + 12 par niveau atteint au-delà du premier + 6 par héros mis K.O.
(20 au plus) + 40 en cas de victoire — soit 90 à 150 pour une partie normale.

| Rang | Titre | Renommée | Talents de départ débloqués | Emplacements |
|---|---|---|---|---|
| 1 | Geôlier | 0 | — | 0 |
| 2 | Gardien des cryptes | 80 | Réserves abyssales, Flux ténébreux | 1 |
| 3 | Seigneur des pièges | 220 | Mécanismes cruels, Pacte d'avarice | 1 |
| 4 | Maître des ombres | 450 | Horde aguerrie, Moisson d'âmes | 1 |
| 5 | Tyran des profondeurs | 800 | Crocs empoisonnés, Arcanes interdites | 2 |
| 6 | Fléau des héros | 1300 | Élites, Regard de l'abîme | 2 |
| 7 | Souverain de l'abîme | 2000 | Boss colossal, Tyran | 2 |

Dans le salon, le Maître voit sa jauge de renommée et choisit ses talents de
départ dans une grille (les talents verrouillés indiquent le rang requis). Les
héros voient son titre et ses talents de départ : pas de surprise cachée.
L'écran de fin détaille la renommée gagnée et annonce les nouveaux titres. Le
gantelet du Maître change de teinte avec le rang. Le « Sablier noir » ne peut
pas être pris au départ.

Sans compte : la renommée est gardée **dans le navigateur** (`localStorage`,
clé `cdd-dm-profile`), donc propre à chaque appareil ; vider les données du
site la remet à zéro. Le serveur ne fait pas confiance au client pour autant :
il recalcule le rang à partir de la renommée annoncée et refuse les talents
inconnus, verrouillés, en double ou en trop (`dmStartValid`). Valeurs :
`DM_RANKS` et `RENOWN` dans `shared/constants.ts`.

### Gardien du cœur — le colosse
- **1 700 PV**, presque impossible à repousser, traque le héros le plus proche.
- **Coup de masse** (large cône rouge) et **charge** (couloir fléché sur
  ~9 cases, s'arrête net contre un mur).
- **Rage** : plus rapide, **onde de choc** circulaire, 2 squelettes toutes les 11 s.

### Liche — la sorcière
- **1 000 PV**, combat à distance et **garde ses distances** (elle recule si on
  s'approche).
- **Salve d'âmes** : un éventail de traits cyan s'affiche, puis 5 âmes
  partent en éventail (8 et plus large en rage).
- **Téléportation** : si un héros arrive au corps à corps, elle se dissout
  (cercle cyan sur sa destination) et réapparaît plus loin, loin des héros,
  puis riposte vite.
- **Rage** : téléportations plus fréquentes, relève 2 squelettes toutes les 9 s.

### Reine araignée — la chasseresse
- **1 600 PV**, rapide ; **morsure** en cône devant elle.
- **Bond** : un cercle rouge s'affiche sur un héros à distance, elle saute
  (on la voit en l'air, avec son ombre au sol) et retombe en écrasant la zone.
- **Crachat de toile** : une boule de toile vise un héros et se colle au sol
  (9 s). Traverser une toile **ralentit de moitié** (l'esquive passe dessus).
- **Rage** : encore plus rapide, pond **3 petites araignées** toutes les 8 s.

Valeurs : `BOSS`, `LICH`, `SPIDER` et `MONSTERS` dans `shared/constants.ts`.

## Lieux du donjon

Le plan (salles, couloirs, coffres) ne dépend que de la graine ; le **lieu**
change le terrain, les règles qui vont avec, tout le décor et l'ambiance. Au
salon, le Maître choisit le lieu ou le laisse **au hasard** ; son nom et sa
règle sont rappelés aux deux camps pendant la préparation.

| Lieu | Terrain | Ce que ça change |
|---|---|---|
| **Crypte** | Piliers dans les grandes salles | Des abris contre les tirs… pour tout le monde. |
| **Égouts** | Canal d'eau au milieu des couloirs, bassins dans les salles, passages à sec de loin en loin | **L'eau ralentit les héros** (vitesse × 0,7) ; les trottoirs restent secs. |
| **Cavernes** | Salles aux angles arrondis et aux bords irréguliers, flaques | Moins de lignes de tir droites, quelques flaques qui ralentissent. |
| **Fournaise** | Bassins de lave dans les salles | **La lave brûle** : 6 PV toutes les 0,4 s. L'esquive la franchit sans dommage. |

Règles communes : les monstres ne craignent ni l'eau ni la lave ; **aucun
piège ne se pose dans l'eau ou la lave** ; la lave ne coupe jamais un couloir
et chaque salle et chaque coffre restent accessibles sans y mettre le pied
(vérifié sur des centaines de donjons par `npm run test:lieux`).

Chaque lieu a ses dalles, ses murs, ses flammes (chaudes dans la crypte,
verdâtres dans les égouts, rares dans les cavernes où les cristaux éclairent,
rougeoyantes dans la fournaise), ses accessoires (ossements et toiles, grilles
et tuyaux qui gouttent, champignons et stalagmites, fissures rougeoyantes),
son fond en parallaxe, ses poussières et son étalonnage de couleurs.

## Le dédale et les leviers

Le donjon fait **128 × 96 cases** (3,3 fois la carte d'origine) et compte
une quarantaine de salles. C'est un dédale : couloirs sinueux, culs-de-sac
qui finissent en alcôve, très peu de boucles. Il faut en moyenne 160 cases
de marche pour aller de l'entrée au cœur, contre 74 avant.

La **chambre du cœur** est entourée de **grilles** (herses aux pointes rouges).
Tant qu'elles sont baissées, rien ne passe et rien n'atteint le cœur, même
un sort lancé à travers les barreaux. Pour les lever, les héros doivent
actionner les **3 leviers**, placés dans des salles éloignées du cœur et
les unes des autres :

- rester **1,5 s** à côté d'un levier l'actionne (plus vite à plusieurs) ; la
  progression retombe si on s'éloigne ;
- un levier pas encore actionné brille d'une **lueur dorée visible à travers
  le brouillard** : on sait dans quelle direction chercher, pas le chemin ;
- chaque levier est annoncé (« Levier 2/3 ») ; au troisième, les grilles se
  lèvent dans les deux camps.

Le Maître a donc tout intérêt à **garder les leviers** dès la préparation.
Tournée complète entrée → 3 leviers → cœur : environ 340 cases, soit une
minute de marche sans combat. Valeurs : `ROOMS.lever` dans `shared/constants.ts`.

## Salles spéciales

Chaque donjon généré contient (si la carte a assez de grandes salles) :

- **Fontaine de soin** (sol bleu-vert, à mi-chemin) : soigne les héros qui
  restent près d'elle, mais **se vide** (260 PV de réserve, se remplit
  lentement). Les héros maudits n'en profitent pas.
- **Autel maudit** (sol violet, n'importe où) : rester 1 s dessus scelle un
  **pacte** : **+25 % de dégâts pour toute la partie**… mais 12 s de
  malédiction (dégâts subis +50 %, aucun soin). Un seul pacte par autel.
- **Salle au trésor** (sol doré, la plus éloignée de l'entrée) : 3 **coffres
  dorés** (au moins une relique légendaire, sinon armes rares), gardés par un
  ogre, un archer et un squelette qui attendent qu'on entre.
- **Bibliothèque** (sol brun) : rester 1 s devant le grimoire donne un **sort à
  3 charges**, lancé avec **F** (une fois par héros) : **Météore** (rocher en feu
  devant soi, 3× les dégâts du héros en zone), **Chaîne d'éclairs** (rebondit
  sur 6 ennemis, 2× les dégâts) ou **Bénédiction** (l'équipe proche est
  invulnérable 2,5 s et récupère 30 PV).
- **Forge** (sol rougeâtre) : rester 1,5 s à l'enclume **améliore l'arme** :
  +5 dégâts et effet de l'arme rare +50 % (une fois par héros, deux forges max).
- **Prison** (sol gris, plutôt loin) : gardée par des geôliers ; rester 2,5 s
  près de la cage (plus vite à plusieurs) libère un **chevalier allié**
  (190 PV, plus selon le niveau de l'équipe) qui suit les héros et attaque les
  monstres. Les monstres peuvent le prendre pour cible ; il ne réapparaît pas.

Le Maître voit le nom de chaque salle sur la carte. Valeurs : `ROOMS` dans
`shared/constants.ts`.

## Sorts du Maître du Donjon

Utilisables pendant l'exploration, **même sous les yeux des héros**, avec de la
mana et un temps de recharge :

| Sort | Coût | Recharge | Effet |
|---|---|---|---|
| **Ténèbres** [8] | 45 | 35 s | 9 s de vision des héros réduite de moitié. Le Maître peut alors faire surgir des monstres bien plus près. |
| **Malédiction** [9] | 30 | 20 s | Vise un héros : +50 % de dégâts subis et plus aucun soin pendant 8 s. La Lumière sacrée du Prêtre la purifie. |
| **Éboulement** [0] | 25 | 8 s | Une zone s'affiche, puis des rochers tombent 1,2 s plus tard (32 dégâts). L'esquive permet de les éviter. Interdit dans la salle d'entrée. |

Valeurs : `SPELLS` dans `shared/constants.ts`.

## Graphismes pixel art

Tous les sprites sont du **pixel art dessiné en grilles de caractères** dans
`client/src/pixelart.ts` (1 lettre = 1 pixel, `.` = transparent) : aucun
fichier image à charger. Au lancement, chaque grille est rasterisée avec un
**contour sombre et une ombre automatiques**, puis agrandie ×2 sans lissage.

- **Héros** : 4 classes × 4 couleurs d'équipe, 3 images de marche ; ils se
  tournent du côté visé et l'arme passe devant ou derrière le corps.
- **Monstres** : squelette, archer gobelin, ogre, nécromancien, petites
  araignées et les trois boss (Gardien, Liche qui lévite, Reine araignée aux
  pattes alternées), chacun avec 2 images d'animation.
- **Décor** : dalles de pierre (bleutées à l'entrée, rougeâtres autour du
  cœur, bleu-vert, violettes ou dorées dans les salles spéciales), murs en
  briques, torches dont le halo vacille, cœur-cristal sur son socle, fontaine,
  autel, tas d'or, toiles d'araignée, coffres, potions, pièges.

Pour retoucher un sprite, il suffit de modifier sa grille (les couleurs sont
dans la palette `PAL` en tête du fichier).

**Interface** : les cadres de barres (vie, mana, boss, expérience), les
boutons, les emplacements, les panneaux, la plaque du minuteur et les icônes
ont été générés avec Higgsfield puis découpés en images séparées dans
`client/public/ui/`. Ils sont posés en CSS dans `client/src/ui-skin.css`
(découpe en 9 parties : les coins restent nets quelle que soit la taille).
Supprimer la ligne `ui-skin.css` de `client/index.html` rend l'interface
d'origine.

### Effets visuels

Le rendu passe par deux étapes de post-traitement WebGL (`client/src/postfx.ts`),
appliquées à la caméra du jeu et jamais à l'interface :

- **Lueurs** : les zones les plus vives (flammes, lave, cristaux, or, sorts,
  cœur) sont isolées, floutées à demi-résolution et rajoutées à l'image :
  elles rayonnent sur ce qui les entoure.
- **Cel shading** : la lumière est ramenée à quelques paliers (les halos
  deviennent des aplats nets) et un **trait d'encre** souligne les ruptures
  de luminosité.
- **Étalonnage par lieu** : teinte, saturation et contraste propres à chaque
  environnement, vignette sombre sur les bords.
- **Chaleur** : dans la Fournaise, l'image ondule très légèrement.
- **Coup reçu** : brève aberration chromatique (le rouge et le bleu se
  décalent vers les bords), en plus de la secousse.

Et dans la scène elle-même :

- **Parallaxe à trois plans** : sous le donjon, un abîme lointain veiné de
  lumière et des masses rocheuses intermédiaires défilent moins vite que le
  sol ; au premier plan, une brume passe par-dessus tout. Le donjon paraît
  suspendu dans le vide.
- **Eau et lave animées** tuile par tuile, avec liseré de berge, halo pulsant
  au-dessus de la lave, ronds dans l'eau et braises sous les pas.
- **Lumières** : chaque torche, cristal ou champignon a son halo coloré ; les
  héros portent leur propre lueur ; des poussières d'ambiance (braises,
  spores, lucioles) dérivent autour de la caméra.
- **Brouillard de guerre** adouci, calculé au quart de la résolution (seize
  fois moins de pixels à repeindre).

Si la machine ne suit pas (moins de 22 images par seconde pendant 6 s, mesuré
à l'horloge réelle), le jeu **allège les effets tout seul** : d'abord les
lueurs, puis le cel shading, la brume et les poussières, avec un message. La
case « Alléger ces effets tout seul si le jeu rame » des réglages désactive ce
comportement.

## Sons, musique et animations

Tous les sons sont **synthétisés en direct** (Web Audio, `client/src/sfx.ts`),
sans aucun fichier audio : coups, impacts, morts, sorts, montée de niveau,
battements du cœur qui s'accélèrent en fin de partie, tic-tac des 10
dernières secondes, bourdon d'ambiance. Les sons sont placés en stéréo et
atténués selon la distance.

**Musique adaptative**, elle aussi synthétisée : un petit séquenceur en la
mineur (basse, nappe, arpège, percussions) joue pendant l'exploration et
**s'intensifie** en trois paliers : exploration calme → boss réveillé (ou
dernières 45 s) → boss enragé (plus rapide, plus dense). Elle se coupe avec
le reste du son (touche M).

**Animations** : les monstres reculent et se ramassent pendant qu'ils
préparent un coup, puis bondissent en avant en frappant ; à leur mort, ils
basculent, s'aplatissent et s'effacent. Les héros font une fente vers l'avant
à chaque coup d'arme et **tombent sur le côté** quand ils sont K.O.

Effets de frappe : micro-pause à l'impact (« hit-stop »), monstres qui
s'écrasent sous les coups, étincelles dans le sens du coup, os et débris qui
volent, traces au sol, vignette rouge quand on est touché (et qui pulse sous
30 % de PV).

**Impacts côté héros** : la caméra tremble à chaque coup encaissé, d'autant
plus fort que le coup est gros (en part des PV max), avec un petit « coup de
poing » de zoom ; le sol tremble aussi quand un ogre frappe juste à côté, et
légèrement à chacun de ses propres coups. L'esquive laisse des **images
rémanentes** à la couleur du héros et un nuage de poussière, les pas soulèvent
un peu de poussière, les chiffres de dégâts rebondissent.

**Interface animée** : fond du menu vivant (torches, braises, lueur du cœur
qui bat), cartes et boutons qui entrent en scène, barres de vie avec
**traînée de dégâts** (la partie perdue reste claire un instant), grand
décompte des 10 dernières secondes, écran de fin « Victoire / Défaite ». Si
le système demande de réduire les animations (`prefers-reduced-motion`), les
secousses et les animations sont atténuées.

### Réglages

Le bouton **Réglages** (en haut à droite, disponible partout) ouvre un
panneau, fermé par Échap :

| Réglage | Effet |
|---|---|
| Volume général, Musique, Effets sonores | trois curseurs, appliqués en direct (un son d'essai joue quand on relâche le curseur) |
| Secousses de l'écran | de « aucune » à 150 % : tremblements de caméra et coups de zoom |
| Éclairs plein écran | coupe les flashs lumineux (réveil du boss, incarnation, coups encaissés) |
| Gantelet du Maître à la place du curseur | décoché : curseur classique du système, la main reste fonctionnelle |
| Lueurs | halo lumineux autour des flammes, de la lave, des cristaux et des sorts |
| Rendu cel shading | aplats de lumière et contours encrés |
| Alléger ces effets tout seul si le jeu rame | coupe les effets d'image si le jeu passe sous 22 images par seconde |

Les réglages sont gardés dans le navigateur (`cdd-settings`) ; « Valeurs par
défaut » les remet d'origine. Code : `client/src/settings.ts`.

## Déroulement d'une partie

1. **Salon** : chacun choisit son camp.
2. **Préparation (45 s)** : le Maître dépense son **or** pour poser des gardiens
   et des pièges n'importe où, sauf dans la salle d'entrée. Les héros attendent.
3. **Exploration (5, 10, 15 ou 20 min, 10 par défaut, choisi par le Maître au salon)** : les héros avancent dans le noir (vision limitée).
   La **chambre du cœur est fermée par des grilles** : il faut d'abord trouver
   et actionner les **3 leviers** cachés dans le dédale (voir plus bas).
   Le Maître dépense sa **mana**, qui se recharge de plus en plus vite, pour
   faire surgir des monstres, **jamais dans le champ de vision des héros**.
   Le cœur se défend avec une onde de choc qu'on peut esquiver. À mi-vie, le
   **boss choisi par le Maître** se réveille et protège le cœur jusqu'à sa mort.
   Le Maître gagne des niveaux et des talents, et peut incarner son boss.
4. **Fin** : les héros gagnent si le cœur tombe, sinon c'est le Maître.

Héros : XP et niveaux (PV et dégâts), coffres, potions laissées par les
monstres, réapparition à l'entrée après 6 s en cas de K.O.

## Objets

Les coffres ordinaires contiennent un objet commun (Lame affûtée +5 dégâts,
Cœur de troll +25 PV, Bottes ailées +12 vitesse, potion) ou, une fois sur
quatre, une **arme rare**. Les coffres dorés de la salle au trésor ne
contiennent que des objets rares, dont au moins une **relique légendaire**.
Un ogre abattu laisse parfois un coffre. Les objets rares s'affichent dans le
HUD du héros (icônes générées avec Higgsfield, `client/public/ui/items/`).

| Arme rare (une seule à la fois, +4 dégâts) | Effet |
|---|---|
| **Lame ardente** | enflamme : 7 dégâts/s pendant 3 s |
| **Croc de givre** | ralentit 1,4 s, 15 % de chances de geler (hors boss) |
| **Marteau-tonnerre** | 1 coup sur 4 lance une chaîne d'éclairs (3 cibles, 60 % des dégâts) |
| **Lame sanglante** | rend 10 % des dégâts infligés en PV |

La forge renforce l'effet de l'arme (+50 % par niveau).

| Relique légendaire (cumulables) | Effet |
|---|---|
| **Plume de phénix** | relève le héros sur place à 50 % PV, une fois |
| **Égide** | bloque entièrement un coup toutes les 10 s (bouclier doré visible) |
| **Sablier** | compétence de classe : −25 % de recharge |
| **Lanterne** | vision +30 % ; les Ténèbres ne la réduisent que de 25 % (et le Maître doit faire apparaître ses monstres plus loin) |

Valeurs : `ITEMS`, `WEAPON`, `RELIC`, `LOOT`, `TOMES` dans `shared/constants.ts`.

## Architecture

```
shared/     code commun client + serveur
  constants.ts   TOUT l'équilibrage (PV, dégâts, coûts, durées…)
  dungeon.ts     génération procédurale, collisions, ligne de vue, BFS
  movement.ts    déplacement du héros (même code des deux côtés)
  profile.ts     profil du joueur (versionné), gains d'une partie, reprise plafonnée
server/     Colyseus 0.18 — serveur qui fait autorité
  src/accounts.ts            comptes : mots de passe, sessions, profils, routes /api/account
  src/rooms/DungeonRoom.ts   phases, combat, IA des monstres, pièges, MJ
  src/rooms/schema.ts        état synchronisé
client/     Phaser 3 + Vite
  src/GameScene.ts   rendu, prédiction, contrôles, brouillard, effets
  src/main.ts        menu, salon, HUD (HTML/CSS)
  src/pixelart.ts    sprites pixel art (grilles de caractères) et tuiles du donjon
  src/textures.ts    transforme le pixel art en textures Phaser, dessine la carte
  src/biomes.ts      aspect de chaque lieu : palettes, tuiles, accessoires, eau et lave, fonds en parallaxe
  src/postfx.ts      post-traitement WebGL : lueurs, cel shading, étalonnage, chaleur, aberration
  src/sfx.ts         sons synthétisés (Web Audio) et musique adaptative
  src/hand.ts        main du Maître (gantelet qui remplace le curseur)
  src/menufx.ts      fond animé du menu (torches, braises)
  src/settings.ts    réglages (volumes, secousses, éclairs, curseur), gardés dans le navigateur
  src/profile.ts     profil du joueur : compte (serveur) ou invité (navigateur)
  src/accountui.ts   panneau « Compte » du menu principal
  src/ui-skin.css    habillage de l'interface (images de public/ui/)
tools/bots.ts       test de bout en bout : 4 héros-bots (une classe chacun) contre un MJ-bot
tools/test-boss.ts  test ciblé des trois boss
tools/test-salles.ts test des six salles spéciales
tools/test-objets.ts test des armes rares, reliques, grimoires et ordres au boss
tools/test-maitre.ts test de la progression du Maître et de l'incarnation du boss
tools/test-renommee.ts test de la renommée du Maître entre les parties
tools/test-lieux.ts  test des quatre lieux sur des centaines de donjons (sans serveur)
tools/test-mimique.ts test de la Mimique, de la main vue par les héros, de l'eau et de la lave
```

**Réseau** : le serveur simule tout à 60 Hz et envoie l'état 30 fois par seconde.
Le client **prédit** son propre héros avec le même code que le serveur
(`shared/movement.ts`) et se **réconcilie** à chaque mise à jour. Les
commandes restent nerveuses même avec de la latence, sans permettre la triche.

Tests automatiques (serveur lancé) : `npm run test:bots` (partie complète de
bots) et `npm run test:pieges` (trappe et nécromancien).

Sans serveur, la génération des lieux se vérifie seule (accessibilité, coffres
au sec, même plan d'un lieu à l'autre) :

```bash
npm run test:lieux
```

Les tests des boss et des salles ont besoin de raccourcis réservés aux tests
(mettre le cœur à mi-vie, déplacer ou soigner les héros), activés uniquement
avec la variable `CDD_TEST=1` :

```bash
CDD_TEST=1 npm start
```

puis, dans un autre terminal :

```bash
npm run test:boss
```

```bash
npm run test:salles
```

```bash
npm run test:objets
```

```bash
npm run test:maitre
```

```bash
npm run test:renommee
```

```bash
npm run test:mimique
```

Les bots acceptent aussi le boss, une équipe déjà équipée (arme rare,
relique, grimoire) et un Maître qui incarne son boss, pour comparer
l'équilibrage (le MJ-bot choisit ses talents au hasard) :

```bash
npx tsx tools/bots.ts http://localhost:2567 4 lich equipes
```

```bash
npx tsx tools/bots.ts http://localhost:2567 4 spider incarne
```

(`npm run test:boss -- lich` teste un seul boss : `boss`, `lich` ou `spider`.)

## Pistes pour la suite

La feuille de route complète est dans [ROADMAP.md](ROADMAP.md). Pistes plus anciennes :

- Donjon à étages : enchaîner deux lieux, avec un escalier gardé entre les deux
- Interactions de terrain : le givre du mage gèle l'eau, les flèches enflammées au-dessus de la lave, monstres propres à chaque lieu (rats d'égout, salamandres)
- Renommée côté héros aussi (titres par classe, objet de départ à débloquer)
- Défis du Maître (« gagner sans sorts », « 3 K.O. avec des pièges ») qui rapportent de la renommée
- Ensembles d'objets, marchand entre deux étages
- Liste des parties publiques, comptes et statistiques
- Version Steam via Electron ou Tauri + Steamworks (succès, invitations d'amis)
