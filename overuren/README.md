# Overuren · VDB208Tools

De startpagina linkt naar Overuren onder **Management**. De Cloudflare Worker bewaart de personeelskaarten en boekingen centraal in één SQLite Durable Object.

Het overzicht, de actieve kaarten, boekingen en PDF-export zijn rechtstreeks toegankelijk. Het adminwachtwoord geeft toegang tot het toevoegen en archiveren van personeel en het raadplegen en exporteren van gearchiveerde kaarten. Onder **Gearchiveerd** kan een beheerder na bevestiging een personeelskaart definitief verwijderen, samen met alle boekingen. Nieuwe kaarten starten op nul. Boek een bestaand saldo als eerste wijziging met de reden **Beginsaldo**. Een correctie gebeurt met een nieuwe boeking.

## Publiceren

Publiceer de Worker met `wrangler deploy --config overuren/wrangler.toml`. Stel de Worker-geheimen `ADMIN_PASSWORD` en `SESSION_SECRET` in. Gebruik voor het laatste geheim een willekeurige waarde van minstens 32 bytes. Controleer of de Worker-URL in `overuren.mjs` en `APP_ORIGIN` in `wrangler.toml` overeenkomen met de deployment.

Voor lokaal testen serveer je de repository op `http://localhost:8790` en start je Wrangler op poort 8791 met `APP_ORIGIN=http://localhost:8790` en twee fictieve geheimen. Gebruik een aparte lokale opslagmap.
