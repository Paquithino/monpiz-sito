// Controllo notturno: prove contro un finto shop Shopify acceso sul momento.
// Simula i problemi che possono capitare ogni notte: shop lento, errori, troppe richieste,
// risposta non JSON, collezione sparita, shop vuoto o "tutto esaurito", e verifica che
// uno shop rotto non blocchi gli altri e che si riusino i dati di ieri solo se recenti.
import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { readFile, mkdtemp } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CATALOGO_ONLINE } from "../js/data.js";
import { controlla, riepilogo, leggiShop } from "../scripts/disponibilita-lib.mjs";

test.describe.configure({ mode: "serial" });

const ORA = new Date("2026-12-19T03:23:00Z");
const giorniFa = (n) => new Date(ORA - n * 86_400_000).toISOString();
const OPZ = { timeoutMs: 400, pausaMs: 0, attesa429Ms: 10 };

const variante = (id, taglia, available) => ({ id, title: String(taglia), option1: String(taglia), available });
const prodotto = (handle, title, disp = [38, 40]) => ({
  handle, title, vendor: "MonPiz", options: [{ name: "Taglia", values: ["37", "38", "39", "40"] }],
  variants: [37, 38, 39, 40].map((t, i) => variante(i + 1, t, disp.includes(t))),
});
const MONPIZ = [
  prodotto("monpiz-cortina-pelle-martellata-women", "Cortina Pelle Martellata women"),
  prodotto("monpiz-cortina-dakar-w", "Cortina Dakar Wmn", [37]),
  prodotto("monpiz-falcade-hammered-leather-m", "Falcade Hammered Leather Man", [42]),
];
const altri = (n) => Array.from({ length: n }, (_, i) => ({ handle: `giacca-${i}`, title: `Giacca ${i}`, vendor: "Altra marca", options: [], variants: [] }));

// finto Livio Sport (PrestaShop): ricerca e pagina Dakar sono estratti delle risposte vere
const LIVIO_RICERCA = readFileSync(new URL("./fixtures/livio-ricerca.json", import.meta.url), "utf8");
const LIVIO_DAKAR = readFileSync(new URL("./fixtures/livio-dakar.html", import.meta.url), "utf8");
const RABANSER_CORTINA = readFileSync(new URL("./fixtures/rabanser-cortina.html", import.meta.url), "utf8");
// pagina Falcade Cavallino nello stesso formato: 3 colori, disponibili solo Mokka 37–38 e Bianco/Nero 36
const pagina = (taglie, colori, comb) => `<div data-product="{&quot;category&quot;:&quot;scarpe-donna&quot;}"></div>
<ul id="group_1">${Object.entries(taglie).map(([id, t]) => `<li><label><input class="input-radio" type="radio" data-product-attribute="1" name="group[1]" value="${id}">
<span class="radio-label">${t}</span></label></li>`).join("")}</ul>
<ul id="group_2">${Object.entries(colori).map(([id, c]) => `<li><label><input class="input-color" type="radio" data-product-attribute="2" name="group[2]" value="${id}">
<span class="color"><span class="sr-only">${c}</span></span></label></li>`).join("")}</ul>
<script>window.combinationManager.updateCombinations(${JSON.stringify(comb)});</script>`;
const LIVIO_CAVALLINO = pagina({ 64: "36", 69: "37", 27: "38", 29: "39", 31: "40" }, { 3958: "BIANCO/NERO", 7426: "MOKKA", 7427: "NUTELLA" },
  { 285040: { 1: "64", 2: "3958" }, 285046: { 1: "69", 2: "7426" }, 285047: { 1: "27", 2: "7426" } });

