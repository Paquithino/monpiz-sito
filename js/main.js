/* MonPiz — comportamento della pagina.
   Ogni funzione gestisce un pezzo: header, logo, video, menu, ricerca, lingua,
   mappa e rivenditori, shop online, comparsa delle sezioni.
   I testi stanno in i18n.js (italiano e inglese). */

import { RIVENDITORI, MAPPA, MODELLI, CONTATTI, TAGLIE, SHOP_ONLINE, CATALOGO_ONLINE } from "./data.js";
import { applyLang, initialLang, getLang, t } from "./i18n.js";
import { initConsent } from "./consent.js";
import { initTracking } from "./track.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ARROW = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M5.5 4H12v6.5"/></svg>';
const PLUS = '<svg viewBox="0 0 13 13" aria-hidden="true"><path d="M6.5 0v13M0 6.5h13"/></svg>';
const allStores = RIVENDITORI.flatMap((r) => r.negozi.map((n) => ({ ...n, regione: r.regione })));

/* ---------- header: trasparente sopra la foto, bianco dopo ---------- */
function initHeader() {
  const hdr = $("[data-hdr]");
  const hero = $(".hero__photo");
  if (!hdr) return;
  if (!hero) { hdr.classList.add("is-solid"); return; } // pagine interne: niente foto d'apertura, header sempre chiaro
  const io = new IntersectionObserver(([e]) => {
    hdr.classList.toggle("is-solid", !e.isIntersecting);
    document.body.classList.toggle("at-hero", e.isIntersecting); // il pulsante WhatsApp compare dopo la foto
  }, {
    rootMargin: "-64px 0px 0px 0px",
  });
  io.observe(hero);
}

/* ---------- video di apertura: versione verticale o orizzontale secondo lo schermo ---------- */
function initHeroVideo() {
  const v = $(".hero__video");
  if (!v) return;
  const mq = matchMedia("(max-width: 55.99em)");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const pick = () => {
    const kind = mq.matches ? "mobile" : "desktop";
    if (v.dataset.current === kind) return;
    v.dataset.current = kind;
    v.poster = v.dataset[`poster${kind[0].toUpperCase()}${kind.slice(1)}`];
    v.src = v.dataset[`src${kind[0].toUpperCase()}${kind.slice(1)}`];
    if (still.matches) { v.removeAttribute("autoplay"); v.pause(); return; }
    v.play().catch(() => {}); // se il browser blocca l'avvio resta l'immagine di copertina
  };
  pick();
  mq.addEventListener("change", pick);
  // fuori dallo schermo il video si ferma, per non consumare batteria
  new IntersectionObserver(([e]) => {
    if (still.matches) return;
    if (e.isIntersecting) v.play().catch(() => {}); else v.pause();
  }).observe(v);
}

