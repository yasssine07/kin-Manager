# Rapport d’audit et de tests — KinéManager

**Date :** 21 décembre 2026  
**Périmètre :** application web Next.js, API NestJS, PostgreSQL/Prisma, contrôles d’accès et parcours principaux.  
**Conclusion :** le modèle retenu est un déploiement et une base isolés par cabinet. Les builds, migrations et contrôles ciblés passent, mais les preuves ne suffisent pas à autoriser des données médicales réelles : la validation fonctionnelle reste partielle et les protections opérationnelles des médias, sauvegardes et comptes doivent encore progresser.

## Résultats exécutés

| Contrôle | Résultat |
|---|---|
| Tests automatisés API | Réussi après durcissement : 9 suites, 37 tests unitaires |
| Build API et web de production | Réussi |
| TypeScript API et web | Réussi |
| Validation du schéma Prisma | Réussi |
| État des migrations locales | Réussi : 9 migrations présentes et appliquées, aucune en attente |
| Smoke test API authentifié | Réussi : 18 routes de lecture ont répondu 200 |
| Contrôle sans authentification | Réussi : `/api/users` répond 401 |
| Déconnexion | Réussi : endpoint de logout répond 200; révocation confirmée par revue du code |
| Audit des dépendances npm | Non exécuté : le registre npm n’a pas répondu à la requête d’audit |
| Configuration Docker Compose | Réussie avec des valeurs temporaires de contrôle; l’environnement local doit encore renseigner ses secrets obligatoires |
| Parcours de session en HTTP | Réussi : cookie `HttpOnly`, `/auth/me` 200, logout, puis `/auth/me` 401 |
| Entrée financière invalide | Réussi : dépense négative rejetée en 400 avant écriture |
| En-têtes web/API | Réussi : CSP, `nosniff` et `Cache-Control: private, no-store` confirmés sur une réponse HTTP |

Le smoke test a appelé `/auth/me`, `/roles`, `/permissions`, `/users`, `/patients`, `/patients/duplicates`, `/staff`, `/therapists`, `/therapists/manage`, `/appointments`, `/treatments`, `/payments`, `/invoices`, `/expenses`, `/insurance/claims`, `/insurance/companies`, `/dashboard` et `/reports/financial.csv`. Il n’a pas créé ni modifié de dossiers métier.

## Base de données et relations

- PostgreSQL local répond et le schéma Prisma est synchronisé avec la base.
- La base contient **23 tables, 31 clés étrangères et 2 contraintes d’exclusion**.
- Les relations patient, kiné, rendez-vous, plan de traitement, séances, factures/paiements, assurance, documents, suivi clinique et audit sont représentées par des clés étrangères.
- Les deux contraintes d’exclusion protègent contre les créneaux qui se chevauchent pour un même patient ou un même kiné. Elles protègent aussi contre les écritures concurrentes au niveau PostgreSQL.
- Les migrations récentes pour `checkedInAt`, les photos et le suivi avant/après sont appliquées.
- La migration d’intégrité ajoute 9 contraintes PostgreSQL sur les montants, remboursements, douleur, séances prescrites et plages de rendez-vous; les 9 contraintes sont confirmées dans `pg_constraint`.
- La migration du limiteur partagé ajoute une table PostgreSQL de compteurs par fenêtre. Sa clé est HMACée et les compteurs sont atomiques entre instances API.
- Test PostgreSQL réel avec 5 appels concurrents sur une même fenêtre : 2 autorisés, 3 refusés; le compteur temporaire a été supprimé après le test.
- Test transactionnel PostgreSQL : une seconde réservation chevauchante sur le même kiné a été refusée par la contrainte d’exclusion; les fixtures temporaires ont été annulées. Un test API confirme la traduction de `23P01` en HTTP 409.
- Le contrôle préalable a trouvé un rendez-vous `SCHEDULED` de 55 minutes, hors règle API par tranches de 15 minutes. Aucune donnée de rendez-vous n’a été modifiée pendant cet audit.
- Test direct PostgreSQL : un INSERT d’une dépense négative a été refusé par la contrainte `CHECK` (`23514`); aucune ligne n’a été créée.

## État fonctionnel observé

