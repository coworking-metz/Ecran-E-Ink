# Écran e-ink (dashboard)

Dashboard d'administration d'un écran e-ink du Poulailler : on y compose des slides, qui défilent dans la playlist d'un écran.

## Language

**Slide**:
Une composition affichable sur l'écran, faite de calques sur un fond. Le code et l'API l'appellent `creation`.
_Avoid_: création (dans l'interface), image

**Template**:
Un slide modèle, avec un formulaire de champs à remplir, dont on tire des copies.
_Avoid_: gabarit, modèle

**Calque**:
Un élément d'un slide : texte, image, forme ou QR code.
_Avoid_: layer (dans l'interface), composant, élément

**Asset**:
Une image de la bibliothèque (visuel de la charte ou image importée) utilisable dans un calque image.
_Avoid_: média, visuel

## Génération par consignes

**Consignes**:
Le texte libre où l'administrateur décrit le slide qu'il veut obtenir.
_Avoid_: prompt, requête

**Génération par consignes**:
Création d'un nouveau slide à partir des consignes : Marie-Poule choisit de remplir un template ou de composer un slide libre. Le slide produit est inactif et ouvert dans l'éditeur pour relecture.
_Avoid_: mode IA, génération IA

**Marie-Poule**:
L'IA du coworking, interrogée par eink pour rédiger le contenu et la structure d'un slide.
_Avoid_: ChatGPT, le modèle, l'IA (dans l'interface)

**Slide libre**:
Slide composé de toutes pièces par la génération, quand aucun template ne convient.
_Avoid_: slide scratch
