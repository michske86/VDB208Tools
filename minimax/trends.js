"use strict";

const minimaxTrends = (() => {
  const articleThreshold = { recent: 3, extra: 2 };
  const groupThreshold = { recent: 5, extra: 3 };
  const firmThreshold = { recent: 15, extra: 8 };
  const minimumGrowth = 1.5;
  const minimumGap = 1;
  const periodRatio = 7 / 23;
  const decimal = new Intl.NumberFormat("nl-BE", { maximumFractionDigits: 1 });

  function amount(value) {
    return value === "." || value === "" ? 0 : Number(value);
  }

  function summarize(rows, fields, normalizeCode) {
    const groups = new Map();
    const articles = rows.map((row) => {
      const article = {
        group: row[fields.group],
        codic: row[fields.codic],
        name: row[fields.name],
        firmRecent: amount(row[fields.firmRecent]),
        firmPrevious: amount(row[fields.firmTotal]) - amount(row[fields.firmRecent]),
        shopRecent: amount(row[fields.shopRecent]),
        shopPrevious: amount(row[fields.shopTotal]) - amount(row[fields.shopRecent]),
        inShop: amount(row[fields.shop]),
        inDepot: amount(row[fields.depot]),
        status: normalizeCode(row[fields.status]),
        minimax: row[fields.minimax],
        dynamicMinimax: row[fields.dynamicMinimax],
      };
      if (!groups.has(article.group)) {
        groups.set(article.group, {
          group: article.group,
          name: article.group,
          firmRecent: 0,
          firmPrevious: 0,
          shopRecent: 0,
          shopPrevious: 0,
          stockedArticles: 0,
        });
      }
      const group = groups.get(article.group);
      group.firmRecent += article.firmRecent;
      group.firmPrevious += article.firmPrevious;
      group.shopRecent += article.shopRecent;
      group.shopPrevious += article.shopPrevious;
      group.stockedArticles += Number(article.inShop > 0);
      return article;
    });
    return { article: articles, group: [...groups.values()] };
  }

  function signal(row, mode, level) {
    const shopWeekly = row.shopPrevious * periodRatio;
    const firmWeekly = row.firmPrevious * periodRatio;
    if (!(row.shopRecent >= 0 && shopWeekly >= 0)) return;

    if (mode === "trending-diest") {
      const threshold = level === "group" ? groupThreshold : articleThreshold;
      const extra = row.shopRecent - shopWeekly;
      if (row.shopRecent < threshold.recent || extra < threshold.extra
        || row.shopRecent < shopWeekly * minimumGrowth) return;
      return {
        ...row, shopWeekly, firmWeekly, score: extra,
        reason: shopWeekly === 0
          ? `${row.shopRecent} stuks in Diest na 0 stuks in de vorige 23 dagen.`
          : `+${decimal.format(extra)} stuks tegenover het oude weektempo in Diest.`,
      };
    }

    if (!(firmWeekly > 0 && row.firmRecent >= firmThreshold.recent
      && row.firmRecent - firmWeekly >= firmThreshold.extra && row.firmRecent >= firmWeekly * minimumGrowth)) return;
    const expected = row.shopPrevious * row.firmRecent / row.firmPrevious;
    const gap = expected - row.shopRecent;
    const hasShopStock = level === "group" ? row.stockedArticles > 0 : row.inShop > 0;
    if (gap >= minimumGap) {
      return {
        ...row, shopWeekly, firmWeekly, score: gap,
        reason: `${decimal.format(expected)} stuks bij hetzelfde groeitempo als de firma. Diest verkocht ${row.shopRecent}.`,
      };
    }
    if (shopWeekly === 0 && row.shopRecent === 0 && hasShopStock) {
      return {
        ...row, shopWeekly, firmWeekly, score: 0,
        reason: "Firma groeit. Diest noteert 0 stuks in 30 dagen en heeft voorraad in de shop.",
      };
    }
  }

  function select(rows, mode, level) {
    return rows.map((row) => signal(row, mode, level)).filter(Boolean)
      .sort((left, right) => right.score - left.score || right.firmRecent - left.firmRecent);
  }

  function explain(mode, level) {
    if (mode === "trending-diest") {
      const threshold = level === "group" ? groupThreshold : articleThreshold;
      return `Diest verkocht in 7 dagen minstens ${threshold.recent} stuks, minstens ${threshold.extra} meer dan het oude weektempo en minstens 50% meer dan dat tempo.`;
    }
    return "Firma verkocht in 7 dagen minstens 15 stuks, minstens 8 extra en minstens 50% meer dan haar oude weektempo. Diest zit minstens 1 stuk onder het aantal bij hetzelfde groeitempo, of verkocht 0 stuks in 30 dagen en heeft voorraad in de shop.";
  }

  return { summarize, select, explain, decimal };
})();