/* ---------- pannelli: menu e ricerca ---------- */
let panels = { close() {} };
function initPanels() {
  let open = null;
  let opener = null;

  const close = () => {
    if (!open) return;
    open.hidden = true;
    document.body.classList.remove("is-locked");
    $$(`[aria-controls="${open.id}"]`).forEach((b) => b.setAttribute("aria-expanded", "false"));
    open = null;
    opener?.focus();
  };

  const show = (id, btn) => {
    close();
    open = document.getElementById(id);
    if (!open) return;
    opener = btn;
    open.hidden = false;
    document.body.classList.add("is-locked");
    btn?.setAttribute("aria-expanded", "true");
    const first = $("input, a, button", open.firstElementChild);
    setTimeout(() => (id === "cerca" ? $("#cerca-input") : first)?.focus(), 30);
  };

  $$("[data-open]").forEach((b) => b.addEventListener("click", () => show(b.dataset.open, b)));
  $$("[data-close]").forEach((b) => b.addEventListener("click", () => { opener = null; close(); }));
  $$(".drawer, .search").forEach((p) => p.addEventListener("click", (e) => { if (e.target === p) close(); }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  panels = { close: () => { opener = null; close(); } };
}

/* ---------- logo e "torna su": tornano al video in cima alla pagina ---------- */
function initBackToTop() {
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  $$(".js-top").forEach((a) => a.addEventListener("click", (e) => {
    e.preventDefault();
    panels.close();
    window.scrollTo({ top: 0, behavior: still.matches ? "auto" : "smooth" });
    history.replaceState(null, "", location.pathname + location.search);
    $(".hero__video")?.play().catch(() => {});
  }));
}

/* ---------- lookbook: versione italiana o inglese ----------
   Nell'HTML i link puntano al lookbook italiano (es. https://lookbook.monpiz.it/#donna).
   In inglese diventano https://lookbook.monpiz.it/en.html#women: le sezioni del lookbook
   inglese si chiamano "women" e "men" (anche i modelli: #donna-cortina → #women-cortina). */
const LOOKBOOK = "https://lookbook.monpiz.it/";
const LOOKBOOK_EN = { donna: "women", uomo: "men" };

function lookbookHref(hash = "") {
  if (getLang() !== "en") return LOOKBOOK + (hash ? "#" + hash : "");
  const h = hash.replace(/^(donna|uomo)/, (m) => LOOKBOOK_EN[m]);
  return LOOKBOOK + "en.html" + (h ? "#" + h : "");
}

function localizeLookbook() {
  $$('a[href*="lookbook.monpiz.it"]').forEach((a) => {
    if (!("lbHash" in a.dataset)) a.dataset.lbHash = a.getAttribute("href").split("#")[1] || "";
    a.setAttribute("href", lookbookHref(a.dataset.lbHash));
  });
}

/* ---------- lingua: italiano / inglese ---------- */
function setLang(lang) {
  applyLang(lang, { n: allStores.length });
  $$("[data-lang]").forEach((b) => b.setAttribute("aria-current", String(b.dataset.lang === getLang())));
  renderDealers();
  renderShops();
  renderShopCatalog();
  renderSearch();
  renderSizes();
  localizeLookbook();
}

function initLang() {
  const btn = $("[data-lang-toggle]");
  const menu = $("#lingue");
  if (btn && menu) {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
      btn.setAttribute("aria-expanded", String(!menu.hidden));
    });
    document.addEventListener("click", () => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); });
  }
  $$("[data-lang]").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.lang)));
}

