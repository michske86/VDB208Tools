# Diestroyers To Do

De index toont de gedeelde takenlijst. Een Cloudflare Worker bewaart de taken in één SQLite Durable Object. Iedereen met toegang tot de openbare 208Tools-pagina kan de taken bekijken en wijzigen.

## Publiceren

- Gebruik een aangemelde Wrangler-sessie voor het Cloudflare-account van 208Tools.
- Publiceer de Worker met `wrangler deploy --config todo/wrangler.toml`.
- Controleer de Worker-URL in `data-api` op de index en test laden, toevoegen en afvinken in twee afzonderlijke browsers. Publiceer de index nadat de Worker deze controles doorstaat.

## Management Dumpingbox

Iedereen die 208Tools opent kan een nieuwe melding versturen. Management Opvolging gebruikt `MANAGEMENT_CODE`. Admin → Meldingenbeheer gebruikt de normale Admin-aanmelding. Bewaar de SHA-256-hash van dat wachtwoord als `ADMIN_PASSWORD_SHA256` in de Worker. Beide sessies gebruiken `SESSION_SECRET` met afzonderlijke handtekeningen; een Admin-sessie kan alleen meldingstypes beheren. De oude `/session`-route blijft beschikbaar met `TEAM_CODE` voor eerder geladen versies van de site.

De Worker maakt de tabellen voor meldingstypes en meldingen bij het eerste gebruik aan in hetzelfde SQLite Durable Object. Wijzigingen aan types worden bijgehouden via een versienummer. Ingediende meldingen bewaren de oorspronkelijke categorienaam, vraaglabels en antwoorden. Een afhandeling voegt een datum en optionele opmerking toe.

Test lokaal met een aparte Wrangler-opslag en fictieve codes. Controleer bij publicatie dat een bezoeker zonder sessie kan melden, dat alleen een managementsessie meldingen kan lezen en afhandelen, en dat To Do blijft laden. Publiceer de Worker vóór de site.