// finto shop: il primo pezzo dell'indirizzo sceglie come si comporta
let server, BASE, richieste = {};
test.beforeAll(async () => {
  server = createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const [, modo, ...resto] = u.pathname.split("/");
    const percorso = "/" + resto.join("/");
    const page = +(u.searchParams.get("page") || 1);
    richieste[modo] = (richieste[modo] || 0) + 1;
    const json = (obj, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
    switch (modo) {
      case "ok": return percorso.startsWith("/collections/monpiz/") ? json({ products: MONPIZ }) : json({ products: [] });
      case "pagine": // 260 prodotti: il MonPiz è sulla seconda pagina
        return json({ products: page === 1 ? altri(250) : page === 2 ? [...altri(7), ...MONPIZ] : [] });
      case "senzacollezione": return percorso.startsWith("/collections/") ? json({ errors: "Not Found" }, 404) : json({ products: [...altri(5), ...MONPIZ] });
      case "errore": return json({ errors: "boom" }, 500);
      case "troppe": return richieste[modo] === 1 ? json({ errors: "Too many" }, 429) : json({ products: MONPIZ });
      case "html": res.writeHead(200, { "content-type": "text/html" }); return res.end("<html>Shop chiuso, inserisci la password</html>");
      case "lento": return setTimeout(() => json({ products: MONPIZ }), 1500);
      case "vuoto": return json({ products: [] });
      case "esaurito": return json({ products: MONPIZ.map((p) => ({ ...p, variants: p.variants.map((v) => ({ ...v, available: false })) })) });
      case "caneppele": // pagina del marchio senza prodotti online
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ products: [], productAttributes: [], pagination: { pages_count: 1, total_items: 0 } }));
      case "rabanser":
        res.writeHead(200, { "content-type": "text/html" });
        if (percorso === "/it/monpiz/") return res.end('<a href="/it/monpiz/cortina/">Cortina</a> <a href="/it/monpiz/campiglio/">Campiglio</a> <a href="/it/monpiz/">Monpiz</a>');
        if (percorso === "/it/monpiz/cortina/") return res.end(RABANSER_CORTINA);
        return res.end("<html>pagina senza misure</html>");
      case "rabanserrifatto":
        res.writeHead(200, { "content-type": "text/html" }); return res.end("<html>nuovo sito</html>");
      case "liviohtml": res.writeHead(200, { "content-type": "text/html" }); return res.end("<html>sito rifatto</html>");
      case "livio":
        if (percorso.startsWith("/it/ricerca")) {
          if (req.headers["x-requested-with"] !== "XMLHttpRequest") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<html>ricerca</html>"); }
          res.writeHead(200, { "content-type": "application/json" }); return res.end(LIVIO_RICERCA.replaceAll("{BASE}", `${BASE}/livio`));
        }
        res.writeHead(percorso.includes("p-242885-") ? 404 : 200, { "content-type": "text/html" });
        if (percorso.includes("p-244633-")) return res.end(LIVIO_DAKAR);
        if (percorso.includes("p-244658-")) return res.end(LIVIO_CAVALLINO);
        return res.end("<html>pagina cambiata, niente combinazioni</html>"); // Ortisei: si usa il riassunto della ricerca
      case "precedente": { // il file pubblicato "ieri", rispetto all'ora vera (lo script completo usa l'orologio reale)
        const ieri = new Date(Date.now() - 86_400_000).toISOString();
        return json({ aggiornato: ieri, shop: { a: statoIeri(ieri) } });
      }
      default: return json({ errors: "Not Found" }, 404);
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  BASE = `http://127.0.0.1:${server.address().port}`;
});
test.afterAll(() => server?.close());
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "prove dello script: una volta basta");
  richieste = {};
});

const shop = (id, modo, extra = {}) => ({ id, base: `${BASE}/${modo}`, ...extra });
const corri = (shops, precedente = null) => controlla({ shops, catalogo: CATALOGO_ONLINE, precedente, ora: ORA, opzioni: OPZ });

// "ieri": lettura buona con 3 prodotti, tutti disponibili
const statoIeri = (letto) => ({ ok: true, letto, trovati: 3, nonAbbinati: [], prodotti: {
  "donna-cortina-pelle-martellata-bianco": { url: "https://ieri/1", disponibile: true, taglie: ["38"] },
  "donna-cortina-dakar-testa-di-moro": { url: "https://ieri/2", disponibile: true, taglie: ["37"] },
  "uomo-falcade-pelle-martellata-testa-di-moro": { url: "https://ieri/3", disponibile: true, taglie: ["42"] },
} });
const IERI = { aggiornato: giorniFa(1), shop: { a: statoIeri(giorniFa(1)) } };

