"use strict";

const minimaxStock = (() => {
  const firmSales = { month: 80, recent: 10, previous: 30 };

  function isCoreAssortment(article) {
    return article.status === "G" || article.status === "L";
  }

  const lists = {
    "stock-low": {
      rules: "0 of 1 in de shop, minstens 2 verkocht in de laatste 7 dagen en voorraad in het depot.",
      signal(article) {
        if (!(article.inShop >= 0 && article.inShop <= 1 && article.shopRecent >= 2 && article.inDepot > 0)) return;
        return {
          score: article.shopRecent - article.inShop,
          reason: `${article.shopRecent} verkocht in 7 dagen. Nog ${article.inShop} in de shop en ${article.inDepot} in het depot.`,
        };
      },
    },
    "stock-excess": {
      rules: "De shopvoorraad ligt boven het maximum in MMX, bedraagt minstens 3 stuks en is minstens dubbel zo hoog als de verkoop van de laatste 30 dagen.",
      signal(article, maximum) {
        const sold = article.shopRecent + article.shopPrevious;
        if (!(article.inShop > maximum && article.inShop >= 3 && sold >= 0 && article.inShop >= 2 * sold)) return;
        const extra = article.inShop - maximum;
        return {
          score: extra,
          reason: `${extra} ${extra === 1 ? "stuk" : "stuks"} boven het ingestelde maximum van ${maximum}. Verkoop in 30 dagen: ${sold}.`,
        };
      },
    },
    "minimax-low": {
      rules: "Bij een vast MMX ligt zowel de verkoop van de laatste 7 dagen als het gemiddelde per week in de 23 dagen ervoor boven het ingestelde maximum.",
      signal(article, maximum) {
        if (article.dynamicMinimax && article.dynamicMinimax !== ".") return;
        const previousWeekly = article.shopPrevious * 7 / 23;
        const score = Math.min(article.shopRecent, previousWeekly) - maximum;
        if (!(score > 0)) return;
        return {
          score,
          previousWeekly,
          reason: `7 dagen: ${article.shopRecent} verkocht. Voordien: ${minimaxTrends.decimal.format(previousWeekly)} per week. Beide liggen boven het maximum van ${maximum}.`,
        };
      },
    },
    "firm-sales-no-shop-sales": {
      rules: `G-artikelen en Leaders met voorraad in Diest en 0 verkochte stuks in de laatste 7 én 30 dagen. De firma verkocht minstens ${firmSales.month} stuks in 30 dagen, waarvan minstens ${firmSales.recent} in de laatste 7 dagen en minstens ${firmSales.previous} in de 23 dagen ervoor.`,
      signal(article) {
        const total = article.firmRecent + article.firmPrevious;
        if (!(isCoreAssortment(article) && article.inShop > 0 && article.shopRecent === 0 && article.shopPrevious === 0
          && total >= firmSales.month && article.firmRecent >= firmSales.recent && article.firmPrevious >= firmSales.previous)) return;
        return {
          score: total,
          reason: `Firma verkocht ${total} stuks in 30 dagen. Diest verkocht 0 stuks en had ${article.inShop} in de shop bij de export.`,
        };
      },
    },
    "assortment-coverage": {
      rules: "G-artikelen en Leaders met een MMX-maximum boven 0 of een berekende dMMX-basisvoorraad boven 0 tellen mee. Vanaf 1 stuk telt een artikel als in shop. Aanvulbaar betekent 0 in shop en voorraad in depot. Negatieve shopvoorraad telt als niet beschikbaar.",
      summarize: summarizeCoverage,
    },
    "negative-stock": {
      rules: "Alle artikelen waarvan de shopvoorraad bij de export lager is dan 0. De lijst begint bij de meest negatieve standen.",
      signal(article) {
        if (!(article.inShop < 0)) return;
        return {
          score: -article.inShop,
          reason: `Shopvoorraad onder nul (${article.inShop}). Controleer de fysieke voorraad en recente bewegingen.`,
        };
      },
    },
  };

  function maximumFromMinimax(value) {
    const limits = /^(\d+)\s*-\s*(\d+)$/.exec(value);
    if (!limits) return NaN;
    const minimum = Number(limits[1]);
    const maximum = Number(limits[2]);
    return minimum <= maximum ? maximum : NaN;
  }

  function summarizeCoverage(rows) {
    const groups = new Map();
    for (const article of rows) {
      const dynamicBase = /^(\d+)\s*\+/.exec(article.dynamicMinimax);
      if (!isCoreAssortment(article)
        || !(maximumFromMinimax(article.minimax) > 0 || Number(dynamicBase?.[1]) > 0)) continue;
      if (!groups.has(article.group)) {
        groups.set(article.group, { group: article.group, name: article.group, total: 0, inShop: 0, refillable: [] });
      }
      const group = groups.get(article.group);
      group.total += 1;
      if (article.inShop > 0) group.inShop += 1;
      if (article.inShop === 0 && article.inDepot > 0) group.refillable.push(article);
    }
    return [...groups.values()].sort((left, right) => right.refillable.length - left.refillable.length
      || (right.total - right.inShop) - (left.total - left.inShop));
  }

  function select(rows, list) {
    const { signal, summarize } = lists[list];
    if (summarize) return summarize(rows);
    return rows.flatMap((article) => {
      const result = signal(article, maximumFromMinimax(article.minimax));
      return result ? [{ ...article, ...result }] : [];
    }).sort((left, right) => right.score - left.score || right.shopRecent - left.shopRecent);
  }

  return { has: (list) => Object.hasOwn(lists, list), select, explain: (list) => lists[list].rules };
})();
