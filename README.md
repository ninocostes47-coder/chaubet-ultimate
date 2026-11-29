# Chaubet Ultimate — première version jouable

## Lancer sur Mac
1. Installer Python 3 si nécessaire.
2. Ouvrir Terminal et se placer dans ce dossier : `cd chemin/vers/chaubet-ultimate`
3. Créer l'environnement : `python3 -m venv .venv`
4. L'activer : `source .venv/bin/activate`
5. Installer : `pip install -r requirements.txt`
6. Lancer : `python app.py`
7. Ouvrir http://127.0.0.1:5000 dans le navigateur.

Les comptes, inventaires et horaires de recharge sont enregistrés dans `chaubet.db` (SQLite). Chaque compte commence avec zéro booster. Un booster est crédité toutes les 3 heures, avec un maximum de 5 en réserve. Chaque ouverture donne cinq cartes et les doublons sont conservés.

## Ajouter des cartes plus tard
Déposer le nouveau visuel dans `static/cards/`, puis ajouter une ligne dans `DATA` au début de `app.py` : `(pseudo, note_globale, poste, 'nom_du_fichier.jpg')`. Pour une version publique, prévoir une interface d'administration et migrer les données vers une base hébergée.

## Important avant mise en ligne
Cette version est un prototype fonctionnel local. Le secret de session doit être remplacé par une valeur aléatoire forte via `SECRET_KEY`. Prévoir HTTPS, sauvegardes et hébergement avec stockage persistant avant d'ouvrir le site à tous les joueurs. Le site n'est pas encore publié sur Internet.
