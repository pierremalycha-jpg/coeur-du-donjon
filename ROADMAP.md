# Cœur du Donjon — Roadmap

*Établie le 9 décembre 2026, à partir de l'état du jeu après la PR 41 (parcours en étoile, clés et nef du cœur).*

## Où en est le jeu

Le cœur du jeu est solide : une partie asymétrique complète (héros en vue FPS, Maître vu de dessus),
4 classes, 3 boss, 4 lieux, 2 doctrines, un grimoire, un butin à la Diablo, un mode solo pour le Maître
contre des héros-bots, des statistiques de fin de partie et une direction artistique affirmée.

Une **progression d'une partie à l'autre existe déjà en germe** :

| Camp | Ce qui existe | Limites |
|---|---|---|
| Maître | Renommée sur 7 rangs : titres, talents de départ (0 à 2 emplacements) | Elle s'arrête vite (rang max à 2 000, soit environ 15 parties) ; rien à débloquer ensuite |
| Héros | Renommée sur 5 titres : plus de légendaires dans la réserve | Un seul profil pour les 4 classes ; aucune récompense visible au-delà du titre |
| Les deux | Gardée dans `localStorage` | Perdue si on vide le navigateur ; différente sur chaque appareil ; on peut la modifier à la main |

**Ce qui manque surtout pour faire « vrai jeu »** : un but au-delà de la partie, un lieu entre les parties,
un univers qui explique pourquoi on est là, un moyen de jouer les héros seul, et assez de variété pour que la 20e partie
ne ressemble pas à la 5e.

## Principe directeur : progresser en options, pas en puissance

Dans un jeu en face à face, un joueur ancien ne doit pas écraser un débutant à cause de ses déblocages.
Le jeu suit déjà cette règle (« aucune puissance brute » pour la renommée des héros). On la garde partout :

- **On débloque des choix** (une compétence alternative, un boss, une doctrine, un légendaire dans la réserve), jamais des +10 % permanents.
- **On débloque de quoi se montrer** (titres, apparences, cadres, bannières, effets de mort).
- **On débloque de la connaissance** (codex, bestiaire, histoire du donjon).
- Le **handicap du Maître** existant reste le correctif d'équilibre entre niveaux de joueurs.

---

## Phase 1 — Fondations de la progression *(prérequis, court)*

Sans elles, tout ce qui suit repose sur du sable.

| # | Chantier | Pourquoi | Effort |
|---|---|---|---|
| 1.1 | **Profil unique du joueur** : un seul fichier de profil (Maître + héros + collection + réglages), versionné pour migrer les anciennes données | Aujourd'hui, deux clés séparées sans version ; chaque nouveauté en ajouterait une | S |
| 1.2 | **Sauvegarde durable** : profil enregistré côté serveur sous un identifiant de joueur aléatoire, avec un **code de récupération** à copier (pas encore de vrai compte) | Ne plus perdre sa progression ; la retrouver sur un autre PC ; le serveur calcule les gains, le client ne peut plus les gonfler | M |
| 1.3 | **Écran de fin qui récompense** : barres de progression qui se remplissent, déblocages annoncés un par un, « prochain déblocage dans X » | C'est l'écran qui donne envie de relancer une partie | S |
| 1.4 | **Remettre le README à jour** (vue FPS, solo, codex, champions, repaires, invasion, clés…) | Il décrit encore plusieurs systèmes retirés le 07/12 | S |

## Phase 2 — Progression hors partie *(ton souhait, cœur de la roadmap)*

### 2.1 Le Refuge : un lieu entre les parties

Un écran-hub, en pixel art dans le style « Nuit de Velours », qui remplace le simple menu :
**le camp des héros à l'entrée du donjon** d'un côté, **le trône du Maître** de l'autre. On y voit sa
progression, on y dépense ce qu'on a gagné, on y lance une partie. Chaque déblocage change quelque chose
de visible dans le décor (une bannière, un trophée de boss vaincu, un monstre de plus dans la salle du trône).

Effort : M (écran + art PixelLab), mais c'est ce qui rend la progression tangible.

### 2.2 Maîtrise de classe (héros)

