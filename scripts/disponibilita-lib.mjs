// Logica del controllo notturno della disponibilità (usata da scripts/disponibilita.mjs e dai test).
//
// Regole di sicurezza:
//  - uno shop che non risponde non blocca gli altri;
//  - se uno shop non risponde, o risponde con dati sospetti (all'improvviso nessun prodotto MonPiz,
//    oppure tutto esaurito in una notte), si riusano i suoi dati dell'ultima lettura buona,
//    purché abbiano al massimo MAX_ETA_GIORNI giorni; altrimenti per quello shop la pagina torna
//    ai link di ricerca (mai pulsanti nascosti per un dato dubbio).
import { abbina, isMonpiz } from "../js/abbina.js";

// shop da controllare.
//  Shopify: "collezione" = pagina che contiene solo MonPiz (più veloce); senza collezione si scorre
//           tutto il negozio e si tengono i prodotti con marca MonPiz.
//  PrestaShop (tipo "prestashop"): la ricerca in formato JSON dà l'elenco dei prodotti MonPiz,
//           poi la pagina di ogni prodotto dice quali taglie e colori sono disponibili.
export const SHOP_CONTROLLATI = [
  { id: "lagazoi", base: "https://shop-lagazoi.it", collezione: "monpiz" },
  { id: "stimm", base: "https://stimm.com" },
  { id: "mengotti", base: "https://mengotti-online.com" },
  { id: "livio", tipo: "prestashop", base: "https://www.liviosport.it", ricerca: "/it/ricerca?controller=search&s=mon+piz" },
  // Caneppele: la ricerca non trova MonPiz, la pagina del marchio sì (stessa risposta JSON di Livio)
  { id: "caneppele", tipo: "prestashop", base: "https://www.caneppele.it", ricerca: "/it/brand/262-monpiz" },
  // Rabanser: sito fatto su misura. Pagina del marchio → pagine modello → per ogni colore le misure in vendita
  { id: "rabanser", tipo: "rabanser", base: "https://www.rabanser.com", marca: "/it/monpiz/" },
];
export const MAX_ETA_GIORNI = 3;
export const AVVISO_COMMIT_GIORNI = 45; // GitHub sospende gli avvii programmati dopo 60 giorni senza commit
const GIORNO = 86_400_000;
const UA = "MonPiz-disponibilita/1.0 (+https://www.monpiz.it)";
const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

async function scarica(url, o, json) {
  for (let tentativo = 1; ; tentativo++) {
    try {
      const headers = { "User-Agent": UA, Accept: json ? "application/json" : "text/html" };
      if (json) headers["X-Requested-With"] = "XMLHttpRequest"; // PrestaShop risponde in JSON solo così
      const r = await fetch(url, { headers, signal: AbortSignal.timeout(o.timeoutMs) });
      if (r.status === 404) return null;
      if (r.status === 429 && tentativo <= 3) { await pausa(o.attesa429Ms * tentativo); continue; } // troppe richieste: aspetto
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      if (!json) return await r.text();
      if (!(r.headers.get("content-type") || "").includes("json")) throw new Error("risposta non JSON (piattaforma cambiata, shop chiuso con password o lettura bloccata)");
      const data = await r.json();
      if (!Array.isArray(data?.products)) throw new Error("JSON senza elenco prodotti");
      return data;
    } catch (e) {
      const msg = e.name === "TimeoutError" ? `nessuna risposta entro ${o.timeoutMs / 1000} s` : e.message;
      if (tentativo >= 2) throw new Error(msg);
      await pausa(o.pausaMs * 3);
    }
  }
}

const getJson = (url, o) => scarica(url, o, true);
const getText = (url, o) => scarica(url, o, false);

export async function leggiShop(shop, opzioni = {}) {
  const o = { timeoutMs: 25_000, pausaMs: 800, attesa429Ms: 5_000, maxPagine: 80, ...opzioni };
  if (shop.tipo === "prestashop") return leggiPrestashop(shop, o);
  if (shop.tipo === "rabanser") return leggiRabanser(shop, o);
  const percorsi = shop.collezione ? [`/collections/${shop.collezione}/products.json`, "/products.json"] : ["/products.json"];
  for (const percorso of percorsi) {
    const tutti = [];
    let esiste = false;
    for (let page = 1; page <= o.maxPagine; page++) {
      const data = await getJson(`${shop.base}${percorso}?limit=250&page=${page}`, o);
      if (!data) break; // 404: collezione inesistente → provo l'elenco completo
      esiste = true;
      tutti.push(...data.products);
      if (data.products.length < 250) break;
      await pausa(o.pausaMs); // con calma: è lo shop di un rivenditore
    }
    if (esiste) return percorso === "/products.json" ? tutti.filter(isMonpiz) : tutti;
  }
  throw new Error("elenco prodotti non trovato (404)");
}