test.describe("Controllo notturno contro un finto shop Shopify", () => {
  test("lettura normale dalla collezione MonPiz", async () => {
    const r = await corri([shop("a", "ok", { collezione: "monpiz" })]);
    expect(r.shop.a).toMatchObject({ ok: true, trovati: 3, letto: ORA.toISOString() });
    expect(r.shop.a.prodotti["donna-cortina-pelle-martellata-bianco"]).toMatchObject({ disponibile: true, taglie: ["38", "40"] });
    expect(r.shop.a.prodotti["donna-cortina-pelle-martellata-bianco"].url).toBe(`${BASE}/ok/products/monpiz-cortina-pelle-martellata-women`);
  });

  test("più pagine di prodotti: legge anche la seconda e tiene solo MonPiz", async () => {
    const p = await leggiShop(shop("a", "pagine"), OPZ);
    expect(p.map((x) => x.handle)).toEqual(MONPIZ.map((x) => x.handle));
    expect(richieste.pagine).toBe(2);
  });

  test("collezione sparita: passa all'elenco completo", async () => {
    const r = await corri([shop("a", "senzacollezione", { collezione: "monpiz" })]);
    expect(r.shop.a).toMatchObject({ ok: true, trovati: 3 });
  });

  test("troppe richieste (429): aspetta e riprova", async () => {
    const r = await corri([shop("a", "troppe")]);
    expect(r.shop.a.ok).toBe(true);
    expect(richieste.troppe).toBe(2);
  });

  for (const [modo, motivo] of [["errore", /HTTP 500/], ["html", /non JSON/], ["lento", /nessuna risposta/], ["sparito", /404/]]) {
    test(`shop ${modo}: senza dati di ieri torna ai link di ricerca`, async () => {
      const r = await corri([shop("a", modo)]);
      expect(r.shop.a.ok).toBe(false);
      expect(r.shop.a.errore).toMatch(motivo);
    });
  }

  test("uno shop rotto non blocca gli altri", async () => {
    const r = await corri([shop("a", "errore"), shop("b", "ok", { collezione: "monpiz" }), shop("c", "lento")]);
    expect(r.shop.a.ok).toBe(false);
    expect(r.shop.b).toMatchObject({ ok: true, trovati: 3 });
    expect(r.shop.c.ok).toBe(false);
  });

  test("shop che non risponde: riusa i dati di ieri", async () => {
    const r = await corri([shop("a", "errore")], IERI);
    expect(r.shop.a).toMatchObject({ ok: true, letto: giorniFa(1), riusato: expect.stringMatching(/HTTP 500/) });
    expect(r.shop.a.prodotti["donna-cortina-pelle-martellata-bianco"].url).toBe("https://ieri/1");
  });

  test("dati di ieri troppo vecchi (più di 3 giorni): non li usa", async () => {
    const r = await corri([shop("a", "errore")], { aggiornato: giorniFa(4), shop: { a: statoIeri(giorniFa(4)) } });
    expect(r.shop.a.ok).toBe(false);
  });

  test("riuso ripetuto: l'età conta dalla lettura vera, non dall'ultimo riuso", async () => {
    // ieri il sito usava già dati riusati di 3,5 giorni fa → oggi sono troppo vecchi
    const r = await corri([shop("a", "errore")], { aggiornato: giorniFa(1), shop: { a: { ...statoIeri(giorniFa(3.5)), riusato: "x" } } });
    expect(r.shop.a.ok).toBe(false);
  });

  test("freno: all'improvviso nessun prodotto MonPiz → dati sospetti, tiene ieri", async () => {
    const r = await corri([shop("a", "vuoto")], IERI);
    expect(r.shop.a).toMatchObject({ ok: true, riusato: expect.stringMatching(/oggi nessuno/) });
  });

  test("freno: tutto esaurito in una notte → dati sospetti, tiene ieri", async () => {
    const r = await corri([shop("a", "esaurito")], IERI);
    expect(r.shop.a.riusato).toMatch(/tutti esauriti/);
  });

  test("freno senza dati di ieri recenti: non nasconde pulsanti, torna alla ricerca", async () => {
    const r = await corri([shop("a", "esaurito")], { aggiornato: giorniFa(5), shop: { a: statoIeri(giorniFa(5)) } });
    expect(r.shop.a).toMatchObject({ ok: false, errore: expect.stringMatching(/tutti esauriti/) });
  });

  test("shop vuoto senza storia: accettato (nuovo shop o MonPiz non ancora caricato)", async () => {
    const r = await corri([shop("a", "vuoto")]);
    expect(r.shop.a).toMatchObject({ ok: true, trovati: 0, prodotti: {} });
  });

  test("riepilogo: avvisi per shop non letti e per i 60 giorni di GitHub", async () => {
    const r = await corri([shop("a", "errore"), shop("b", "ok", { collezione: "monpiz" })], IERI);
    const vecchio = riepilogo(r, { nomi: { a: "Shop A" }, ultimoCommit: giorniFa(50), ora: ORA });
    expect(vecchio.testo).toContain("✅ donna-cortina-pelle-martellata-bianco (taglie 38, 40)");
    expect(vecchio.avvisi.join("\n")).toMatch(/Shop A: non letto: HTTP 500 \(uso i dati del/);
    expect(vecchio.avvisi.join("\n")).toMatch(/50 giorni fa/);
    expect(riepilogo(r, { ultimoCommit: giorniFa(10), ora: ORA }).avvisi.join("\n")).not.toMatch(/giorni fa/);
  });

  test("lo script completo scrive sempre il file, anche con tutto rotto", async () => {
    const dir = await mkdtemp(join(tmpdir(), "disp-"));
    const out = join(dir, "disponibilita.json");
    const env = { ...process.env, PRECEDENTE_URL: `${BASE}/precedente/`, DISPONIBILITA_OPZIONI: JSON.stringify(OPZ),
      DISPONIBILITA_SHOPS: JSON.stringify([shop("a", "errore"), shop("b", "html")]), GITHUB_STEP_SUMMARY: "" };
    const { code, stdout } = await new Promise((resolve) => execFile(process.execPath, ["scripts/disponibilita.mjs", out], { env },
      (err, stdout) => resolve({ code: err?.code ?? 0, stdout })));
    expect(code).toBe(0);
    const j = JSON.parse(await readFile(out, "utf8"));
    expect(j.shop.a.riusato).toMatch(/HTTP 500/); // "a" aveva dati di ieri sul sito
    expect(j.shop.b.ok).toBe(false);              // "b" no: link di ricerca
    expect(stdout).toContain("::warning::");
  });
});

test.describe("Controllo notturno: Livio Sport (PrestaShop)", () => {
  const livio = () => ({ id: "livio", tipo: "prestashop", base: `${BASE}/livio`, ricerca: "/it/ricerca?controller=search&s=mon+piz" });

  test("ricerca + pagine prodotto: taglie disponibili per colore e link alla combinazione", async () => {
    const r = await corri([livio()]);
    const p = r.shop.livio.prodotti;
    expect(r.shop.livio).toMatchObject({ ok: true, trovati: 4 });
    // Cortina Dakar senape (pagina vera): il 43 è esaurito
    expect(p["uomo-cortina-dakar-sneape"]).toEqual({ disponibile: true, taglie: ["41", "42", "44"],
      url: `${BASE}/livio/it/p-244633-284888-mon-piz-cortina-dakar-pedula-fodera-vitello.html` });
    // Falcade Cavallino: Livio scrive "MOKKA" e "BIANCO/NERO", il catalogo "Moka" e "Bianco Nera"
    expect(p["donna-falcade-cavallino-moka"]).toMatchObject({ disponibile: true, taglie: ["37", "38"] });
    expect(p["donna-falcade-cavallino-moka"].url).toContain("/p-244658-285046-");
    expect(p["donna-falcade-cavallino-bianco-nera"]).toMatchObject({ disponibile: true, taglie: ["36"] });
    expect(p["donna-falcade-cavallino-nutella"].disponibile).toBe(false);
    // pagina che non risponde (404): si usa il riassunto della ricerca
    expect(p["donna-anfibio-stringato"]).toMatchObject({ disponibile: true, taglie: ["39"] });
    // Ortisei da uomo (misure 41–44) non è nel catalogo: segnalato, non abbinato a caso
    expect(r.shop.livio.nonAbbinati.map((n) => n.titolo).join()).toMatch(/ORTISEI/);
  });

  test("ricerca che non risponde in JSON: per Livio restano i link di ricerca", async () => {
    const r = await corri([{ ...livio(), base: `${BASE}/liviohtml` }]);
    expect(r.shop.livio).toMatchObject({ ok: false, errore: expect.stringMatching(/non JSON/) });
  });
});

test.describe("Controllo notturno: Caneppele e Rabanser", () => {
  test("Caneppele: pagina del marchio vuota = letto, nessun prodotto online", async () => {
    const r = await corri([{ id: "caneppele", tipo: "prestashop", base: `${BASE}/caneppele`, ricerca: "/it/brand/262-monpiz" }]);
    expect(r.shop.caneppele).toMatchObject({ ok: true, trovati: 0, prodotti: {} });
  });

  test("Rabanser: marchio → modelli → misure per colore (pagina vera della Cortina)", async () => {
    const r = await corri([{ id: "rabanser", tipo: "rabanser", base: `${BASE}/rabanser`, marca: "/it/monpiz/" }]);
    const p = r.shop.rabanser.prodotti;
    expect(r.shop.rabanser.ok).toBe(true);
    // "crosta" = suede; donna perché le misure vanno dal 37 al 40
    expect(p["donna-cortina-suede-aneto"]).toMatchObject({ disponibile: true, taglie: ["37", "38", "39", "40"], url: `${BASE}/rabanser/it/monpiz/cortina/` });
    expect(p["donna-cortina-pelle-martellata-bianco"].taglie).toEqual(["37", "38", "40"]);
    expect(p["uomo-cortina-dakar-sneape"].taglie).toEqual(["42"]);
    // "sesamo" non è un colore del catalogo: segnalato
    expect(r.shop.rabanser.nonAbbinati.map((n) => n.titolo)).toContain("Monpiz Cortina sesamo marrone");
  });

  test("Rabanser rifatto (nessun modello trovato): torna ai link di ricerca", async () => {
    const r = await corri([{ id: "rabanser", tipo: "rabanser", base: `${BASE}/rabanserrifatto`, marca: "/it/monpiz/" }]);
    expect(r.shop.rabanser).toMatchObject({ ok: false, errore: expect.stringMatching(/sito cambiato/) });
  });
});
