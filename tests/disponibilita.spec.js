// Disponibilità sugli shop Shopify: abbinamento prodotti → schede e uso nella pagina Shop online.
import { test, expect } from "@playwright/test";
import { abbina } from "../js/abbina.js";
import { CATALOGO_ONLINE } from "../js/data.js";

const BASE = "https://shop-lagazoi.it";
const taglie = (id0, colore, disp) => [37, 38, 39, 40].map((t, i) => ({
  id: id0 + i, title: colore ? `${colore} / ${t}` : String(t),
  option1: colore ?? String(t), option2: colore ? String(t) : null, available: disp.includes(t),
}));
const opzioni = (colori) => colori ? [{ name: "Colore", values: colori }, { name: "Taglia", values: ["37", "38", "39", "40"] }] : [{ name: "Taglia", values: ["37", "38", "39", "40"] }];

// prodotti come li scrive Shopify (/products.json), titoli presi da shop-lagazoi.it
const PRODOTTI = [
  { title: "Cortina Pelle Martellata women pedula", handle: "monpiz-cortina-pelle-martellata-women", vendor: "MonPiz",
    options: opzioni(), variants: taglie(100, null, [38, 40]) },
  { title: "MonPIZ Falcade Hammered Leather Man", handle: "monpiz-falcade-hammered-leather-m", vendor: "MonPiz",
    options: opzioni(), variants: taglie(200, null, []) },
  { title: "Falcade Man", handle: "monpiz-falcade-m", vendor: "MonPiz",
    options: opzioni(["Rhum", "Pilota"]), variants: [...taglie(300, "Rhum", [39]), ...taglie(310, "Pilota", [40])] },
  { title: "Falcade Cavallino Wmn", handle: "monpiz-falcade-cavallino-w", vendor: "MonPiz",
    options: opzioni(["Moka", "Nutella"]), variants: [...taglie(400, "Moka", []), ...taglie(410, "Nutella", [37])] },
  { title: "Falcade Gommata Shoes Man", handle: "monpiz-falcade-gommata-m", vendor: "MonPiz",
    options: opzioni(), variants: taglie(500, null, [38]) },
  { title: "Giacca in piuma", handle: "giacca", vendor: "Altro", options: [], variants: [] },
];

test.describe("Disponibilità: abbinamento dei prodotti Shopify", () => {
  test("modello, linea, materiale, colore e taglie", ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "una volta basta");
    const { prodotti, nonAbbinati } = abbina(PRODOTTI, CATALOGO_ONLINE, BASE);
    expect(prodotti["donna-cortina-pelle-martellata-bianco"]).toEqual({
      url: `${BASE}/products/monpiz-cortina-pelle-martellata-women`, disponibile: true, taglie: ["38", "40"] });
    // "Hammered leather" = pelle martellata; tutte le taglie esaurite
    expect(prodotti["uomo-falcade-pelle-martellata-testa-di-moro"].disponibile).toBe(false);
    // materiale non scritto: Rhum e Pilota sono colori del suede
    expect(prodotti["uomo-falcade-suede-rhum"]).toMatchObject({ disponibile: true, taglie: ["39", "40"] });
    // una scheda per colore: Moka esaurito, Nutella disponibile con link alla variante giusta
    expect(prodotti["donna-falcade-cavallino-moka"].disponibile).toBe(false);
    expect(prodotti["donna-falcade-cavallino-nutella"]).toMatchObject({ disponibile: true, taglie: ["37"], url: `${BASE}/products/monpiz-falcade-cavallino-w?variant=410` });
    // un prodotto che nel catalogo non c'è viene segnalato, non abbinato a caso; il non MonPiz è ignorato
    expect(nonAbbinati.map((n) => n.titolo)).toEqual(["Falcade Gommata Shoes Man"]);
  });

  test("abbinamento a mano", ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "una volta basta");
    const { prodotti, nonAbbinati } = abbina(PRODOTTI, CATALOGO_ONLINE, BASE, { "monpiz-falcade-gommata-m": "uomo-falcade-dakar-verde" });
    expect(prodotti["uomo-falcade-dakar-verde"].disponibile).toBe(true);
    expect(nonAbbinati).toHaveLength(0);
  });
});