/* ---------- PrestaShop (Livio Sport) ---------- */
const decodifica = (s) => String(s).replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** dalla pagina prodotto: { taglie: {id: "41"}, colori: {id: "SENAPE"}, disponibili: {idCombinazione: {"1": idTaglia, "2": idColore}}, categoria } */
export function leggiPaginaPrestashop(html) {
  if (!html) return null;
  const gruppo = (n, etichetta) => {
    const out = {};
    const re = new RegExp(`name="group\\[${n}\\]" value="(\\d+)"[^>]*>[\\s\\S]{0,400}?${etichetta}`, "g");
    for (const m of html.matchAll(re)) out[m[1]] = decodifica(m[2]).trim();
    return out;
  };
  const taglie = gruppo(1, '<span class="radio-label">([^<]+)</span>');
  const colori = gruppo(2, '<span class="sr-only">([^<]+)</span>');
  // modulo "outofstockdisabler" di Livio: elenca solo le combinazioni taglia/colore disponibili
  const m = html.match(/updateCombinations\((\{[^;]*?\})\);/);
  let disponibili = null;
  try { disponibili = m ? JSON.parse(m[1]) : null; } catch { disponibili = null; }
  const cat = html.match(/category&quot;:&quot;([^&]+)&quot;/);
  if (!Object.keys(taglie).length || !disponibili) return null;
  return { taglie, colori, disponibili, categoria: cat ? cat[1] : "" };
}

// donna/uomo: Livio non lo scrive nel nome. Prima le misure (donna 36–41, uomo 40–46), poi la categoria.
function lineaPrestashop(misure, categoria) {
  const n = misure.map((t) => parseFloat(String(t).replace(",", "."))).filter((x) => x > 30 && x < 50);
  if (n.length) {
    const min = Math.min(...n), max = Math.max(...n);
    if (max <= 41 && min < 40) return "donna";
    if (min >= 40 && max >= 42) return "uomo";
  }
  return /donna|women/.test(categoria || "") ? "donna" : /uomo|men/.test(categoria || "") ? "uomo" : "";
}

/** trasforma un prodotto PrestaShop (ricerca + pagina) nello stesso formato dei prodotti Shopify */
export function prodottoPrestashop(p, pagina, attributiRicerca) {
  const base = String(p.url || "").split("#")[0];
  const urlCombinazione = (id) => base.replace(/\/p-(\d+)-\d+-/, `/p-$1-${id}-`);
  const titolo = (linea) => `${p.name}${linea ? ` ${linea}` : ""}`;
  const prodotto = { title: "", handle: p.link_rewrite || String(p.id_product), vendor: p.manufacturer_name || "", url: base,
    options: [{ name: "Colore", values: [] }, { name: "Taglia", values: [] }], variants: [] };
  if (pagina) {
    const disp = new Map(Object.entries(pagina.disponibili).map(([idComb, g]) => [`${g["1"]}|${g["2"] ?? ""}`, idComb]));
    const colori = Object.keys(pagina.colori).length ? pagina.colori : { "": (p.main_variants?.[0]?.name || "") };
    // taglie in ordine di misura (gli id di PrestaShop non lo sono): il link della scheda va alla taglia più piccola disponibile
    const taglie = Object.entries(pagina.taglie).sort((a, b) => parseFloat(a[1]) - parseFloat(b[1]));
    for (const [idC, colore] of Object.entries(colori)) for (const [idT, taglia] of taglie) {
      const comb = disp.get(`${idT}|${idC}`) ?? (idC === "" ? disp.get(`${idT}|`) : undefined);
      prodotto.variants.push({ id: comb ?? null, title: `${colore} / ${taglia}`, option1: colore, option2: taglia,
        available: comb != null, url: comb != null ? urlCombinazione(comb) : null });
    }
    prodotto.title = titolo(lineaPrestashop(Object.values(pagina.taglie), pagina.categoria));
  } else {
    // pagina non leggibile: uso il riassunto della ricerca (disponibilità per taglia, senza il dettaglio del colore)
    // il gruppo delle taglie: quello con nomi da misura (Livio lo chiama 1, Caneppele 21)
    const gruppi = Object.values(attributiRicerca || {}).map((g) => Object.values(g || {}));
    const taglie = gruppi.find((g) => g.length && g.every((a) => /^\d{2}([.,]5)?$/.test(String(a.attribute_name).trim()))) || [];
    if (!taglie.length) return null;
    const colore = p.main_variants?.length === 1 ? p.main_variants[0].name : "";
    for (const a of taglie) prodotto.variants.push({ id: null, title: `${colore} / ${a.attribute_name}`, option1: colore, option2: a.attribute_name,
      available: Number(a.attribute_available) > 0, url: null });
    prodotto.title = titolo(lineaPrestashop(taglie.map((a) => a.attribute_name), p.category || ""));
  }
  prodotto.options[0].values = [...new Set(prodotto.variants.map((v) => v.option1))];
  prodotto.options[1].values = [...new Set(prodotto.variants.map((v) => v.option2))];
  return prodotto;
}

