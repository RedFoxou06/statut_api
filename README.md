# API Status

Page web qui surveille l'état et les performances d'une API en temps réel : code HTTP, nombre d'applications, disponibilité et latence, avec un graphique de l'évolution du temps de réponse.

Aucune dépendance, aucun build : du HTML, du CSS et du JavaScript natifs.

## Fonctionnalités

- **Badge d'état global** : opérationnelle, dégradée ou indisponible.
- **Vérification automatique toutes les 15 minutes**, avec compte à rebours affiché, et bouton « Vérifier l'API » pour lancer une mesure à la demande.
- **Quatre indicateurs** : code HTTP, applications, disponibilité, latence.
- **Graphique de latence** sur 1H, 6H, 24H ou 7J : infobulle au survol, point sélectionnable (clic ou tap, Échap pour désélectionner), navigation au clavier avec les flèches.
- **Alerte** qui explique la cause en cas de dégradation ou de panne.
- **Thème clair et sombre** selon les réglages du système, responsive du mobile au desktop, animations réduites si `prefers-reduced-motion` est activé.

## Comment l'état est déterminé

| État | Conditions |
| --- | --- |
| Indisponible | Réponse HTTP non réussie, délai de 10 s dépassé, erreur réseau ou CORS, JSON illisible, liste `apps` absente ou vide, application sans `id` ou sans `name` |
| Dégradée | Réponse en plus de 1,5 s, ou identifiants d'applications en double |
| Opérationnelle | Aucun des cas ci-dessus |

## Structure

```
status_api/
├── index.html
├── assets/
│   └── logo.svg
├── css/
│   └── style.css
└── js/
    └── app.js
```

## Utilisation

Ouvre `index.html` dans un navigateur, ou sers le dossier avec n'importe quel serveur statique, par exemple :

```powershell
python -m http.server 8000
```

puis rends-toi sur `http://localhost:8000`.

L'API surveillée doit autoriser les requêtes depuis le navigateur (en-tête CORS `Access-Control-Allow-Origin`).

## Configuration

Les réglages sont les constantes en haut de [js/app.js](js/app.js) :

| Constante | Rôle | Valeur |
| --- | --- | --- |
| `API_URL` | Adresse de l'API surveillée | |
| `INTERVAL_S` | Délai entre deux vérifications (secondes) | `900` |
| `TIMEOUT_MS` | Au-delà, l'API est considérée indisponible | `10000` |
| `SLOW_MS` | Au-delà, l'API est considérée dégradée | `1500` |
| `RETENTION_MS` | Durée de conservation de l'historique | 7 jours |

## Données

L'historique des mesures est enregistré dans le `localStorage` du navigateur (clé `api-status-history-v1`), pendant 7 jours. Il est donc propre à chaque navigateur, et les mesures ne sont prises que lorsque la page est ouverte. La disponibilité est calculée sur cet historique.

## Auteur

Nathan FRAYSSE · [redfoxou.dev](https://redfoxou.dev)