Remplace le profil héros unique : **chaque classe a sa propre maîtrise** (niveaux 1 à 20), gagnée en la jouant.

| Paliers | Récompense (exemple Guerrier) |
|---|---|
| Niveaux 2, 5, 9, 14 | **Compétence alternative** à choisir au salon : Tourbillon *ou* Charge au bouclier *ou* Cri provocateur |
| Niveaux 3, 7, 12 | **Passif alternatif** (ex. « Peau de fer » de départ *ou* « Riposte ») |
| Niveaux 4, 8, 11, 16, 20 | Apparences d'arme en vue FPS, couleurs d'armure, titre de classe (« Briseur de crânes ») |
| Niveaux 6, 10, 15 | Un **légendaire propre à la classe** rejoint la réserve (les modèles existent déjà depuis la PR des armes par classe) |

Les alternatives sont des **choix de style, pas des améliorations** : elles se valent et se testent avec les bots existants.

### 2.3 L'Arbre des Ténèbres (Maître)

Prolonge la renommée actuelle au lieu de la remplacer. Au-delà des talents de départ :

- **Boss à débloquer** : on commence avec le Gardien ; la Liche et la Reine araignée se gagnent (puis les futurs boss).
- **Doctrines à débloquer** : Nécromant et Seigneur de guerre, puis de nouvelles (voir Phase 4).
- **Variantes de monstres et de pièges** : squelette porte-bouclier, archer à flèches de feu, piège à lames tournantes… échangeables avec la version de base, même coût.
- **Apparence du gantelet, du trône et de la salle du cœur**.

### 2.4 Monnaie unique et lisible : les Éclats du cœur

Une seule monnaie gagnée par partie, quel que soit le camp (plus en victoire, un peu même en défaite,
bonus pour la première partie du jour). Elle sert au Refuge à **choisir l'ordre** de ses déblocages
(sans elle, tout se débloque dans un ordre imposé). La renommée reste la mesure de prestige ; les Éclats servent à acheter.

### 2.5 Contrats et défis

Ce qui donne un **but à la prochaine partie**, en plus d'un but à long terme :

- **3 contrats quotidiens** par camp : « Actionne 3 leviers avec l'Archère », « Mets 2 héros K.O. avec la Mimique », « Gagne dans les Égouts ».
- **Défis du Maître** (déjà dans les pistes) : « Gagner sans pouvoir du grimoire », « 3 K.O. par des pièges ».
- **Hauts faits** (succès) : environ 50, certains cachés ; ils deviendront les succès Steam (Phase 5).

### 2.6 Collection : codex et bestiaire

Le codex des pouvoirs existe déjà. On l'étend en **livre à remplir** : chaque monstre vaincu, objet
trouvé, boss abattu, lieu visité ajoute une page, avec un fragment d'histoire (voir 3.1).
Remplir le livre est un but en soi pour les joueurs collectionneurs, sans toucher à l'équilibre.

## Phase 3 — Cohérence et crédibilité *(ce qui fait « vrai jeu »)*

| # | Chantier | Ce que ça apporte | Effort |
|---|---|---|---|
| 3.1 | **Un univers** : qui est le Maître, qu'est-ce que le Cœur, pourquoi des héros y descendent. Une page de prologue, des fragments dans le codex, des répliques du Maître et des héros (texte ou voix), des noms de lieux reliés entre eux | Aujourd'hui, les systèmes sont riches mais rien ne les relie. Une histoire de 2 pages suffit à tout rendre cohérent | S (écriture) + M (intégration) |
| 3.2 | **Héros en solo contre un Maître IA** | Le mode solo n'existe que côté Maître. Un joueur seul ne peut pas découvrir la moitié du jeu. Le MJ-bot de `tools/bots.ts` est une base | L |
| 3.3 | **Tutoriels jouables**, un par camp (5 minutes, guidés) | Un jeu asymétrique perd ses joueurs à la première partie s'ils ne comprennent pas l'autre camp | M |
| 3.4 | **Menu principal complet** : Refuge, Jouer, Collection, Réglages, Crédits, Quitter ; reprise après plantage | Les attentes de base d'un jeu PC | S |
| 3.5 | **Réglages attendus** : touches reconfigurables, sensibilité de la souris, inversion de l'axe Y, daltonisme, langue (français + anglais) | Indispensable pour Steam ; l'anglais multiplie le public | M |
| 3.6 | **Équilibrage par les données** : taux de victoire par classe, boss, lieu et durée, à partir du journal des parties déjà en place | Pour régler à partir des parties réelles | S |
| 3.7 | **Unité visuelle** entre la vue FPS 3D et la vue du Maître (mêmes couleurs de lieux, mêmes silhouettes, mêmes icônes) | Les deux camps doivent sentir qu'ils sont dans le même donjon | M |

