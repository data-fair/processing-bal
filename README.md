# <img alt="Data FAIR logo" src="https://cdn.jsdelivr.net/gh/data-fair/data-fair@master/ui/public/assets/logo.svg" width="30"> @data-fair/processing-bal

Dépose les Bases Adresses Locales (BAL) d'un jeu de données data-fair dans la
[Base Adresse Nationale](https://adresse.data.gouv.fr/) via l'[API Dépôt](https://doc.adresse.data.gouv.fr/docs/documentation-generale/mettre-a-jour-sa-base-adresse-locale/publier-une-base-adresse-locale),
au lieu de publier sur data.gouv.fr et d'attendre le moissonneur.

L'API Dépôt est le canal prioritaire de la BAN : un dépôt par API remplace la
BAL courante de la commune, même si une autre publication (data.gouv.fr ou
moissonnage) existe.

## Fonctionnement

À chaque exécution :

1. lit le jeu de données source et résout les colonnes BAL ;
2. récupère les codes commune distincts, via le concept `codeCommune` ou la
   colonne configurée ;
3. pour chaque commune :
   - exporte les lignes de la commune avec l'API CSV de data-fair
     (`/lines?format=csv&header=false`), en suivant la pagination `Link` ;
   - réécrit un fichier BAL 1.5 (séparateur `;`, UTF-8, colonnes officielles) ;
   - compare son empreinte SHA-256 à la révision courante : si elle est
     identique, la commune est ignorée ;
   - crée une révision, téléverse le fichier, lance la validation (`compute`) ;
   - publie la révision si l'option est activée, sinon la laisse en attente ;
4. continue avec les autres communes en cas d'échec et termine le run en erreur
   avec le récapitulatif des communes en échec.

Le traitement peut être interrompu entre deux communes : une commune en cours
est terminée, aucune BAL tronquée n'est publiée.

## Prérequis

- **BAL 1.5** : le jeu source doit fournir les identifiants BAN
  `id_ban_commune` et `id_ban_toponyme` (et si possible `id_ban_adresse`).
  La BAL 1.4 n'est pas supportée : elle est encore acceptée par l'API mais
  dégradée, et les jeux clients qui n'ont pas les identifiants BAN ne peuvent
  pas produire un fichier 1.5 valide.
- **Jeton** : un jeton client délivré par `adresse@data.gouv.fr`. Un jeton de
  démo existe pour l'environnement de démo. Un EPCI doit avoir adhéré à la
  charte de la Base Adresse Locale.
- **Périmètre** : le jeton doit couvrir toutes les communes du jeu. Les dépôts
  hors périmètre échouent en 403 et sont signalés dans le journal.
- **Changement de méthode** : l'API Dépôt est prioritaire. Avant la première
  exécution, récupérez la dernière BAL publiée
  (`GET /communes/{code}/current-revision/files/bal/download`) pour amorcer le
  jeu data-fair, sinon le premier dépôt peut remplacer la BAN par une version
  plus ancienne.
- **Colonnes** : les noms BAL 1.5 sont utilisés en priorité, puis les concepts
  data-fair (`codeCommune`, `streetAddress`, `StreetNumber`, coordonnées), puis
  les alias BAL 1.3/1.4/BAN (`code_insee`, `voie_nom`, `nom_voie`, `rep`,
  `type_position`, `lon`, ...). Les deux colonnes qui varient le plus sont
  configurables : code commune et nom de voie.
- `date_der_maj` est complétée avec la date de mise à jour du jeu si elle
  manque ; `certification_commune` vaut `0` par défaut.
- Un fichier par commune, 50 Mo maximum, 1000 communes maximum par exécution.

## Configuration

| Champ | Rôle |
|---|---|
| Jeu de données source | Jeu contenant une ligne par adresse et une colonne de code commune. |
| Colonne du code commune | Optionnel. Sinon détection par concept `codeCommune`, puis alias. |
| Colonne du nom de voie | Optionnel. Sinon `toponyme`, `voie_nom`, `nom_voie`, ou concept `streetAddress`. |
| Environnement | `production` ou `demo`. |
| Jeton de l'API Dépôt BAN | Secret, stocké hors de la configuration. |
| Publier les révisions | Décoché par défaut : dépôt + validation, sans publication. |
| Nom / organisation du contact | Optionnels, enregistrés dans le contexte de chaque révision. |

Quand la publication est décochée, le traitement dépose et valide la révision,
puis s'arrête. Une révision en attente valide et identique n'est pas déposée une
seconde fois. Elle doit être publiée manuellement via l'API (le `revisionId` est
dans le journal) ou en activant l'option.

## Développement

```sh
npm i
npm run build-types
npm run lint
npm test
```

Les tests utilisent `nock` et ne nécessitent ni instance data-fair ni jeton BAN.
Pour un essai réel, utilisez un jeton de démo et l'environnement `demo`, puis
contrôlez le fichier produit avec le
[validateur BAL](https://adresse.data.gouv.fr/outils/validateur-bal).

## Release

Les plugins sont récupérés depuis le registre npm avec le mot-clé
`data-fair-processings-plugin`. Ne pas modifier `version` à la main : les
publications sont déclenchées par les tags (`publish-staging.yml`,
`publish-production.yml`).