| Module | Vérifié | Limites de couverture |
|---|---|---|
| Patients | Liste, recherche, dossier, création/modification présentes dans l’interface et l’API | Pas de tests automatisés de création, édition, archivage, doublons, droits ou médias |
| Kinésithérapeutes | Liste et gestion, planning, photo, endpoints accessibles | Pas de scénario testé de création/édition, upload ni permission refusée |
| Rendez-vous | Agenda et routes accessibles; règles de durée et de chevauchement unit-testées; contraintes SQL présentes | Pas de test API/base de données des collisions, annulation, check-in ou concurrence |
| Présences et soins | Parcours d’arrivée et suivi clinique avant/après présents | Uploads photo/vidéo, lecture protégée et rôles non testés en intégration |
| Finance | Paiements, factures, dépenses et export financier accessibles | Pas de tests de rapprochement des totaux, paiements simultanés ou validation de montants |
| Assurance | Compagnies et demandes accessibles | Pas de tests de transitions de statut ni de valeurs financières |
| Utilisateurs et permissions | RBAC API présent; l’écran Utilisateurs permet de choisir pour chaque permission l’héritage du rôle, l’autorisation ou le refus; audit consultable en lecture seule et limité à 200 lignes; tests API sur les données et mises à jour de permissions et la lecture d’audit | Aucun parcours navigateur automatisé ni test complet par profil de rôle |
| Rapports | Tableau de bord et export CSV financier accessibles | Pas de rapports PDF/Excel ni de rapports métier détaillés |

## Sécurité — constats et priorités

### Améliorations implémentées dans cette passe

- Le login utilise désormais un cookie de session `HttpOnly`, `SameSite=Lax`, `Secure` en production, avec contrôle de l’origine pour les requêtes mutatives authentifiées par cookie. Le navigateur ne conserve plus de JWT dans `localStorage`.
- Limitation de connexion à 10 tentatives par minute et par IP, avec compteurs PostgreSQL atomiques partagés entre les instances d’un même déploiement; seules des clés HMAC sont stockées.
- En-têtes API et web renforcés : CSP, `nosniff`, anti-framing, referrer policy et permissions navigateur.
- La documentation Swagger reste disponible en développement et n’est plus exposée lorsque l’API tourne en production.
- Les valeurs de secrets/connexion dans `.env.example` sont désormais vides; Compose exige les secrets de base, JWT et administrateur au lieu d’utiliser des valeurs connues. Le seed refuse un mot de passe administrateur absent ou trop court.
- Les conteneurs API et web s’exécutent sous l’utilisateur non privilégié `node`; PostgreSQL est lié à localhost côté hôte.
- Validation des montants positifs à deux décimales, références patient/facture, dates, dépenses, demandes d’assurance et transitions de statut. Les paiements d’une facture sont vérifiés en transaction sérialisable pour empêcher le dépassement concurrent du solde.
- Le chargement `.env` fonctionne également depuis les commandes de workspace locales.
- La suite couvre maintenant les règles horaires, limites de login, contrôles JWT/CSRF/RBAC, configuration d’origine HTTPS, disponibilité DB, chiffrement média, validations financières, signatures de médias, formes de corps HTTP, validations de parcours, permissions utilisateur, lecture d’audit bornée et pagination; 37 tests unitaires passent. Un test HTTP a confirmé le cookie et la révocation de session.

### À traiter avant une mise en production

1. **Fichiers médicaux stockés localement.** Les nouveaux uploads utilisent AES-256-GCM si `MEDIA_ENCRYPTION_KEY` est configurée (obligatoire en production); aucun antivirus ni décodage complet n’est réalisé. Les fichiers existants restent en clair jusqu’à la migration explicite; quotas, chiffrement des sauvegardes et politique de conservation restent à traiter.
2. **CSP avec `unsafe-inline`.** Next.js utilise des scripts intégrés à l’hydratation; la politique réduit les sources externes mais ne bloque pas toutes les injections inline. Une CSP avec nonce dynamique reste préférable.
3. **Durcissement des comptes existants.** Le seed n’écrase pas le mot de passe d’un administrateur déjà créé. La rotation des comptes déjà provisionnés reste une opération explicite.

### À renforcer

- Ajouter Helmet, une CSP testée avec Next.js, `X-Content-Type-Options: nosniff`, politique de cache stricte et limites de requête.
- Ajouter une suite de tests RBAC avec au moins administrateur, réceptionniste et kiné; tester les tentatives d’accès direct aux dossiers, documents et médias.
- Journaliser les changements sensibles avec l’auteur, l’entité, l’ancienne et la nouvelle valeur, tout en évitant les données cliniques dans les logs.
- Contrôler les sessions actives, permettre leur révocation et fixer une politique de durée/renouvellement documentée.
- Chiffrer les sauvegardes et les fichiers médicaux, tester les restaurations, et définir rétention/suppression.
- Vérifier le contenu des médias, fixer des quotas par patient et nettoyer les fichiers orphelins après remplacement ou erreur de base.
- Faire tourner `npm audit` dans un environnement autorisé au réseau avant chaque livraison; le contrôle de cette session a échoué faute d’accès au registre.

