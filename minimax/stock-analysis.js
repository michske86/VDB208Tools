"use strict";

const minimaxStock = (() => {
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
  };

  function maximumFromMinimax(value) {
    const limits = /^(\d+)\s*-\s*(\d+)$/.exec(value);
    if (!limits) return NaN;
    const minimum = Number(limits[1]);
    const maximum = Number(limits[2]);
    return minimum <= maximum ? maximum : NaN;
  }

  function select(rows, list) {
    const { signal } = lists[list];
    return rows.flatMap((article) => {
      const result = signal(article, maximumFromMinimax(article.minimax));
      return result ? [{ ...article, ...result }] : [];
    }).sort((left, right) => right.score - left.score || right.shopRecent - left.shopRecent);
  }

  return { has: (list) => Object.hasOwn(lists, list), select, explain: (list) => lists[list].rules };
})();
