// Abbina i prodotti MonPiz di uno shop Shopify alle schede del catalogo "Shop online".
// Usato dallo script notturno (scripts/disponibilita.mjs) e dai test; il browser non lo carica.
//
// Per ogni prodotto dello shop cerca: modello (Cortina, Falcade…), linea (donna/uomo),
// materiale (martellata, Dakar, suede, cavallino, heritage) e, dove il catalogo ha una scheda
// per colore (es. Falcade Cavallino), il colore della variante.
// Se non riesce a decidere con sicurezza, il prodotto finisce tra i "non abbinati" e si può
// abbinare a mano in data/abbinamenti.json (handle del prodotto → slug della scheda).

export const norm = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const words = (s) => new Set(norm(s).split(" ").filter(Boolean));
const hasPhrase = (text, phrase) => (` ${text} `).includes(` ${norm(phrase)} `);
// colori scritti in modi diversi dagli shop: "Mokka"/"Moka", "Bianco/Nero"/"Bianco Nera", "Testa moro"/"Testa di moro"
export const chiaveColore = (s) => norm(s).split(" ").filter((w) => w && w !== "di")
  .map((w) => w.replace(/(.)\1+/g, "$1").replace(/[aeiou]$/, "")).join(" ");
// il testo contiene tutte le parole del colore, in qualsiasi ordine ("testa di moro / bianco" = "Bianco Testa di moro")
export const haColore = (testo, colore) => {
  const parole = new Set(chiaveColore(testo).split(" "));
  const k = chiaveColore(colore).split(" ").filter(Boolean);
  return k.length > 0 && k.every((w) => parole.has(w));
};

// l'ordine conta: "Heritage crosta" è Heritage, non suede
const MATERIALI = {
  // senza \b finale: alcuni shop attaccano il colore ("SUEDECERBIATO", "CAVALLINOMOKA")
  "Heritage": /\bheritage/,
  "Pelle Martellata": /\b(martellat|hammered)/,
  "Dakar": /\bdakar/,
  "Suede": /\b(suede|camoscio|scamosciat|crosta)/,
  "Cavallino": /\b(cavallino|pony\b)/,
};
// nomi usati da alcuni shop al posto del modello: "MON PIZ HERITAGE CROSTA" è la Falcade Heritage
const ALIAS_MODELLO = { heritage: "Falcade" };
const DONNA = ["w", "wmn", "women", "woman", "womens", "donna", "lady", "ladies"];
const UOMO = ["m", "man", "men", "mens", "uomo"];

export const isMonpiz = (p) => /\bmon ?piz\b/.test(norm(`${p.vendor} ${p.title} ${p.handle}`));

/* taglie e colore: dalle opzioni del prodotto (Taglia/Size, Colore/Color) */
const isSizeValue = (v) => /^(eu ?)?\d{2}([.,]5)?$/i.test(String(v).trim()) && +String(v).replace(/\D+/g, "").slice(0, 2) >= 33;
function optionIndex(p, re, valueTest) {
  const opts = p.options || [];
  let i = opts.findIndex((o) => re.test(norm(o.name)));
  if (i < 0 && valueTest) i = opts.findIndex((o) => (o.values || []).length && o.values.every(valueTest));
  return i; // 0, 1, 2 → option1, option2, option3
}
const optVal = (v, i) => (i >= 0 ? v[`option${i + 1}`] : undefined);

const misuraNum = (t) => { const n = parseFloat(String(t ?? "").replace(",", ".").replace(/^eu ?/i, "")); return n > 30 && n < 50 ? n : null; };
// produzione MonPiz: donna 36–41, uomo 40–46 (40 e 41 esistono in entrambe)
const lineeDellaMisura = (n) => n == null ? ["donna", "uomo"] : [...(n <= 41 ? ["donna"] : []), ...(n >= 40 ? ["uomo"] : [])];

// donna/uomo dalle misure quando il nome non lo dice: donna 35–41, uomo 40–47
export function lineaDaMisure(misure) {
  const n = misure.map((t) => parseFloat(String(t ?? "").replace(",", ".").replace(/^eu ?/i, ""))).filter((x) => x > 30 && x < 50);
  if (!n.length) return null;
  const min = Math.min(...n), max = Math.max(...n);
  if (max <= 41 && min < 40) return "donna";
  if (min >= 40 && max >= 42) return "uomo";
  return null;
}

function lineaDi(text) {
  const w = words(text);
  const d = DONNA.some((x) => w.has(x)), u = UOMO.some((x) => w.has(x));
  return d && !u ? "donna" : u && !d ? "uomo" : null;
}

/**
 * @param products  prodotti dello shop (formato /products.json di Shopify)
 * @param catalogo  CATALOGO_ONLINE
 * @param base      indirizzo dello shop, es. https://shop-lagazoi.it
 * @param manuali   { handle: slug | "ignora" } abbinamenti fatti a mano
 * @returns { prodotti: { slug: { url, disponibile, taglie[] } }, nonAbbinati: [{ titolo, url, motivo }] }
 */
