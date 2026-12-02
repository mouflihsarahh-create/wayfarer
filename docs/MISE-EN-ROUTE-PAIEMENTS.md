# Wayfarer Plus — mise en route (comptes, base de données, paiements)

Ce qui est déjà en place :

| Élément | État |
| --- | --- |
| Projet Supabase `wayfarer` (Paris, offre gratuite) | Créé, actif |
| Base de données : profils, voyages, membres, invitations, abonnements, paiements | Créée, règles de sécurité sur chaque table |
| Stockage privé des reçus (`receipts`, 5 Mo max.) | Créé |
| Synchronisation en direct des voyages | Activée |
| Fonctions serveur `checkout`, `billing-portal`, `stripe-webhook` | Déployées |
| Application : comptes, Mes voyages, invitations, Plus, Budget en direct, devises en direct, reçus, export | Codée et testée |

Ce qu’il reste à faire **par vous** (ces étapes demandent vos comptes) :

## 1. Stripe (paiements)

1. Créez un compte sur <https://dashboard.stripe.com/register> et restez en **mode test** pour commencer.
2. **Développeurs → Clés API** : copiez la *clé secrète* (`sk_test_…`). Ne la collez jamais dans le code ni dans une conversation.
3. **Développeurs → Webhooks → Ajouter une destination** :
   - URL : `https://iilntrzyqqueeopwoher.supabase.co/functions/v1/stripe-webhook`
   - Événements : `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
   - Copiez le *secret de signature* (`whsec_…`).
4. **Paramètres → Facturation → Portail client** : activez-le (changer de formule, mettre à jour la carte, résilier, factures).

Les prix (3,99 €/mois, 29 €/an, 6,99 € le pass) sont définis dans `supabase/functions/_shared/common.ts` : pas besoin de créer de produits dans Stripe.

## 2. Secrets des fonctions Supabase

Supabase → projet **wayfarer** → **Edge Functions → Secrets** :

| Nom | Valeur |
| --- | --- |
| `STRIPE_SECRET_KEY` | votre `sk_test_…` |
| `STRIPE_WEBHOOK_SECRET` | votre `whsec_…` |
| `APP_ORIGINS` | les adresses du site, séparées par des virgules, ex. `http://localhost:5173,https://wayfarer-five-bay.vercel.app` |

## 2 bis. Envoi des relances par e-mail (Resend)

Les relances (bouton « Relancer » et envoi automatique chaque matin à 8 h UTC) sont prêtes ; il manque seulement un service d’envoi d’e-mails.

1. Créez un compte sur <https://resend.com> (offre gratuite : 3 000 e-mails/mois).
2. **API Keys → Create API Key** (droit « Sending access »).
3. **Domains → Add Domain** : ajoutez votre domaine (ex. `wayfarer.fr`) et les enregistrements DNS indiqués. Sans domaine vérifié, Resend n’envoie qu’à votre propre adresse (utile pour tester).
4. Dans Supabase → **Edge Functions → Secrets**, ajoutez :

| Nom | Valeur |
| --- | --- |
| `RESEND_API_KEY` | votre clé `re_…` |
| `REMINDER_FROM` | l’expéditeur, ex. `Wayfarer <rappels@wayfarer.fr>` |
| `APP_URL` | l’adresse publique du site, ex. `https://wayfarer-five-bay.vercel.app` |

Le jour de paie choisi dans le plan d’épargne, l’e-mail rappelle aussi la somme à mettre de côté (montant visible par la seule personne concernée).

Règles d’envoi : au plus un e-mail tous les 2 jours par personne et par voyage pour l’envoi automatique, un par jour pour « Relancer ». Chaque e-mail contient un lien pour ne plus recevoir de relances (réglage dans Mon compte). L’organisateur peut couper les relances d’un voyage (écran Le groupe).

## 3. Adresses de connexion (Supabase Auth)

Supabase → **Authentication → URL Configuration** :

- *Site URL* : l’adresse publique du site (ex. `https://wayfarer-five-bay.vercel.app`).
- *Redirect URLs* : ajoutez aussi `http://localhost:5173` pour le développement.

Sans cela, les e-mails de confirmation et les liens de connexion renvoient vers `localhost:3000`.

Recommandé : **Authentication → Providers → Email → Leaked password protection** (refuse les mots de passe déjà piratés).

## 4. Tester un paiement

Carte de test Stripe : `4242 4242 4242 4242`, date future, CVC quelconque. Après le paiement, Plus s’active en quelques secondes (le webhook écrit l’abonnement). Vérifiez dans **Mon compte**.

## 5. Avant la mise en ligne

- Supprimez les comptes de test : `delete from auth.users where email like '%@wayfarer.test';` (SQL Editor). Le mot de passe est dans `supabase/seed-test-users.sql`.
- Passez Stripe en **mode live** et remplacez les deux secrets par les valeurs live.
- Ajoutez des mentions légales, des CGV et une politique de confidentialité (obligatoires pour vendre un abonnement en France / UE).

## Comment c’est sécurisé

- Le navigateur ne voit **jamais** de clé secrète ni de numéro de carte : le paiement se fait sur la page Stripe.
- Seul le webhook signé par Stripe peut activer Plus (abonnement ou pass). Un utilisateur ne peut ni s’offrir un abonnement, ni prolonger un pass, ni changer le propriétaire d’un voyage (règles testées).
- Chaque voyage n’est lisible que par ses membres ; l’écriture exige que le voyage soit Plus.
- Les reçus sont privés : liens temporaires de 5 minutes, réservés aux membres du voyage.
- Deux amis qui modifient en même temps : la seconde modification est rejouée sur la version la plus récente (rien n’est écrasé).
