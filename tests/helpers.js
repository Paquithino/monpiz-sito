// Funzioni comuni ai test.
export const HOME = "/index.html";
export const WHATSAPP = "https://wa.me/393760669500";
export const EMAIL = "mailto:monpiz@monpiz.it";
export const PHONE = "tel:+393760669500";
export const INSTAGRAM = "https://www.instagram.com/monpiz_official/";

// Le pagine si aprono aspettando solo l'HTML ("domcontentloaded"), non tutte le foto e i caratteri:
// sul Mac il Lookbook e la mappa dei rivenditori caricano molte immagini e l'evento "load" poteva
// superare i 30 secondi. Subito dopo ogni test aspetta comunque che il JS del sito abbia finito.

/** Apre la Home come un visitatore che ha già scelto sui cookie (così il banner non copre la pagina). */
export async function openHome(page, { lang = "it", consent = true, path = HOME } = {}) {
  await page.addInitScript(({ lang, consent }) => {
    try {
      if (consent && !localStorage.getItem("monpiz-consent")) {
        localStorage.setItem("monpiz-consent", JSON.stringify({ version: 3, date: Date.now(), choices: { statistiche: false, marketing: false } }));
      }
      if (lang && !localStorage.getItem("monpiz-lang")) localStorage.setItem("monpiz-lang", lang);
    } catch {}
  }, { lang, consent });
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelectorAll(".store").length > 0); // il JS ha disegnato i rivenditori
}

/** Apre una pagina interna (es. "/donna/") e aspetta che il JS abbia tradotto la pagina e preparato il banner cookie. */
export async function openPage(page, path, { lang = "it", consent = true } = {}) {
  await page.addInitScript(({ lang, consent }) => {
    try {
      if (consent && !localStorage.getItem("monpiz-consent")) {
        localStorage.setItem("monpiz-consent", JSON.stringify({ version: 3, date: Date.now(), choices: { statistiche: false, marketing: false } }));
      }
      if (lang && !localStorage.getItem("monpiz-lang")) localStorage.setItem("monpiz-lang", lang);
    } catch {}
  }, { lang, consent });
  await page.goto(path, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.dataset.consent); // il JS ha finito di preparare la pagina
}

/** Le pagine interne del sito: indirizzo e titolo principale (h1). */
export const PAGINE = [
  { path: "/donna/", h1: "Collezione Donna" },
  { path: "/uomo/", h1: "Collezione Uomo" },
  { path: "/lookbook/", h1: "Il lookbook MonPiz" },
  { path: "/rivenditori/", h1: "Rivenditori MonPiz" },
  { path: "/shop-online/", h1: "Shop online" },
  { path: "/guida-taglie/", h1: "Guida alle taglie" },
];

export const isMobile = (testInfo) => testInfo.project.name === "mobile";

/** Raccoglie gli errori JavaScript della pagina e i file che non si caricano (con il loro indirizzo). */
export function collectErrors(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    if (/Failed to load resource/i.test(m.text())) return; // gestito sotto, con l'indirizzo del file
    if (!/favicon|ERR_|net::/i.test(m.text())) errors.push(m.text());
  });
  page.on("response", (r) => {
    const url = r.url();
    if (r.status() >= 400 && url.startsWith("http://localhost") && !/favicon/i.test(url)) {
      errors.push(`File non trovato (${r.status()}): ${url}`);
    }
  });
  return errors;
}

export const scrollY = (page) => page.evaluate(() => Math.round(window.scrollY));
