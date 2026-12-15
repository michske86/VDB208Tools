# VDB208Tools

## Procedures doorzoeken op 208Tools

De zoekbalk kan Microsoft Search gebruiken voor documentresultaten op de index. Daarvoor is een door FNAC goedgekeurde Microsoft Entra-app nodig.

1. Registreer de app als single-tenant SPA met redirect-URI `https://michske86.github.io/VDB208Tools/procedures-auth.html`.
2. Geef de app de gedelegeerde Microsoft Graph-machtiging `Files.Read.All` voor Microsoft Search. De zoekopdracht wordt beperkt tot de bestaande OneDrive-map Procedures. Microsoft past de rechten van de aangemelde collega toe.
3. Vul de application ID en directory ID in `procedures-config.json` in. Voor deze SPA is geen client secret nodig.

Test na publicatie met `afsto` en met een woord dat alleen in de documenttekst staat, zoals `rookontwikkeling`. Controleer in een aangemelde FNAC-sessie dat documentresultaten naast de tools verschijnen en dat een collega zonder toegang tot de map geen documenten te zien krijgt.
