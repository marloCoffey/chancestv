# Dépôt manuel de règlements

Pour les chaînes dont le site bloque le robot (M6), ou pour tout règlement trouvé à la main.

1. Enregistrez le PDF du règlement dans ce dossier (le nom n'a pas d'importance).
2. Facultatif mais conseillé : créez à côté un fichier texte du même nom avec l'extension `.url`
   contenant l'adresse d'origine du PDF (ex. `roue-fortune.pdf` + `roue-fortune.url`).
   C'est le lien « règlement officiel » affiché sur le site. Sans lui, le site renvoie
   vers la page des règlements de la chaîne.
3. Dans GitHub Desktop : commit puis Push.

À son prochain passage, le robot lit le PDF, publie la fiche (ou ouvre une Pull request « Sessions à relire »)
et retire le PDF de ce dossier. Un PDF déjà lu est simplement retiré.
