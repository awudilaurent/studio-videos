# Studio

Application web installable (PWA) pour piloter trois chaînes vidéo automatiques depuis un téléphone ou un PC :

- **Tech en 60** : choisir les infos du jour (titres RSS), relire et corriger le script, lancer la fabrication sur GitHub Actions, regarder, télécharger ou partager la vidéo ;
- **Coup d’Envoi** : chaîne de foot (dépôt public), liste des vidéos publiées ;
- **Verset du jour** : voir l'état de la publication quotidienne, relancer, télécharger.

L'app ne contient aucune donnée ni aucun secret. Elle parle directement à l'API GitHub avec une clé personnelle (fine-grained token), que chaque utilisateur colle dans ⚙ Réglages et qui reste dans son navigateur.

Ce sont des fichiers statiques (HTML, CSS, JavaScript sans étape de build), servis par GitHub Pages.
