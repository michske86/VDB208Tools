# Diestroyers To Do

De index opent de gedeelde takenlijst in een venster. Een Cloudflare Worker bewaart de taken in één SQLite Durable Object. De lijst begint leeg. Een teamcode opent een sessie van twaalf uur in het huidige tabblad.

## Publiceren

- Gebruik een aangemelde Wrangler-sessie voor het Cloudflare-account van 208Tools.
- Publiceer de Worker met `wrangler deploy --config todo/wrangler.toml`.
- Stel `TEAM_CODE` en `SESSION_SECRET` via Wrangler in als Worker-geheimen. Gebruik een willekeurige teamcode en een afzonderlijk willekeurig ondertekeningsgeheim.
- Controleer de Worker-URL in `data-api` op de index en test aanmelding, toevoegen en afvinken in twee afzonderlijke browsers. Publiceer de index nadat de Worker deze controles doorstaat.

## Management Dumpingbox

De startpagina gebruikt dezelfde teamsessie voor To Do en het insturen van meldingen. Management Opvolging en Admin → Meldingenbeheer gebruiken een aparte managementsessie. Stel daarvoor een eigen willekeurige `MANAGEMENT_CODE` in als Worker-geheim. De bestaande `TEAM_CODE` en `SESSION_SECRET` blijven nodig.

De Worker maakt de tabellen voor meldingstypes en meldingen bij het eerste gebruik aan in hetzelfde SQLite Durable Object. Wijzigingen aan types worden bijgehouden via een versienummer. Ingediende meldingen bewaren de oorspronkelijke categorienaam, vraaglabels en antwoorden. Een afhandeling voegt een datum en optionele opmerking toe.

Test lokaal met een aparte Wrangler-opslag en fictieve codes. Controleer bij publicatie dat een teamsessie kan melden, dat alleen een managementsessie meldingen kan lezen en afhandelen, en dat To Do blijft laden. Publiceer de Worker vóór de site.