test.describe("Disponibilità: pagina Shop online", () => {
  test("link diretto al prodotto, taglie, esauriti nascosti, shop aggiunti", async ({ page }) => {
    await page.route("**/data/disponibilita.json", (route) => route.fulfill({ json: {
      aggiornato: "2026-12-18T03:23:00Z",
      shop: {
        lagazoi: { ok: true, prodotti: {
          "donna-cortina-pelle-martellata-bianco": { url: `${BASE}/products/monpiz-cortina-pelle-martellata-women`, disponibile: true, taglie: ["38", "40"] },
          "donna-cortina-dakar-testa-di-moro": { url: `${BASE}/products/monpiz-cortina-dakar-w`, disponibile: false, taglie: [] },
          "uomo-groste": { url: `${BASE}/products/monpiz-groste-m`, disponibile: true, taglie: ["42"] },
        }, nonAbbinati: [] },
        stimm: { ok: false, errore: "HTTP 500" },
      },
    } }));
    await page.addInitScript(() => {
      localStorage.setItem("monpiz-consent", JSON.stringify({ version: 3, date: Date.now(), choices: { statistiche: false, marketing: false } }));
      localStorage.setItem("monpiz-lang", "it");
    });
    await page.goto("/shop-online/", { waitUntil: "domcontentloaded" });
    const card = (slug) => page.locator(`.shopcat__card[data-model="${slug}"]`);
    const lag = card("donna-cortina-pelle-martellata-bianco").locator('.shopcat__buy a[data-shop="Botëghes Lagazoi"]');
    await expect(lag).toHaveAttribute("href", /\/products\/monpiz-cortina-pelle-martellata-women\?utm_source=monpiz\.it/);
    await expect(lag.locator(".shopcat__sizes")).toHaveText("38 · 40");
    // esaurito su Lagazoi: il pulsante sparisce, gli altri shop restano
    await expect(card("donna-cortina-dakar-testa-di-moro").locator('.shopcat__buy a[data-shop="Botëghes Lagazoi"]')).toHaveCount(0);
    await expect(card("donna-cortina-dakar-testa-di-moro").locator(".shopcat__buy a")).toHaveCount(5);
    // Grostè trovato da Lagazoi anche se non era nell'elenco
    await expect(card("uomo-groste").locator('.shopcat__buy a[data-shop="Botëghes Lagazoi"]')).toHaveCount(1);
    // Stimm non letto: resta il link di ricerca
    await expect(card("donna-cortina-pelle-martellata-bianco").locator('.shopcat__buy a[data-shop="Stimm"]')).toHaveAttribute("href", /stimm\.com\/search/);
    await expect(page.locator("[data-shopcat-checked]")).toContainText("Botëghes Lagazoi");
    await expect(page.locator("[data-shopcat-checked]")).toContainText("18 dicembre");
  });
});

test.describe("Disponibilità: nomi come li scrivono Stimm e Mengotti", () => {
  const prodotto = (title, handle, tags, misure = ["37", "38", "39"], vendor = "Mon Piz") => ({ title, handle, vendor, tags,
    options: [{ name: "Size", values: misure }], variants: misure.map((t, i) => ({ id: i + 1, title: t, option1: t, available: true })) });

  test("Stimm: colore solo nel nome, donna/uomo nelle etichette, colori in ordine diverso", ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "una volta basta");
    const { prodotti, nonAbbinati } = abbina([
      prodotto("Pedula W Cortina nero", "mon-piz-pedula-w-cortina-nero", ["disciplina-DONNA"]),
      prodotto("Pedula Falcade cavallino testa di moro / bianco", "mon-piz-falcade-cav", ["disciplina-DONNA"]),
      prodotto("Pedula in suede Heritage seminole", "mon-piz-heritage", ["disciplina-UOMO"], ["41", "42", "46"]),
      prodotto("Pedula Falcade testa di moro", "mon-piz-falcade-tdm", ["disciplina-UOMO"], ["42", "43"]),
    ], CATALOGO_ONLINE, "https://stimm.com");
    expect(Object.keys(prodotti).sort()).toEqual(["donna-cortina-pelle-martellata-bianco", "donna-falcade-cavallino-bianco-testa-di-moro", "uomo-falcade-heritage-ossido"]);
    // "testa di moro" esiste sia in pelle martellata sia in Dakar: non si indovina, si segnala
    expect(nonAbbinati.map((n) => n.titolo)).toEqual(["Pedula Falcade testa di moro"]);
  });

  test("Mengotti: modello e materiale solo nelle etichette, attaccati al colore", ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "una volta basta");
    const { prodotti } = abbina([
      prodotto("Stivaletto Seminole Monpiz", "stivaletto-seminole-falcade-suedeseminole-monpiz", ["MODELLO_FALCADE", "VARIANTE_SUEDESEMINOLE", "Donna"], ["37"], "MONPIZ"),
      prodotto("Stivaletto donna Moka", "stivaletto-moka-falcade-cavallino-cavallinomoka-monpiz", ["MODELLO_FALCADE CAVALLINO", "COLORE_MOKA", "Donna"], ["38"], "MONPIZ"),
    ], CATALOGO_ONLINE, "https://mengotti-online.com");
    expect(prodotti["donna-falcade-suede-saraceno"]).toMatchObject({ disponibile: true, taglie: ["37"] });
    expect(prodotti["donna-falcade-cavallino-moka"]).toMatchObject({ disponibile: true, taglie: ["38"] });
  });
});

test.describe("Disponibilità: Rabanser (pagina unica donna+uomo)", () => {
  test("Falcade camoscio 36–47: le misure si dividono tra donna e uomo, link senza parametri", ({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop", "una volta basta");
    const U = "https://www.rabanser.com/it/monpiz/falcade/";
    const colore = (c, misure, k) => ({ title: `Monpiz Falcade ${c} camoscio`, handle: `r${k}`, vendor: "Monpiz", url: U,
      options: [{ name: "Taglia", values: misure }], variants: misure.map((t, n) => ({ id: `${k}-${n}`, title: t, option1: t, available: true, url: U })) });
    const { prodotti, nonAbbinati } = abbina([
      colore("corvino marrone", ["38", "41", "42", "47"], 1), // colore fuori catalogo, ma "camoscio" = suede
      colore("aneto verde", ["43", "44"], 2),                 // "verde" esiste anche in Dakar: decide il camoscio
    ], CATALOGO_ONLINE, "https://www.rabanser.com");
    expect(prodotti["donna-falcade-suede-saraceno"]).toEqual({ url: U, disponibile: true, taglie: ["38", "41"] });
    expect(prodotti["uomo-falcade-suede-rhum"]).toEqual({ url: U, disponibile: true, taglie: ["41", "42", "43", "44", "47"] });
    expect(nonAbbinati).toHaveLength(0);
  });
});