## Couverture manquante

La suite contient maintenant **37 tests unitaires** sur les règles de rendez-vous, le limiteur PostgreSQL, les contrôles JWT/CSRF/RBAC, l’origine de production, la disponibilité base, le chiffrement/signature des fichiers, les validations financières, les doubles check-in, les corps HTTP, les contraintes des plans/séances, les permissions utilisateur, la lecture d’audit bornée et la pagination. Il manque toujours une base PostgreSQL jetable pour les tests API complets, les migrations depuis une base vierge, les parcours navigateur et les uploads HTTP. Ajouter en priorité :

1. Tests d’intégration API avec PostgreSQL temporaire : CRUD patient/kiné/rendez-vous, paiements, factures, assurance et uploads.
2. Tests d’autorisation négatifs : chaque rôle tente les routes interdites, y compris les URLs de documents, photos et vidéos.
3. Tests de concurrence : deux créations de rendez-vous simultanées pour le même kiné/patient; une seule doit réussir.
4. Tests de régression métier : présence d’un patient déjà planifié, annulation, check-in, fin de séance et décompte des factures.
5. Tests end-to-end navigateur sur création d’un patient, photo, rendez-vous, suivi avant/après et vues par rôle.
6. Migration smoke test depuis une base vide et depuis une copie de la version précédente.

## Avis final

Le socle technique et les relations de base sont cohérents, et les vérifications exécutées passent. La validation fonctionnelle complète reste **partielle** : aucun scénario CRUD complet ni parcours navigateur n’a été exercé; seuls des probes de contraintes ont été exécutés dans des transactions annulées. La plateforme ne doit pas encore être considérée comme production-ready pour des dossiers médicaux sans compléter les contrôles de sécurité, les tests d’autorisation et les sauvegardes/restaurations chiffrées.

## Complément de vérification du 21 décembre 2026

- Après les derniers correctifs, `npm test -- --runInBand` passe avec **9 suites et 37 tests**; le lint TypeScript API/web passe également.
- Les principaux endpoints de collection acceptent `page` et `limit`; la taille est validée et plafonnée à 100, la réponse paginée indique `hasMore`, et le tri ajoute l’identifiant comme clé stable. L’ancienne forme tableau reste disponible sans paramètres pour les clients existants, avec une limite serveur.
- Les écrans Patients, Kinésithérapeutes, Utilisateurs et Audit proposent la navigation précédente/suivante; les filtres patients/kiné ramènent à la première page.
- Le build de production API et web passe; `prisma validate` et `prisma migrate status` passent avec 9 migrations appliquées.
- Les uploads PDF, JPEG, PNG, WEBP, MP4, WEBM et MOV vérifient maintenant la signature du contenu en plus du MIME déclaré. Les nouveaux fichiers sont chiffrés en AES-256-GCM quand une clé valide est configurée. Les tests couvrent signatures, déchiffrement et détection d’altération.
- Cette vérification de signature n’effectue ni antivirus, ni décodage complet, ni limite de quota. Le stockage local doit encore évoluer vers un stockage objet privé, avec une politique de conservation et des sauvegardes chiffrées.
- Les fichiers uploadés avant ce changement restent lisibles en clair; la commande `media:encrypt` permet de les chiffrer après sauvegarde du volume.
- Si l’enregistrement d’un document/photo/suivi échoue après l’écriture locale, le nouveau fichier est supprimé; lors d’un remplacement photo réussi, l’ancienne photo est nettoyée après mise à jour de la référence.
- Test isolé de migration média sur un faux fichier temporaire : une exécution l’a chiffré, la seconde l’a reconnu comme déjà chiffré; le dossier temporaire a été supprimé.
- La présence est liée à un rendez-vous existant du jour et reprend son kinésithérapeute; aucun rendez-vous de présence sans réservation n’est créé. Le second check-in est rejeté, y compris lors de deux requêtes concurrentes.
- L’API renvoie maintenant `private, no-store` pour les réponses; un appel HTTP réel à `/api/auth/me` a confirmé l’en-tête et `nosniff`.
- Smoke test avec configuration temporaire en mode production : `/api/docs` répond 404; les valeurs temporaires n’ont pas été enregistrées dans `.env`.
- Smoke test production contre PostgreSQL : `/api/health/live` et `/api/health/ready` répondent 200, et `/api/docs` répond 404.
- Les plages de dates de recherche sont validées avant les requêtes Prisma; les plans de traitement/séances valident leurs références, compteurs et l’affectation du kiné. Les paiements liés à une facture vérifient le solde restant sous transaction sérialisable.
