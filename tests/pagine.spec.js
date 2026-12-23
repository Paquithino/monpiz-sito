// Test delle pagine interne: donna, uomo, lookbook, rivenditori, shop online, guida taglie.
// Servono soprattutto a Google (link sotto il risultato "MonPiz"); sono collegate dal footer.
import { test, expect } from "@playwright/test";
import { openPage, openHome, collectErrors, isMobile, PAGINE, WHATSAPP } from "./helpers.js";

test("Shop online: Rabanser cerca la Heritage nella pagina Falcade (la ricerca \"heritage\" è vuota)", async ({ page }) => {
  await page.goto("/shop-online/", { waitUntil: "domcontentloaded" });
  const a = page.locator('.shopcat__card[data-model="uomo-falcade-heritage-ossido"] .shopcat__buy a[data-shop="Rabanser"]');
  await expect(a).toHaveAttribute("href", /rabanser\.com\/it\/-ricerca-monpiz-falcade\//);
});

test.describe("Pagine interne", () => {
  for (const p of PAGINE) {
    test(`${p.path} si apre senza errori, con titolo, indirizzo ufficiale e intestazione giusti`, async ({ page }, testInfo) => {
      const errors = collectErrors(page);
      await openPage(page, p.path);
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.locator("h1")).toHaveText(p.h1);
      await expect(page).toHaveTitle(/MonPiz/);
      await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", `https://www.monpiz.it${p.path}`);
      await expect(page.locator("[data-hdr]")).toHaveClass(/is-solid/);      // senza foto d'apertura l'header è sempre chiaro
      await expect(page.locator(".crumbs a")).toHaveAttribute("href", "/");  // briciole di pane verso la home
      if (!isMobile(testInfo) && p.path !== "/guida-taglie/") {
        await expect(page.locator(`.hdr__nav a[href="${p.path}"]`)).toHaveAttribute("aria-current", "page");
      }
      const width = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(width).toBeLessThanOrEqual(0);
      await page.waitForTimeout(300);
      expect(errors).toEqual([]);
    });
  }

  test("nelle pagine interne il menu in alto porta alle pagine e alle sezioni della home", async ({ page }, testInfo) => {
    test.skip(isMobile(testInfo), "sul telefono il menu in alto non c'è");
    await openPage(page, "/rivenditori/");
    await expect(page.locator(".hdr__nav a", { hasText: "Donna" })).toHaveAttribute("href", "/donna/");
    await expect(page.locator(".hdr__nav a", { hasText: "Uomo" })).toHaveAttribute("href", "/uomo/");
    await expect(page.locator(".hdr__nav a", { hasText: "Lookbook" })).toHaveAttribute("href", "/lookbook/");
    await expect(page.locator(".hdr__nav a", { hasText: "Storia" })).toHaveAttribute("href", "/#storia");
  });

  test("il logo delle pagine interne riporta alla home", async ({ page }) => {
    await openPage(page, "/rivenditori/");
    await page.locator(".hdr__logo").click();
    await expect(page).toHaveURL(/\/(index\.html)?$/);
    await expect(page.locator(".hero__video")).toBeVisible();
  });

  test("la sezione 'Continua a scoprire' collega le altre pagine", async ({ page }) => {
    await openPage(page, "/donna/");
    const hrefs = await page.locator(".next__list a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    expect(hrefs).toEqual(expect.arrayContaining(["/uomo/", "/lookbook/", "/rivenditori/", "/shop-online/", "/guida-taglie/", "/"]));
    expect(hrefs).not.toContain("/donna/");
  });

  test("la sitemap elenca tutte le pagine", async ({ page }) => {
    const xml = await (await page.request.get("/sitemap.xml")).text();
    for (const p of PAGINE) expect(xml).toContain(`https://www.monpiz.it${p.path}`);
  });
});

test.describe("Pagine Donna e Uomo", () => {
  for (const [path, linea, n] of [["/donna/", "donna", 15], ["/uomo/", "uomo", 12]]) {
    test(`${path} mostra tutte le varianti dei 7 modelli, ognuna con foto, descrizione e link al lookbook`, async ({ page }) => {
      await openPage(page, path);
      const models = page.locator(".coll-card");
      await expect(models).toHaveCount(n);
      await expect(page.locator(".coll-card[id]")).toHaveCount(7);   // un'ancora per modello (es. #donna-cortina)
      for (const m of await models.all()) {
        const v = await m.getAttribute("data-variant");
        expect(v.startsWith(`${linea}-`)).toBe(true);
        const id = v.split("-").slice(0, 2).join("-") === `${linea}-anfibio` ? `${linea}-anfibio-stringato` : v.split("-").slice(0, 2).join("-");
        await expect(m.locator(".coll-card__desc")).not.toBeEmpty();
        await expect(m.locator(".coll-card__img")).toHaveAttribute("alt", /^Pedula MonPiz /);
        await expect(m.locator(".coll-card__link")).toHaveAttribute("href", `https://lookbook.monpiz.it/#${id}`);
      }
      await expect(page.locator(`.coll-bar__tabs a[href="${path}"]`)).toHaveAttribute("aria-current", "page"); // scheda Donna/Uomo attiva
      await expect(page.locator(".where a").first()).toHaveAttribute("href", "/rivenditori/");
      await expect(page.locator('.where a[href^="https://wa.me/"]')).toHaveAttribute("href", WHATSAPP);
    });
  }

  test("in inglese i modelli portano al lookbook inglese e le descrizioni sono tradotte", async ({ page }) => {
    await openPage(page, "/donna/", { lang: "en" });
    await expect(page.locator("h1")).toHaveText("Women's collection");
    await expect(page.locator("#donna-cortina .coll-card__link")).toHaveAttribute("href", "https://lookbook.monpiz.it/en.html#women-cortina");
    await expect(page.locator(".coll-bar__count")).toContainText("7 models · 15 variants");
    await expect(page).toHaveTitle(/women's collection/i);
  });
});

test.describe("Pagina Rivenditori", () => {
  test("mostra mappa e 33 negozi", async ({ page }) => {
    await openPage(page, "/rivenditori/");
    await expect(page.locator(".store")).toHaveCount(33);
    await expect(page.locator("[data-map] svg")).toBeVisible();
  });

  test("un link diretto a un negozio apre la regione e lo evidenzia", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openPage(page, "/rivenditori/#negozio-marinotti");
    await expect(page.locator("#negozio-marinotti")).toBeInViewport();
    await expect(page.locator("#negozio-marinotti")).toHaveClass(/is-flash/);
  });

  test("dalla ricerca di un'altra pagina si arriva al negozio nella pagina Rivenditori", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openPage(page, "/donna/");
    await page.locator('[data-open="cerca"]').click();
    await page.locator("#cerca-input").fill("Cortina");
    const link = page.locator('#cerca-risultati a[href^="/rivenditori/#"]').first();
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    await link.click();
    await expect(page).toHaveURL(new RegExp(href + "$"));
    await expect(page.locator(href.slice("/rivenditori/".length))).toBeInViewport();
  });
});