## Phase 4 — Densité de contenu *(rejouabilité)*

| # | Chantier | Effort |
|---|---|---|
| 4.1 | **Modificateurs de partie** (« Lune de sang » : monstres plus rapides ; « Donjon inondé » : plus d'eau ; « Avarice » : coffres doublés mais mimiques gratuites). Un au hasard ou choisi au salon, avec un bonus de récompense. C'est le moyen le moins cher de varier les parties | S–M |
| 4.2 | **Monstres propres à chaque lieu** (rats d'égout, salamandres de la Fournaise, chauves-souris des Cavernes) et **interactions de terrain** (le givre gèle l'eau, le feu au-dessus de la lave) | M |
| 4.3 | **Une 5e classe** (Voleuse ou Assassin : désamorce les pièges, repère les mimiques) : elle répond directement aux outils du Maître | L |
| 4.4 | **Une 3e doctrine et un 4e boss** (ex. doctrine « Architecte » axée sur les pièges ; boss « Golem du cœur » qui fusionne avec la salle) | M chacun |
| 4.5 | **Donjon à étages** : deux lieux enchaînés, escalier gardé, marchand entre les deux | L |
| 4.6 | **Ensembles d'objets** (2 ou 3 pièces) | S–M |
| 4.7 | **Mode Expédition** : 3 donjons d'affilée avec la même équipe, l'équipement est conservé, le Maître garde ses niveaux. Une partie longue, roguelite, pour les soirées entre amis | L |

## Phase 5 — Plateforme et communauté *(long terme)*

- **Comptes** (prolonge la sauvegarde de la Phase 1.2), **liste des parties publiques**, matchmaking simple.
- **Saisons** de 2 à 3 mois : classement de renommée, récompenses d'apparence de saison, un modificateur ou un boss mis en avant.
- **Version Steam** (Electron existe déjà) : Steamworks pour les succès (repris de 2.5), invitations d'amis, cloud de sauvegarde.
- **Rediffusion des parties** à partir du journal des parties ; mode spectateur.
- **Discord** et page du jeu.

---

## Ordre conseillé

```
Phase 1 (fondations) ──► 2.1 Refuge + 2.2 Maîtrise de classe + 2.3 Arbre des Ténèbres
                         └─► 2.5 Contrats ─► 2.6 Collection
        en parallèle : 3.1 Univers (écriture) ─► 3.3 Tutoriels ─► 3.2 Héros vs Maître IA
                         └─► 4.1 Modificateurs ─► reste de la Phase 4 ─► Phase 5
```

**Premier jalon (« Le Refuge »)** : 1.1 + 1.2 + 1.3 + 2.1 + 2.2 + 2.3.
À la fin, chaque partie fait avancer quelque chose de visible dans les deux camps.

**Deuxième jalon (« Le Récit »)** : 3.1 + 2.5 + 2.6 + 3.3 + 4.1.
Le jeu a un univers, un but quotidien et des parties qui varient.

**Troisième jalon (« Seul dans le noir »)** : 3.2 + 3.5 + 3.4.
Le jeu se découvre seul, dans une autre langue, avec un menu complet : il est prêt pour un public plus large.

## Décisions (9 décembre 2026)

| Question | Décision | Conséquence dans la roadmap |
|---|---|---|
| Sauvegarde | **De vrais comptes** (nom de joueur + mot de passe) | 1.2 crée les comptes côté serveur ; le serveur calcule et crédite les gains. Jouer sans compte reste possible (progression gardée dans le navigateur, reprise à la création du compte) |
| Rythme | **40 à 60 h, une centaine de parties ou plus** pour l'essentiel | Les paliers de 2.2 et 2.3 sont calés sur environ 100 parties par camp (la renommée actuelle plafonne vers 15 parties) |
| Boss | **À débloquer** : le Gardien au départ, la Liche et la Reine se gagnent | 2.3 |
| Ton | **Sombre avec une pointe d'humour**, dans l'esprit des jeux de gestion de méchant des années 90 : un Maître qui commente, des monstres qui râlent, des blagues et des **secrets cachés** | 3.1, et une nouvelle ligne 3.8 ci-dessous |

### 3.8 Humour et secrets *(ajouté suite aux décisions)*

- **Un conseiller du Maître** (un diablotin sarcastique) qui commente la partie : « Encore un héros qui ouvre un coffre sans regarder. Je les adore. »
- **Des répliques des héros** à la mort, à la découverte d'une mimique, à l'ouverture d'un coffre vide.
- **Des monstres qui ont une vie** : un squelette qui cherche son os, un ogre qui fait la sieste en préparation, des syndicats de gobelins qui réclament une pause.
- **Des secrets cachés** : une salle introuvable, un code au menu, un poulet à frapper 50 fois, des répliques rares (1 sur 100), un hommage au studio La Brochette.
- **Des hauts faits drôles** (« Mordu : ouvrir 10 mimiques », « Ménage de printemps : finir une partie sans poser de monstre »).

## Avancement

- [x] 1.1 Profil unifié et versionné (`shared/profile.ts`)
- [x] 1.2 Comptes côté serveur, gains calculés et crédités par le serveur
- [x] 1.3 Écran de fin : reste à gagner avant le prochain titre, maîtrise de la classe jouée, rappel aux invités
- [ ] 1.4 README : comptes et roadmap documentés ; réécriture des sections d'avant le 07/12 encore à faire
- [ ] 1.5 **Serveur de comptes central** (nouveau, découle du choix des vrais comptes) : aujourd'hui, les comptes
  sont gardés par le serveur qui sert le jeu. Pour qu'un compte suive le joueur quand un ami héberge la partie sur son PC,
  il faut un serveur permanent avec un stockage durable (Render payant avec disque, petit VPS, ou base de données),
  et que les parties hébergées lui envoient les résultats. À décider : où l'héberger, et à quel coût.
  *Reporté le 09/12 : on reste sur une sauvegarde locale (navigateur, ou fichier du serveur qui héberge).*

**Phase 2 (9 décembre 2026)**

- [x] 2.1 Le Refuge : écran du menu principal (Arbre des Ténèbres, Maîtrises, Contrats, Hauts faits), avec Grinche, comptable du donjon
- [x] 2.1 bis Le village (menu principal en vue du dessus, partagé entre joueurs) et l'antre du Maître sous le puits : PNJ et dialogues, parties publiques, décor qui suit la progression (bannières, statues des boss, braseros, or), jour et nuit
- [x] 2.2 Maîtrise de classe : niveaux 1 à 20 (≈ 25 parties par classe), titres de classe, Éclats par niveau, affichée au salon
- [ ] 2.2 bis Compétences et passifs alternatifs aux paliers de maîtrise (nouveau code de combat et animations par classe)
- [x] 2.3 Arbre des Ténèbres : Liche, Reine araignée, Seigneur de guerre, Marquer une proie, Sabotage, Ténèbres ; 12 rangs de Maître ; verrous vérifiés par le serveur
- [ ] 2.3 bis Variantes de monstres et de pièges, apparences du gantelet et du trône
- [x] 2.4 Éclats du cœur
- [x] 2.5 Contrats du jour (3 par camp) et 22 hauts faits
- [ ] 2.6 Collection (codex à remplir, bestiaire) : il faut d'abord compter les monstres vaincus par sorte
- **À surveiller** : la simulation de 200 parties laisse environ 6 400 Éclats inutilisés à la fin. L'arbre attend
  de nouveaux nœuds (2.2 bis, 2.3 bis, Phase 4) pour donner de la valeur aux Éclats sur la durée.