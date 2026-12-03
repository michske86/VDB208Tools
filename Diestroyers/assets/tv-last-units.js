(function (window) {
  "use strict";

  const euros = new Intl.NumberFormat("nl-BE",{style:"currency",currency:"EUR"});
  const basketEuros = new Intl.NumberFormat("nl-BE",{style:"currency",currency:"EUR",minimumFractionDigits:0});
  const units = new Intl.NumberFormat("nl-BE");
  const percentage = new Intl.NumberFormat("nl-BE",{minimumFractionDigits:2,maximumFractionDigits:2});
  const targetPercentage = new Intl.NumberFormat("nl-BE",{maximumFractionDigits:1});
  const monthName = new Intl.DateTimeFormat("nl-BE",{month:"long",year:"numeric",timeZone:"UTC"});
  const escape = value => String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
  const display = (value,formatter,suffix="") => Number.isFinite(value)?formatter.format(value)+suffix:"—";

  function tone(value,green,yellow) {
    if (!Number.isFinite(value) || !Number.isFinite(green)) return "neutral";
    if (value>=green) return "ok";
    return value>=yellow?"close":"bad";
  }

  function readingMarkup(result) {
    const formatted = display(result.value,percentage,"%");
    return `<div class="lastUnitsCardBody">
      <strong${formatted.length>5?' class="lastUnitsWideValue"':""}>${formatted}</strong>
      <div class="lastUnitsCardDetail">
        <span>${display(result.count,units," stuks")}</span>
        <span>${display(result.euro,euros)}</span>
      </div>
    </div>`;
  }

  function render(root,period,sales) {
    const data = window.ScorebladData;
    const rules = window.Diestroyers.config;
    const store = data.month(data.store,"s",period);
    const sellers = data.sellers.filter(person=>person.active);
    const sellerTarget = rules.sTarget(period,"Verkoper");
    const sellerYellow = sellerTarget*rules.points.yellowThreshold/100;
    const storeYellow = ["01","07"].includes(period.slice(5,7))?rules.sTargets.januaryJulyYellow:rules.sTargets.defaultYellow;
    const basket = sales.periode===period?sales.laatsteStuksKorfEuro:null;
    const basketValid = Number.isFinite(basket) && basket>=0;
    const shopName = escape(data.store.name);
    const cards = sellers.map(person=>{
      const current = data.month(person,"s",period);
      return `<article class="storeServiceTile lastUnitsCard ${tone(current.value,sellerTarget,sellerYellow)}">
        <h3>${escape(person.name)}</h3>
        ${readingMarkup(current)}
      </article>`;
    });

    root.innerHTML = `<header class="panel lastUnitsHeader">
      <h1>S – Laatste stuks</h1>
      <time datetime="${escape(period)}">${escape(monthName.format(new Date(period+"-01T00:00:00Z")))}</time>
    </header>
    <div class="lastUnitsBody">
      <div class="lastUnitsShop">
        <figure class="panel lastUnitsHero">
          <img src="assets/tv-last-units.webp" alt="">
          <figcaption class="lastUnitsTag">
            <span>S-KORF ${shopName.toUpperCase()}</span>
            <strong${basketValid?"":' class="lastUnitsUnavailable"'}>${basketValid?basketEuros.format(basket):"Nog geen korfwaarde"}</strong>
          </figcaption>
        </figure>
        <article class="storeServiceTile lastUnitsCard lastUnitsStoreCard ${tone(store.value,store.target,storeYellow)}">
          <h2>Verkocht in ${shopName}</h2>
          ${readingMarkup(store)}
          <small>Winkeltarget ${display(store.target,targetPercentage,"%")}</small>
        </article>
      </div>
      <section class="panel lastUnitsTeam" aria-labelledby="lastUnitsSellerHeading">
        <header>
          <h2 id="lastUnitsSellerHeading">% VAN DE S-KORF</h2>
          <p>Target verkopers ${display(sellerTarget,targetPercentage,"%")}</p>
        </header>
        ${cards.length?`<div class="lastUnitsGrid${cards.length>6?" dense":""}">${cards.join("")}</div>`:'<p class="lastUnitsEmpty">Geen actieve verkopers</p>'}
      </section>
    </div>`;
  }

  window.DiestroyersTvLastUnits = {render};
})(window);
