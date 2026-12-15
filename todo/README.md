# Diestroyers To Do

De index opent de gedeelde takenlijst in een venster. Een Cloudflare Worker bewaart de taken in één SQLite Durable Object. De lijst begint leeg. Een teamcode opent een sessie van twaalf uur in het huidige tabblad.

## Publiceren

- Gebruik een aangemelde Wrangler-sessie voor het Cloudflare-account van 208Tools.
- Publiceer de Worker met `wrangler deploy --config todo/wrangler.toml`.
- Stel `TEAM_CODE` en `SESSION_SECRET` via Wrangler in als Worker-geheimen. Gebruik een willekeurige teamcode en een afzonderlijk willekeurig ondertekeningsgeheim.
- Controleer de Worker-URL in `data-api` op de index en test aanmelding, toevoegen en afvinken in twee afzonderlijke browsers. Publiceer de index nadat de Worker deze controles doorstaat.