/* ---------- guida alle taglie ---------- */
let sizeLine = "donna";  // scheda scelta: donna o uomo
let sizeFoot = null;     // ultima misura scritta (cm), per ricalcolare cambiando scheda
let sizeChoice = null;   // ultima taglia consigliata
let sizeMsg = "";        // ultimo messaggio mostrato (chiave di traduzione), per cambiare lingua
const cmText = (n) => n.toLocaleString(getLang() === "en" ? "en-GB" : "it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const rangeText = (tg) => `${cmText(tg.da)}–${cmText(tg.a)}`;
const lineSizes = (line = sizeLine) => TAGLIE[line];

function renderSizes() {
  const grid = $("[data-sizes-grid]");
  if (!grid) return;
  const list = lineSizes();
  grid.style.setProperty("--cols-narrow", Math.ceil(list.length / 2));
  grid.innerHTML = list.map((tg) =>
    `<li class="sizes__cell${tg.it === sizeChoice ? " is-match" : ""}" data-size="${tg.it}">` +
    `<span class="sizes__it"><span class="sr-only">${esc(t("sizes.size"))} </span>${tg.it}</span>` +
    `<span class="sizes__cm">${rangeText(tg)}<span class="sr-only"> cm</span></span></li>`).join("");
  $$("[data-sizes-line]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.sizesLine === sizeLine)));
  const out = $("[data-sizes-out]");
  if (out) out.innerHTML = sizeMsg === "sizes.result" ? t(sizeMsg, { n: sizeChoice }) + ` <span class="sizes__hint">${esc(t("sizes.hint"))}</span>` : sizeMsg ? esc(t(sizeMsg, { min: lineSizes()[0].it, max: lineSizes().at(-1).it })) : "";
}

/* misura del piede (arrotondata al millimetro) → taglia del cui intervallo fa parte */
function sizeFor(footCm, line = sizeLine) {
  const f = Math.round(footCm * 10) / 10;
  const list = lineSizes(line);
  if (f < list[0].da - 1e-9) return "small";
  return list.find((tg) => f <= tg.a + 1e-9) ?? null;
}

function calcSize() {
  const v = sizeFoot;
  const ok = v != null && v >= 15 && v <= 40;
  const r = ok ? sizeFor(v) : null;
  const tg = r && r !== "small" ? r : null;
  sizeChoice = tg ? tg.it : null;
  sizeMsg = !ok ? "sizes.invalid" : r === "small" ? "sizes.tooSmall" : tg ? "sizes.result" : "sizes.tooBig";
  renderSizes();
  if (tg) $(`[data-size="${tg.it}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
}

function initSizes() {
  const form = $("[data-sizes-form]");
  if (!form) return;
  const input = $("#piede-cm", form);
  $$("[data-sizes-line]").forEach((b) => b.addEventListener("click", () => {
    sizeLine = b.dataset.sizesLine;
    if (sizeMsg) calcSize(); else renderSizes(); // se c'era già una misura, ricalcola per l'altra linea
  }));
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = parseFloat(String(input.value).replace(",", "."));
    sizeFoot = Number.isFinite(v) ? v : null;
    calcSize();
  });
}

/* ---------- ricerca: modelli e negozi ---------- */
let renderSearch = () => {};
function initSearch() {
  const input = $("#cerca-input");
  const out = $("#cerca-risultati");
  if (!input || !out) return;

  const render = () => {
    const q = input.value.trim().toLowerCase();
    if (q.length < 2) {
      out.innerHTML = `<p class="search__hint">${esc(t("search.hint"))}</p>`;
      return;
    }
    const models = MODELLI.filter((m) => `${m.nome} ${m.linea} ${t("line." + m.linea)} ${m.materiale}`.toLowerCase().includes(q));
    const stores = allStores.filter((s) => `${s.nome} ${s.indirizzo} ${s.regione}`.toLowerCase().includes(q));
    let html = "";
    if (models.length) {
      html += `<div class="search__group"><h3>${esc(t("search.models"))}</h3>` + models.map((m) =>
        `<a href="${lookbookHref()}" target="_blank" rel="noopener"><span>${esc(m.nome)} · ${esc(t("line." + m.linea))}</span><small>${esc(m.materiale)}</small></a>`).join("") + "</div>";
    }
    if (stores.length) {
      // nelle pagine senza elenco dei rivenditori il link porta alla pagina Rivenditori
      const here = Boolean($("[data-regions]"));
      html += `<div class="search__group"><h3>${esc(t("search.stores"))}</h3>` + stores.map((s) =>
        here ? `<a href="#${s.id}" data-goto-store="${s.id}"><span>${esc(s.nome)}</span><small>${esc(s.citta)}</small></a>`
             : `<a href="/rivenditori/#${s.id}"><span>${esc(s.nome)}</span><small>${esc(s.citta)}</small></a>`).join("") + "</div>";
    }
    out.innerHTML = html || `<p class="search__hint">${esc(t("search.none"))}</p>`;
  };
  renderSearch = render;

  input.addEventListener("input", render);
  out.addEventListener("click", (e) => {
    const a = e.target.closest("[data-goto-store]");
    if (!a) return;
    e.preventDefault();
    $(".search [data-close]").click();
    goToStores([a.dataset.gotoStore]);
  });
  render();
}

/* ---------- rivenditori: mappa, elenco e ricerca ---------- */
function storeHTML(s) {
  const links = [];
  if (s.telefono) links.push(`<a href="tel:${s.telefono.replace(/\s+/g, "")}">${esc(t("store.tel"))} ${esc(s.telefono)}</a>`);
  links.push(`<a href="${esc(s.mappa)}" target="_blank" rel="noopener">${esc(t("store.map"))}</a>`);
  if (s.shop) links.push(`<a class="is-shop" href="${esc(s.shop)}" target="_blank" rel="noopener">${esc(t("store.shop"))} ↗</a>`);
  return `<li class="store" id="${s.id}" data-s="${esc(`${s.nome} ${s.indirizzo} ${s.regione}`.toLowerCase())}">
    <h4>${esc(s.nome)}</h4><address>${esc(s.indirizzo)}</address>
    <div class="store__links">${links.join("")}</div></li>`;
}

function goToStores(ids) {
  const input = $("#riv-q");
  if (input && input.value) { input.value = ""; input.dispatchEvent(new Event("input")); }
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  ids.forEach((id, i) => {
    const li = document.getElementById(id);
    if (!li) return;
    li.closest("details").open = true;
    li.classList.add("is-flash");
    setTimeout(() => li.classList.remove("is-flash"), 2400);
        if (i === 0)
          requestAnimationFrame(() =>
            li.scrollIntoView({
              behavior: still ? "auto" : "smooth",
              block: "center",
            }),
          );
  });
}

function renderDealers() {
  const regionsEl = $("[data-regions]");
  if (!regionsEl) return;
  const count = $("[data-count]");
  if (count) count.textContent = allStores.length;

  const q = ($("#riv-q")?.value || "").trim();
  regionsEl.innerHTML = RIVENDITORI.map((r) => `
    <details class="region" data-region="${esc(r.regione.toLowerCase())}">
      <summary><span class="region__name">${esc(r.regione)}</span>
        <span class="region__n">${r.negozi.length} ${esc(t(r.negozi.length === 1 ? "dealers.store1" : "dealers.storeN"))}${PLUS}</span></summary>
      <ul>${r.negozi.map((n) => storeHTML({ ...n, regione: r.regione })).join("")}</ul>
    </details>`).join("");

  // mappa
  const byId = Object.fromEntries(allStores.map((s) => [s.id, s]));
  const dots = MAPPA.punti.map((d) => {
    const ss = d.ids.map((id) => byId[id]).filter(Boolean);
    const label = ss.map((s) => `${s.nome} (${s.citta})`).join(", ");
    if (ss.length === 1) {
      const s = ss[0];
      return `<a class="map__dot" href="${esc(s.shop || s.mappa)}" target="_blank" rel="noopener" aria-label="${esc(label)}"><title>${esc(label)}</title><circle r="7" cx="${d.x}" cy="${d.y}"/></a>`;
    }
    const group = t("map.group", { n: ss.length, list: label });
    return `<a class="map__dot" href="#${ss[0].id}" data-ids="${ss.map((s) => s.id).join(" ")}" aria-label="${esc(group)}"><title>${esc(label)}</title><circle r="12" cx="${d.x}" cy="${d.y}"/><text x="${d.x}" y="${d.y}">${ss.length}</text></a>`;
  }).join("");
  const cities = MAPPA.citta.map((c) => `<text class="map__city" x="${c.x}" y="${c.y}" text-anchor="${c.ancora}">${esc(c.nome)}</text>`).join("");
  $("[data-map]").innerHTML = `<svg viewBox="0 0 ${MAPPA.w} ${MAPPA.h}" role="img" aria-label="${esc(t("map.aria"))}"><path class="map__sky" d="${MAPPA.cielo}"/>${cities}${dots}</svg>
    <figcaption>${esc(t("map.caption"))}</figcaption>`;
  $$("[data-ids]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); goToStores(a.dataset.ids.split(" ")); }));

  if (q) $("#riv-q").dispatchEvent(new Event("input")); // riapplica un'eventuale ricerca in corso
}

function initDealers() {
  const regionsEl = $("[data-regions]");
  if (!regionsEl) return;
  const input = $("#riv-q");
  const count = $("[data-riv-count]");
  const empty = $("[data-riv-empty]");
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    let shown = 0;
    $$(".region", regionsEl).forEach((g) => {
      let any = false;
      $$(".store", g).forEach((li) => {
        const ok = !q || li.dataset.s.includes(q);
        li.hidden = !ok;
        if (ok) { any = true; shown++; }
      });
      g.hidden = Boolean(q) && !any;
      g.open = Boolean(q) && any;
    });
    count.textContent = q ? (shown === 1 ? t("dealers.found1") : t("dealers.foundN", { n: shown })) : "";
    empty.hidden = !(q && shown === 0);
  });
}

/* ---------- shop online ---------- */
function renderShops() {
  const list = $("[data-shops]");
  if (!list) return;
  const groups = new Map();
  allStores.filter((s) => s.shop).forEach((s) => {
    if (!groups.has(s.shop)) groups.set(s.shop, []);
    groups.get(s.shop).push(s);
  });
  const commonName = (ss) => {
    if (ss.length === 1) return ss[0].nome;
    const words = ss.map((s) => s.nome.split(" "));
    const out = [];
    for (let i = 0; i < words[0].length; i++) {
      if (words.every((w) => w[i] === words[0][i])) out.push(words[0][i]); else break;
    }
    return out.join(" ") || ss[0].nome;
  };
  list.innerHTML = [...groups.entries()].map(([url, ss]) => `
    <li class="shop"><a href="${esc(url)}" target="_blank" rel="noopener" aria-label="${esc(t("shops.go", { name: commonName(ss) }))}">
      <span class="shop__text">
        <span class="shop__region">${esc(ss[0].regione)}</span>
        <span class="shop__name">${esc(commonName(ss))}</span>
        <span class="shop__towns">${esc(t(ss.length > 1 ? "shops.inN" : "shops.in1"))}${esc(ss.map((s) => s.citta).join(" · "))}</span>
      </span>
      <span class="shop__go">${ARROW}</span>
    </a></li>`).join("");
}

/* ---------- catalogo "Shop online": modelli MonPiz → shop dei rivenditori ---------- */
let catLine = "tutti";   // filtro linea: tutti / donna / uomo
let catShop = "";        // filtro shop ("" = tutti)
const shopById = Object.fromEntries(SHOP_ONLINE.map((s) => [s.id, s]));

/* link alla ricerca del modello nello shop, con i parametri che dicono al rivenditore che il cliente arriva da MonPiz */
/* disponibilità letta ogni notte sugli shop Shopify (data/disponibilita.json); se manca, restano i link di ricerca */
let DISP = null;
const dispFor = (shopId, m) => { const s = DISP?.shop?.[shopId]; return s?.ok ? s.prodotti?.[m.slug] || null : null; };
// shop da mostrare per un modello: quelli dell'elenco, meno quelli dove risulta esaurito, più quelli dove risulta disponibile
function shopsFor(m) {
  let ids = [...m.shop];
  for (const id of Object.keys(DISP?.shop || {})) {
    const d = dispFor(id, m);
    if (!d || !shopById[id]) continue;
    if (d.disponibile && !ids.includes(id)) ids.push(id);
    if (!d.disponibile) ids = ids.filter((x) => x !== id);
  }
  return ids;
}
async function loadDisponibilita() {
  try {
    const r = await fetch("/data/disponibilita.json", { cache: "no-cache" });
    if (!r.ok) return;
    DISP = await r.json();
    renderShopCatalog();
  } catch {}
}

function shopLink(shop, model) {
  const d = dispFor(shop.id, model);
  const q = shop.alias?.[model.cerca] ?? model.cerca; // es. Rabanser: la Heritage si trova cercando "falcade"
  const url = new URL(d?.url || shop.cerca.replace("{q}", encodeURIComponent(q)));
  url.searchParams.set("utm_source", "monpiz.it");
  url.searchParams.set("utm_medium", "referral");
  url.searchParams.set("utm_campaign", "shop_online");
  url.searchParams.set("utm_content", model.slug);
  return url.href;
}

function renderShopCatalog() {
  const grid = $("[data-shopcat-grid]");
  if (!grid) return;
  const select = $("[data-shopcat-shop]");
  if (select) {
    select.innerHTML = `<option value="">${esc(t("shopcat.anyShop"))}</option>` +
      SHOP_ONLINE.map((sh) => `<option value="${sh.id}"${sh.id === catShop ? " selected" : ""}>${esc(sh.nome)}</option>`).join("");
  }
  $$("[data-shopcat-line]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.shopcatLine === catLine)));
  const list = CATALOGO_ONLINE
    .filter((m) => catLine === "tutti" || m.linea === catLine)
    .filter((m) => !catShop || shopsFor(m).includes(catShop))
    .sort((a, b) => (shopsFor(b).length > 0) - (shopsFor(a).length > 0)); // prima i modelli che si comprano online
  const lineName = (m) => t(m.linea === "donna" ? "sizes.women" : "sizes.men");
  const matName = (m) => m.materiale ? t(`mat.${m.materiale}`) : "";
  const colorsText = (m) => !m.colori.length ? "" : m.colori.length <= 3 ? m.colori.join(" · ") : t("shopcat.colors", { n: m.colori.length });
  grid.innerHTML = list.map((m) => {
    const full = `${m.modello}${m.materiale ? " " + matName(m) : ""} ${lineName(m)}`;
    const shops = shopsFor(m);
    const sizes = (sh) => { const d = dispFor(sh.id, m); return d?.disponibile && d.taglie.length ? d.taglie.join(" · ") : ""; };
    const buy = shops.length ? `
      <p class="shopcat__label">${esc(t("shopcat.buy"))}</p>
      <ul class="shopcat__buy">${shops.map((id) => shopById[id]).filter(Boolean).map((sh) => `
        <li><a class="${sh.id === catShop ? "is-on" : ""}${dispFor(sh.id, m) ? " is-checked" : ""}" href="${esc(shopLink(sh, m))}" target="_blank" rel="noopener"
          data-shop="${esc(sh.nome)}" data-model="${esc(full)}"
          aria-label="${esc(t(dispFor(sh.id, m) ? "shopcat.goProduct" : "shopcat.go", { model: full, shop: sh.nome }) + (sizes(sh) ? ". " + t("shopcat.sizes", { list: sizes(sh) }) : ""))}">${esc(sh.nome)} <span aria-hidden="true">↗</span>${sizes(sh) ? `<small class="shopcat__sizes" aria-hidden="true">${esc(sizes(sh))}</small>` : ""}</a></li>`).join("")}
      </ul>` : `
      <p class="shopcat__store">${esc(t("shopcat.inStore"))} <a href="/rivenditori/">${esc(t("shopcat.findStore"))} <span aria-hidden="true">→</span></a></p>`;
    return `
    <li class="coll-card shopcat__card${shops.length ? "" : " is-store"}" data-model="${m.slug}">
      <span class="coll-card__media">
        <img class="coll-card__img" src="/img/catalogo/${m.slug}.webp" alt="${esc(t("model.photo", { name: full }))}" loading="lazy">
        <span class="coll-card__num">${esc(lineName(m))}</span>
      </span>
      <span class="coll-card__info shopcat__info">
        <span class="coll-card__name">${esc(m.modello)}${m.materiale ? ` <em class="shopcat__mat">${esc(matName(m))}</em>` : ""}</span>
        ${m.colori.length ? `<span class="shopcat__colors">${esc(colorsText(m))}</span>` : ""}
      </span>
      <div class="shopcat__body">${buy}${shops.length ? `<button type="button" class="shopcat__more" data-goto="${m.slug}">${esc(t("shopcat.nShops", { n: shops.length }))} <span aria-hidden="true">→</span></button>` : ""}</div>
    </li>`;
  }).join("");
  const count = $("[data-shopcat-count]");
  if (count) count.textContent = t("shopcat.count", { n: list.length });
  const checked = $("[data-shopcat-checked]");
  if (checked && DISP?.aggiornato) {
    const ok = Object.keys(DISP.shop || {}).filter((id) => DISP.shop[id].ok && shopById[id]);
    const nomi = ok.map((id) => shopById[id].nome);
    // data della lettura più vecchia tra quelle usate (se di notte uno shop non risponde si usano i dati del giorno prima)
    const piuVecchia = ok.map((id) => DISP.shop[id].letto || DISP.aggiornato).sort()[0] || DISP.aggiornato;
    const when = new Date(piuVecchia).toLocaleDateString(getLang() === "en" ? "en-GB" : "it-IT", { day: "numeric", month: "long" });
    checked.textContent = nomi.length ? t("shopcat.checked", { shops: nomi.join(", "), date: when }) : "";
    checked.hidden = !nomi.length;
  }
}

/* ---------- vista a griglia da telefono (collezioni e shop online) ---------- */
function setView(v) {
  document.documentElement.dataset.layout = v;
  $$("button[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
  try { localStorage.setItem("monpiz-view", v); } catch {}
}
function initViewToggle() {
  if (!$("button[data-view]")) return;
  let v = "list";
  try { v = localStorage.getItem("monpiz-view") === "grid" ? "grid" : "list"; } catch {}
  setView(v);
  $$("button[data-view]").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  // nello shop, in griglia: "Da N shop →" torna alla vista grande su quella scheda
  document.addEventListener("click", (e) => {
    const go = e.target.closest?.("[data-goto]");
    if (!go) return;
    setView("list");
    $(`.shopcat__card[data-model="${go.dataset.goto}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  });
}

function initShopCatalog() {
  if (!$("[data-shopcat-grid]")) return;
  $$("[data-shopcat-line]").forEach((b) => b.addEventListener("click", () => { catLine = b.dataset.shopcatLine; renderShopCatalog(); }));
  $("[data-shopcat-shop]")?.addEventListener("change", (e) => { catShop = e.target.value; renderShopCatalog(); });
  loadDisponibilita();
}

/* ---------- comparsa dolce delle sezioni ---------- */
function initReveal() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
  const els = $$(".section-head, .tile__text, .details .wrap, .story__text, .dealers__intro, .shops__head, .help__text");
  els.forEach((el) => el.classList.add("reveal"));
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
  }), { rootMargin: "0px 0px -10% 0px" });
  els.forEach((el) => io.observe(el));
}

document.addEventListener("DOMContentLoaded", () => {
  initHeader();
  initHeroVideo();
  initPanels();
  initBackToTop();
  initDealers();
  initSearch();
  initLang();
  initSizes();
  initShopCatalog();
  initViewToggle();
  setLang(initialLang()); // traduce la pagina e disegna rivenditori, mappa e shop
  initConsent();          // banner cookie al primo accesso
  initTracking();         // registra i clic verso shop, rivenditori e contatti (solo con il consenso)
  // arrivo da un link a un negozio (es. /rivenditori/#negozio-marinotti): apre la regione e lo evidenzia
  const target = location.hash ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
  if (target?.classList.contains("store")) goToStores([target.id]);
  initReveal();
  const y = $("[data-year]");
  if (y) y.textContent = new Date().getFullYear();
});