export function abbina(products, catalogo, base, manuali = {}) {
  const out = {}, nonAbbinati = [];
  const modelli = [...new Set(catalogo.map((m) => m.modello))].sort((a, b) => b.length - a.length);

  for (const p of products) {
    if (!isMonpiz(p) && !manuali[p.handle]) continue;
    const url = p.url || `${base}/products/${p.handle}`; // p.url: shop non Shopify (es. PrestaShop)
    const skip = (motivo) => nonAbbinati.push({ titolo: p.title, url, motivo });
    const text = norm(`${p.title} ${p.handle} ${p.product_type || ""} ${[].concat(p.tags || []).join(" ")}`);
    const variants = p.variants || [];
    const iSize = optionIndex(p, /\b(taglia|size|misura|numero|eu)\b/, isSizeValue);
    const iColor = optionIndex(p, /\b(colou?r|colore|variante|farbe)\b/);

    let schede, priorita = 3; // abbinamento a mano: priorità massima
    if (manuali[p.handle] === "ignora") continue;
    if (manuali[p.handle]) {
      schede = catalogo.filter((m) => m.slug === manuali[p.handle]);
      if (!schede.length) { skip(`abbinamento manuale verso una scheda che non esiste: ${manuali[p.handle]}`); continue; }
    } else {
      const modello = modelli.find((m) => hasPhrase(text, m))
        || Object.entries(ALIAS_MODELLO).find(([a]) => hasPhrase(text, a))?.[1];
      if (!modello) { skip("modello non riconosciuto"); continue; }
      schede = catalogo.filter((m) => m.modello === modello);
      const linea = lineaDi(`${p.title} ${p.handle} ${p.product_type || ""} ${[].concat(p.tags || []).join(" ")}`)
        || lineaDaMisure(variants.map((v) => optVal(v, iSize)));
      if (linea) schede = schede.filter((m) => m.linea === linea);
      const mat = Object.keys(MATERIALI).find((k) => MATERIALI[k].test(text));
      priorita = mat ? 2 : 1; // materiale scritto nel nome: il suo link vale più di uno dedotto dai colori
      if (mat) {
        // es. "Anfibio stringato cavallino": il catalogo ha una sola scheda senza materiale → resta quella
        const conMat = schede.filter((m) => m.materiale === mat);
        schede = conMat.length || schede.some((m) => m.materiale) ? conMat : schede;
      }
      else if (new Set(schede.map((m) => m.materiale)).size > 1) {
        // materiale non scritto: lo deduco dai colori delle varianti (es. Rhum, Pilota → suede).
        // Heritage ha gli stessi colori del suede, ma gli shop lo scrivono sempre nel nome: se non c'è, non è Heritage.
        schede = schede.filter((m) => m.materiale !== "Heritage");
        // colori: dall'opzione Colore delle varianti, o dal nome del prodotto se lo shop non ha l'opzione
        const fonti = iColor >= 0 ? [...new Set(variants.map((v) => optVal(v, iColor)))] : [text];
        const punti = (m) => m.colori.filter((c) => fonti.some((f) => haColore(f, c))).length;
        const best = Math.max(0, ...schede.map(punti));
        const top = schede.filter((m) => punti(m) === best);
        schede = best > 0 && new Set(top.map((m) => m.materiale)).size === 1 ? top : [];
        if (!schede.length) { skip("materiale non indicato e non deducibile dai colori"); continue; }
      }
      if (!schede.length) { skip(`nessuna scheda del catalogo per questo modello${linea ? ` (${linea})` : ""}${mat ? ` in ${mat}` : ""}`); continue; }
      // stessa pagina per donna e uomo (es. Rabanser, misure 36–47): ogni misura va alla linea che la produce
      if (new Set(schede.map((m) => m.linea)).size > 1 && !variants.some((v) => misuraNum(optVal(v, iSize)) != null)) {
        skip("non si capisce se è donna o uomo"); continue;
      }
    }

    // più schede rimaste = una scheda per colore (e/o per linea): ogni variante va alla sua
    const schedaDi = (v) => {
      const lineeOk = lineeDellaMisura(misuraNum(optVal(v, iSize)));
      const tutte = schede;
      const schede_ = new Set(tutte.map((m) => m.linea)).size > 1 ? tutte.filter((m) => lineeOk.includes(m.linea)) : tutte;
      return schede_.length ? scegli(v, schede_) : [];
    };
    const scegli = (v, schede) => {
      if (schede.length === 1) return schede;
      if (new Set(schede.map((m) => m.linea)).size > 1) {
        // una misura in comune (40, 41): vale per entrambe le linee
        return [...new Set(schede.map((m) => m.linea))].flatMap((l) => scegli(v, schede.filter((m) => m.linea === l)));
      }
      const hit = (fonte) => fonte && schede.filter((m) => m.colori.length === 1 && haColore(fonte, m.colori[0]))
        .sort((a, b) => b.colori[0].length - a.colori[0].length)[0];
      const h = hit(iColor >= 0 ? optVal(v, iColor) : null) || hit(text);
      return h ? [h] : [];
    };
    let usato = false;
    for (const v of variants) for (const m of schedaDi(v)) {
      usato = true;
      const r = out[m.slug] ??= { url: null, disponibile: false, taglie: new Set(), _peso: -1 };
      const vUrl = v.url || (schede.length > 1 ? `${url}?variant=${v.id}` : url);
      // link della scheda: prima un prodotto disponibile, poi quello abbinato con più certezza
      const peso = (v.available ? 10 : 0) + priorita;
      if (peso > r._peso) { r.url = vUrl; r._peso = peso; }
      if (v.available) {
        r.disponibile = true;
        const t = optVal(v, iSize);
        if (t != null) r.taglie.add(String(t).replace(/^eu ?/i, "").replace(",", "."));
      }
    }
    if (!usato) skip("colore non riconosciuto tra le schede per colore");
  }

  const prodotti = {};
  for (const [slug, r] of Object.entries(out)) {
    prodotti[slug] = { url: r.url, disponibile: r.disponibile, taglie: [...r.taglie].sort((a, b) => parseFloat(a) - parseFloat(b)) };
  }
  return { prodotti, nonAbbinati };
}