test.describe("Pagine Shop online, Guida taglie e Lookbook", () => {
  test("Shop online elenca gli shop dei rivenditori", async ({ page }) => {
    await openPage(page, "/shop-online/");
    const shops = page.locator(".shop a");
    expect(await shops.count()).toBeGreaterThan(0);
    for (const a of await shops.all()) {
      await expect(a).toHaveAttribute("href", /^https:\/\//);
      await expect(a).toHaveAttribute("target", "_blank");
    }
  });

  test("Guida taglie calcola la taglia", async ({ page }) => {
    await openPage(page, "/guida-taglie/");
    await expect(page.locator(".sizes__cell")).toHaveCount(6);
    await page.locator("#piede-cm").fill("25,3");
    await page.locator("[data-sizes-form] button[type=submit]").click();
    await expect(page.locator(".sizes__cell.is-match")).toHaveAttribute("data-size", "38");
  });

  test("Lookbook porta al catalogo, alle collezioni e a ogni modello", async ({ page }) => {
    await openPage(page, "/lookbook/");
    await expect(page.locator(".lb-open")).toHaveAttribute("href", "https://lookbook.monpiz.it/");
    await expect(page.locator(".lb-panel__link")).toHaveCount(2);
    await expect(page.locator(".lb-panel__link").first()).toHaveAttribute("href", "https://lookbook.monpiz.it/#donna");
    await expect(page.locator(".lb-panel__link").last()).toHaveAttribute("href", "https://lookbook.monpiz.it/#uomo");
    await expect(page.locator('.lb-panel__site[href="/donna/"]')).toHaveCount(1);
    await expect(page.locator('.lb-panel__site[href="/uomo/"]')).toHaveCount(1);
    const models = page.locator(".lb-idx__item a");
    await expect(models).toHaveCount(14);
    for (const a of await models.all()) await expect(a).toHaveAttribute("href", /^https:\/\/lookbook\.monpiz\.it\/#(donna|uomo)-/);
  });
});

test.describe("Home → pagine", () => {
  test("il footer della home collega tutte le pagine interne", async ({ page }) => {
    await openHome(page);
    const hrefs = await page.locator(".ftr a").evaluateAll((as) => as.map((a) => a.getAttribute("href")));
    for (const p of PAGINE) expect(hrefs).toContain(p.path);
  });

  test("il menu ☰ porta alla guida alle taglie", async ({ page }, testInfo) => {
    test.skip(!isMobile(testInfo), "solo telefono");
    await openHome(page);
    await page.locator('[data-open="menu"]').click();
    await page.locator('.drawer__nav a[href="/guida-taglie/"]').click();
    await expect(page).toHaveURL(/\/guida-taglie\/$/);
  });
});

test.describe("Shop online: catalogo modelli → shop dei rivenditori", () => {
  test("filtri Donna/Uomo e per shop, link con UTM", async ({ page }) => {
    await openPage(page, "/shop-online/");
    const cards = page.locator(".shopcat__card");
    await expect(cards).toHaveCount(27);
    // una scheda per materiale: Cortina in pelle martellata, Dakar e suede
    await expect(page.locator('.shopcat__card[data-model^="donna-cortina-"]')).toHaveCount(3);
    await expect(page.locator(".shopcat__mat").first()).toBeVisible();
    await page.locator('[data-shopcat-line="donna"]').click();
    await expect(cards).toHaveCount(15);
    await expect(page.locator("[data-shopcat-count]")).toContainText("15");
    await page.locator('[data-shopcat-line="tutti"]').click();
    await page.locator("[data-shopcat-shop]").selectOption("stimm");
    await expect(cards).toHaveCount(15);
    await expect(page.locator(".shopcat__buy a.is-on")).toHaveCount(15);
    const href = await page.locator(".shopcat__buy a").first().getAttribute("href");
    expect(href).toContain("monpiz");
    expect(href).toContain("utm_source=monpiz.it");
    await expect(page.locator(".shopcat__buy a").first()).toHaveAttribute("target", "_blank");
    // i modelli solo in negozio rimandano ai rivenditori
    await page.locator("[data-shopcat-shop]").selectOption("");
    await expect(page.locator(".shopcat__card.is-store")).toHaveCount(5);
    await expect(page.locator('.shopcat__card.is-store a[href="/rivenditori/"]').first()).toBeVisible();
    // l'elenco completo degli shop resta sotto
    await expect(page.locator(".shop a")).toHaveCount(7);
  });
});

test.describe("Collezioni: una scheda per materiale e vista a griglia da telefono", () => {
  test("Donna e Uomo mostrano tutte le varianti", async ({ page }) => {
    await openPage(page, "/donna/");
    await expect(page.locator(".coll-card")).toHaveCount(15);
    await expect(page.locator('.coll-card[data-variant^="donna-falcade-"]')).toHaveCount(7);
    await expect(page.locator("#donna-cortina .shopcat__mat")).toHaveText("Pelle martellata");
    await openPage(page, "/uomo/");
    await expect(page.locator(".coll-card")).toHaveCount(12);
  });

  test("vista a griglia: solo sul telefono, ricordata tra le pagine", async ({ page }, testInfo) => {
    await openPage(page, "/donna/");
    const tog = page.locator('button[data-view="grid"]');
    if (testInfo.project.name !== "mobile") { await expect(tog).toBeHidden(); return; }
    await tog.click();
    await expect(page.locator("html")).toHaveAttribute("data-layout", "grid");
    const cols = await page.locator(".coll-grid").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(cols).toBe(2);
    // nello shop la griglia resta e "Da N shop" riporta alla vista grande su quella scheda
    await openPage(page, "/shop-online/");
    await expect(page.locator("html")).toHaveAttribute("data-layout", "grid");
    await expect(page.locator(".shopcat__buy").first()).toBeHidden();
    await page.locator(".shopcat__more").nth(2).click();
    await expect(page.locator("html")).toHaveAttribute("data-layout", "list");
    await expect(page.locator(".shopcat__buy").first()).toBeVisible();
  });
});
