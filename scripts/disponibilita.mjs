// Controllo notturno della disponibilità MonPiz sugli shop dei rivenditori (Shopify e PrestaShop).
//
// Ogni shop Shopify espone l'elenco pubblico dei prodotti in formato JSON (/products.json):
// titolo, varianti (taglia, colore) e se ogni variante è disponibile. Lo script lo legge,
// tiene solo i prodotti MonPiz, li abbina alle schede del catalogo e scrive un file
// disponibilita.json che la pagina Shop online usa per link diretti, taglie ed esauriti.
// Le regole (riuso dei dati di ieri, freno sui dati sospetti) sono in disponibilita-lib.mjs.
//
// Uso:  node scripts/disponibilita.mjs [file di uscita]   (predefinito: data/disponibilita.json)
// Variabili facoltative:
//   PRECEDENTE_URL   dove leggere l'ultima lettura buona (predefinito: il file pubblicato sul sito)
//   ULTIMO_COMMIT    data dell'ultimo commit, per l'avviso dei 60 giorni di GitHub
//   DISPONIBILITA_SHOPS  elenco shop in JSON (solo per i test)
// Su GitHub lo esegue ogni notte il flusso "Pubblica il sito". Non termina mai con errore:
// nel peggiore dei casi scrive un file in cui gli shop non letti tornano ai link di ricerca.
import { readFile, writeFile, mkdir, appendFile } from "node:fs/promises";
import { dirname } from "node:path";
import { CATALOGO_ONLINE, SHOP_ONLINE } from "../js/data.js";
import { SHOP_CONTROLLATI, controlla, riepilogo } from "./disponibilita-lib.mjs";

const uscita = process.argv[2] || "data/disponibilita.json";
const shops = process.env.DISPONIBILITA_SHOPS ? JSON.parse(process.env.DISPONIBILITA_SHOPS) : SHOP_CONTROLLATI;
const opzioni = process.env.DISPONIBILITA_OPZIONI ? JSON.parse(process.env.DISPONIBILITA_OPZIONI) : {};

let manuali = {};
try { manuali = JSON.parse(await readFile(new URL("../data/abbinamenti.json", import.meta.url), "utf8")); }
catch (e) { console.log(`::warning::data/abbinamenti.json non leggibile (${e.message}): proseguo senza abbinamenti a mano`); }

// ultima lettura buona: il file pubblicato ieri sul sito
let precedente = null;
const urlPrecedente = process.env.PRECEDENTE_URL || "https://www.monpiz.it/data/disponibilita.json";
try {
  const r = await fetch(urlPrecedente, { signal: AbortSignal.timeout(15_000) });
  const j = r.ok ? await r.json() : null;
  if (j && typeof j.shop === "object") precedente = j;
} catch {}

const ora = new Date();
const risultato = await controlla({ shops, catalogo: CATALOGO_ONLINE, manuali, precedente, ora, opzioni });
const nomi = Object.fromEntries(SHOP_ONLINE.map((s) => [s.id, s.nome]));
const { testo, avvisi } = riepilogo(risultato, { nomi, ultimoCommit: process.env.ULTIMO_COMMIT || null, ora });

await mkdir(dirname(uscita), { recursive: true });
await writeFile(uscita, JSON.stringify(risultato, null, 1));
console.log(testo);
if (!precedente) console.log("(nessuna lettura precedente disponibile: niente confronto con ieri)");
for (const a of avvisi) console.log(`::warning::${a}`); // evidenziati in giallo nella pagina del giro su GitHub
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, testo + "\n");