async function leggiPrestashop(shop, o) {
  const trovati = [];
  for (let page = 1; page <= 10; page++) {
    const data = await getJson(`${shop.base}${shop.ricerca}${shop.ricerca.includes("?") ? "&" : "?"}page=${page}`, o);
    if (!data) throw new Error("ricerca non trovata (404)");
    for (const p of data.products) trovati.push({ p, attributi: data.productAttributes?.[p.id_product] });
    if (page >= (data.pagination?.pages_count || 1)) break;
    await pausa(o.pausaMs);
  }
  const prodotti = [];
  for (const { p, attributi } of trovati) {
    if (!/mon ?piz/i.test(`${p.manufacturer_name} ${p.name}`)) continue;
    let pagina = null;
    try { pagina = leggiPaginaPrestashop(await getText(String(p.url).split("#")[0], o)); } catch { pagina = null; }
    const prodotto = prodottoPrestashop(p, pagina, attributi);
    if (prodotto) prodotti.push(prodotto);
    await pausa(o.pausaMs);
  }
  return prodotti;
}

/* ---------- Rabanser (sito su misura) ---------- */
/** pagina modello Rabanser → un prodotto per colore, con le misure in vendita (il sito elenca solo quelle) */
export function leggiPaginaRabanser(html, url) {
  const prodotti = [];
  const ids = [...new Set([...html.matchAll(/id="colorAddCartMiusure(\d+)"/g)].map((m) => m[1]))];
  for (const id of ids) {
    const titolo = html.match(new RegExp(`id="main-image${id}"[^>]*title="([^"]+)"`))?.[1]
      || html.match(new RegExp(`title="([^"]+)"[^>]*id="main-image${id}"`))?.[1];
    if (!titolo) continue;
    const i = html.indexOf(`id="colorAddCartMiusure${id}"`);
    const blocco = html.slice(i, html.indexOf("end colorAddCartMiusure", i));
    const misure = [...blocco.matchAll(/class="div_prodotto_taglie[^"]*"[^>]*>\s*(\d{2}(?:[.,]5)?)\s*</g)].map((m) => m[1]);
    // link: la pagina del modello (Rabanser non ha un indirizzo per colore)
    const variants = misure.length
      ? misure.map((t, n) => ({ id: `${id}-${n}`, title: t, option1: t, available: true, url }))
      : [{ id: `${id}-0`, title: "", option1: null, available: false, url }]; // colore senza misure: esaurito
    // materiale della tomaia scritto nella scheda: utile solo quando dice camoscio o cavallino
    // (per la pelle Rabanser scrive "Pelle" anche per crosta e Dakar, quindi non aiuta)
    const iFoto = html.indexOf(`id="main-image${id}"`);
    const tomaia = iFoto >= 0 && iFoto < i ? html.slice(iFoto, i).match(/<b>Tomaia<\/b><br>\s*([^<]+)/)?.[1]?.trim() : "";
    const extra = /camoscio|cavallino/i.test(tomaia || "") ? ` ${tomaia.toLowerCase()}` : "";
    prodotti.push({ title: decodifica(titolo) + extra, handle: `rabanser-${id}`, vendor: "Monpiz", url,
      options: [{ name: "Taglia", values: misure }], variants });
  }
  return prodotti;
}

async function leggiRabanser(shop, o) {
  const marca = await getText(`${shop.base}${shop.marca}`, o);
  if (!marca) throw new Error("pagina del marchio non trovata (404)");
  const modelli = [...new Set([...marca.matchAll(/href="(\/it\/monpiz\/[^"\/]+\/)"/g)].map((m) => m[1]))];
  if (!modelli.length) throw new Error("nessun modello nella pagina del marchio (sito cambiato?)");
  const prodotti = [];
  for (const percorso of modelli) {
    await pausa(o.pausaMs);
    const html = await getText(`${shop.base}${percorso}`, o);
    if (html) prodotti.push(...leggiPaginaRabanser(html, `${shop.base}${percorso}`));
  }
  if (!prodotti.length) throw new Error("pagine modello senza misure (sito cambiato?)");
  return prodotti;
}

const disponibili = (s) => Object.values(s?.prodotti || {}).filter((p) => p.disponibile).length;

/** confronto con l'ultima lettura buona: restituisce il motivo se i dati di oggi sono sospetti */
export function sospetto(oggi, ieri) {
  if (!ieri?.ok) return null;
  if ((ieri.trovati || 0) >= 3 && oggi.trovati === 0) return `ieri ${ieri.trovati} prodotti MonPiz, oggi nessuno`;
  if (disponibili(ieri) >= 3 && disponibili(oggi) === 0) return `ieri ${disponibili(ieri)} modelli disponibili, oggi tutti esauriti`;
  return null;
}

/**
 * Controlla tutti gli shop. Non lancia mai errori: ogni shop finisce in uno di questi stati
 *   { ok: true, letto, trovati, prodotti, nonAbbinati }              dati di oggi
 *   { ok: true, letto (vecchio), …, riusato: "motivo" }               dati dell'ultima lettura buona
 *   { ok: false, errore }                                             la pagina usa i link di ricerca
 */
export async function controlla({ shops = SHOP_CONTROLLATI, catalogo, manuali = {}, precedente = null, ora = new Date(), opzioni = {} }) {
  const risultato = { aggiornato: ora.toISOString(), shop: {} };
  for (const shop of shops) {
    const ieri = precedente?.shop?.[shop.id];
    const letturaIeri = ieri?.ok ? new Date(ieri.letto || precedente.aggiornato) : null;
    const ieriFresco = letturaIeri && !isNaN(letturaIeri) && ora - letturaIeri <= MAX_ETA_GIORNI * GIORNO;
    let oggi = null, problema = null;
    try {
      const prodotti = await leggiShop(shop, opzioni);
      oggi = { ok: true, letto: ora.toISOString(), trovati: prodotti.length, ...abbina(prodotti, catalogo, shop.base, manuali[shop.id] || {}) };
      problema = sospetto(oggi, ieri);
    } catch (e) {
      problema = `non letto: ${e.message || e}`;
    }
    if (!problema) risultato.shop[shop.id] = oggi;
    else if (ieriFresco) risultato.shop[shop.id] = { ...ieri, riusato: problema };
    else risultato.shop[shop.id] = { ok: false, errore: problema, ...(oggi ? { nonAbbinati: oggi.nonAbbinati } : {}) };
  }
  return risultato;
}

/** riepilogo leggibile (pagina del giro su GitHub Actions) + avvisi da evidenziare */
export function riepilogo(risultato, { nomi = {}, ultimoCommit = null, ora = new Date() } = {}) {
  const righe = ["## Disponibilità MonPiz sugli shop Shopify", ""], avvisi = [];
  const data = (iso) => new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", timeZone: "Europe/Rome" });
  for (const [id, s] of Object.entries(risultato.shop)) {
    const nome = nomi[id] || id;
    righe.push(`### ${nome}`);
    if (!s.ok) {
      righe.push(`⚠️ ${s.errore} — sul sito restano i link di ricerca`);
      avvisi.push(`${nome}: ${s.errore} (sul sito restano i link di ricerca)`);
    } else {
      if (s.riusato) {
        righe.push(`⚠️ ${s.riusato} — uso i dati del ${data(s.letto)}`);
        avvisi.push(`${nome}: ${s.riusato} (uso i dati del ${data(s.letto)})`);
      }
      righe.push(`${s.trovati} prodotti MonPiz letti · ${Object.keys(s.prodotti).length} schede abbinate · ${disponibili(s)} disponibili`);
      for (const [slug, p] of Object.entries(s.prodotti)) righe.push(`- ${p.disponibile ? "✅" : "❌"} ${slug}${p.taglie.length ? ` (taglie ${p.taglie.join(", ")})` : ""}`);
    }
    for (const n of s.nonAbbinati || []) righe.push(`- ⚠️ non abbinato: [${n.titolo}](${n.url}) — ${n.motivo}`);
    righe.push("");
  }
  if (ultimoCommit) {
    const giorni = Math.floor((ora - new Date(ultimoCommit)) / GIORNO);
    if (giorni >= AVVISO_COMMIT_GIORNI) {
      const a = `Ultimo commit ${giorni} giorni fa: GitHub sospende il controllo notturno dopo 60 giorni senza commit. Basta un push qualsiasi (o riattivarlo da Actions).`;
      righe.push(`⚠️ ${a}`, "");
      avvisi.push(a);
    }
  }
  return { testo: righe.join("\n"), avvisi };
}
