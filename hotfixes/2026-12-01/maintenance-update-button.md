# Maintenance du bouton de mise à jour — 1 décembre 2026

Base locale requise : server.js SHA256 231e3705523728e5264add4fb1b4875f542a4c8922a86987043a3fb0763d903d (V4).
Sortie : 5236047af09145fbff677f22edf22bcfa61f78c35cce72e8b94e4633f33c0b97.
ZIP construit et vérifié : 457825f2daf19af626cff17afeaeeb06f555951cd83d0725d7ddfaaac692aac0.

Modifications ciblées :
- retirer le retour anticipé lorsque ni le bouton ni le panneau administration n'existent ;
- insérer le panneau dans administration, sinon main, sinon body ;
- actualiser après le statut "mise a jour terminee" même si package.json n'a pas changé ;
- conserver le comportement d'erreur et de correctif déjà installé.
Le paquet ne modifie que server.js. Le manifeste contrôle les empreintes avant/après.
Les contrôles Node.js du serveur et du script injecté ont réussi.
Aucune fusion vers main, aucun effacement de sauvegarde.
La publication comme asset de GitHub Release reste nécessaire ; le connecteur ne permet pas cette écriture. Le programme Windows et le parcours iPhone doivent encore être validés en conditions réelles.
