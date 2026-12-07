# Discord Wrapped

Plugin Equicord : ton récap Discord de l'année en slides animées, façon story, avec une carte à partager.

## Ce que tu découvres

- **Tes messages** : le total exact depuis le 1er janvier (MP et serveurs), dont combien en MP, ton heure de pointe et ton jour record.
- **Ton rythme** : ton profil (Oiseau de nuit, Lève-tôt, Team aprèm, Créature du soir), un graphique heure par heure, ton jour et ton mois préférés, tes jours actifs et ta plus longue série.
- **Mots signatures & Emojis favoris** : les mots et les emojis que tu utilises le plus.
- **Ton style** : fous rires, questions, messages en MAJUSCULES, liens, fichiers, réponses, pings, longueur moyenne et ton pavé record.
- **Vocal** : ton temps passé en vocal et ton salon favori.
- **Tes salons et MP préférés**
- **Tes serveurs les plus bavards**
- **Ceux avec qui tu parles le plus**
- **Ton Discord en chiffres** : amis, serveurs, nouveaux cette année, ancienneté du compte.
- **Ta carte Wrapped** : une image à enregistrer ou copier en un clic.

## Utilisation

- Tape `/wrapped` dans n'importe quel salon.
- Ou ouvre l'Equicord Toolbox, puis **Discord Wrapped**.

Pour naviguer : clique à droite ou à gauche, ou utilise les flèches du clavier.

## Fonctionnement

- L'analyse démarre toute seule environ 15 secondes après le lancement de Discord. Elle passe par la recherche de Discord, en MP et sur tous tes serveurs.
- La progression s'affiche en direct et les slides se mettent à jour pendant l'analyse.
- Si Discord est fermé en cours de route, l'analyse reprend là où elle s'était arrêtée.
- Une fois l'année analysée, les mises à jour suivantes ne récupèrent que les nouveaux messages et ne prennent que quelques secondes.
- Le temps en vocal est compté à partir de l'installation du plugin.
- Toutes les stats restent en local sur ton PC. Rien n'est envoyé ailleurs.

## Installation

Mets le dossier `discordWrapped` dans `src/userplugins/` de ton Equicord, puis active **DiscordWrapped** dans les plugins.

## Fichiers

```
discordWrapped/
├── index.tsx
├── scan.ts
├── stats.ts
├── WrappedModal.tsx
├── card.ts
└── style.css
```
