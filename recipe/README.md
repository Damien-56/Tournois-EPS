# Poule partagée • branche de recette locale

Ce répertoire est autonome par rapport au déploiement habituel. Seule la compilation de recette ajoute le panneau au point d’entrée index.html. Elle désactive l’enregistrement des service workers. Ne pas publier sa sortie. Utiliser exclusivement des profils de test vides, des origines distinctes et des données fictives.

Depuis la racine du dépôt, avec Node 24 et les dépendances déjà disponibles :

    node recipe/build.cjs <chemin-Communication-EPS> <chemin-node_modules-Tournois> <dossier-de-sortie-développé-à-part>

Choisir un dossier vide dédié hors dépôt. Servir les fichiers sur une origine locale distincte par application. Dans ce lot, le script replay.mjs du dossier commun lance le contrôle Playwright en utilisant les fichiers compilés. Le serveur de test ne contacte pas GitHub Pages.

## Utilisation

1. Dans Tennis de table, créer une seule poule par matchs, complète. Corriger via « Corriger le score » avant partage. Ne pas retirer puis ressaisir un match pour corriger son score.
2. Dans « Recette · Poule partagée », confirmer les identifiants locaux fictifs. Un joueur reste identifié par son identifiant, affiché sous forme J1, J2, etc. Les noms, évaluations et acquisitions ne sont pas copiés. La confirmation ne constitue pas un annuaire de correspondances.
3. Exporter une révision ou un historique, puis ouvrir ce fichier dans le panneau de l’autre application. La révision est une enveloppe centrale, l’historique un tableau JSON d’enveloppes originales à rejouer. La sauvegarde ordinaire reste séparée. Aucun relais automatique ni accusé distant. Déposé signifie écrit dans un fichier après fermeture réussie du flux, pas lu par l’autre application.
4. Après partage, corriger et clôturer dans le panneau. Réimporter les révisions en retour. Pour TT, « Reporter dans le brouillon TT » exige un brouillon de même identifiant et les mêmes matchs et joueurs. L’enregistrement pédagogique local reste une action distincte. La projection Tournois reste isolée de ses classes et séances ordinaires.
5. En cas de révision manquante, réimporter les prérequis ou l’historique. Pour deux corrections concurrentes, comparer les scores et choisir un instantané complet sur un seul appareil, puis le transmettre. Une clôture accepte la transition explicite à brouillon du journal de recette. Une suppression est terminale.

## Limites

Une seule poule détaillée avec classement aux victoires puis différence de points. La copie locale de pool.js est identique dans les deux branches. Les contrôles de contrat et la sérialisation viennent directement de Communication EPS. Les journaux par origine sont conservés dans localStorage, distincts du stockage métier. Utiliser un onglet par application. Pas de garantie transactionnelle entre deux onglets ou entre la rencontre partagée et les données pédagogiques. Effacer le profil supprime cet historique. La conservation longue durée, le transfert de classe, la correspondance avec des élèves réels et l’intégration du relais restent hors de ce lot.
