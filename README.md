# Quizverse 3.0

Projet full-stack : interface HTML/CSS/JS à mettre dans CodePen + API Node.js à héberger séparément.

## Important : services et coûts
- Le backend Render peut être testé gratuitement, avec mise en veille après 15 minutes sans activité et réveil parfois lent. Le stockage local d'une instance gratuite n'est pas persistant.
- L'API OpenAI est distincte de ChatGPT Plus/Free et peut nécessiter un compte API, une facturation et une limite de dépenses. Ne partage jamais ta clé API.
- Supabase propose un palier gratuit, mais il faut créer un projet et une table pour le classement persistant.
- Le multijoueur fonctionne en temps réel via Socket.IO. Les salons sont en mémoire et disparaissent lors d'un redémarrage du serveur.

## 1. Déployer le backend sur Render
1. Crée un dépôt GitHub privé et ajoute le contenu du dossier `server/` à sa racine (ou adapte le Root Directory à `server`).
2. Sur Render : New > Web Service > connecte le dépôt.
3. Runtime Node, Build Command `npm install`, Start Command `npm start`.
4. Ajoute les variables d'environnement depuis `.env.example` dans Render > Environment.
5. Renseigne `OPENAI_API_KEY` dans Render seulement. Ne la colle jamais dans CodePen.
6. Après déploiement, teste `https://TON-SERVICE.onrender.com/api/health`.

Modèle : `OPENAI_MODEL=gpt-6.3-astra` (modifiable si ton compte API n'a pas accès à ce modèle). La génération d'actualité utilise la recherche Web intégrée à l'API Responses.

## 2. (Optionnel) Activer le classement partagé persistant
1. Crée un projet Supabase.
2. Dans SQL Editor, exécute `server/supabase.sql`.
3. Copie Project URL et service_role key dans les variables d'environnement Render `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`.
4. Ne mets jamais la clé `service_role` dans CodePen ni dans un fichier public.

Sans Supabase, le jeu fonctionne, mais le classement partagé n'est pas activé.

## 3. CodePen
1. Crée un Pen.
2. Colle tout le fichier `frontend/index.html` dans le panneau HTML.
3. Dans les premières lignes du script, remplace `API_BASE` par l'URL Render (sans slash final).
4. Enregistre le Pen. Les bibliothèques Leaflet et Socket.IO sont chargées depuis des CDN.

## Fonctions
- Quiz classique généré par IA et questions d'actualité sourcées via recherche Web.
- Six catégories, niveaux, chrono, indice, explications et mélange des choix.
- Coach IA personnalisé à partir des résultats.
- Défi quotidien déterministe côté navigateur.
- Mode carte avec points géographiques, drapeaux et capitales.
- Multijoueur par salons Socket.IO (jusqu'à 8 joueurs).
- Classement mondial via Supabase (optionnel).
- Sauvegarde locale de l'XP, niveau, record et défi quotidien.

## Limites connues de cette base 3.0
- Les comptes utilisateurs et authentification ne sont pas inclus : pseudo local uniquement.
- Les salons multijoueurs sont éphémères et ne persistent pas après redémarrage.
- Le défi quotidien utilise une sélection déterministe de questions prédéfinies ; l'actualité IA est disponible via le mode Actualité.
- Les points de carte et drapeaux forment une première banque pédagogique extensible, pas un atlas exhaustif.
