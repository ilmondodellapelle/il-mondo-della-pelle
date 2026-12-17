// Feed automatico Google Merchant Center - Il Mondo della Pelle
// Legge i prodotti da Firestore "prodotti" e li restituisce come XML Google Shopping
// Ogni volta che carichi un prodotto in Admin, il feed lo vede da solo (legge Firestore a ogni richiesta, nessuna lista fissa)
// Quando vendi un pezzo unico (quantita 0), il feed dice out_of_stock e Google lo toglie

const PROJECT_ID = "il-mondo-della-pelle";
// Chiave pubblica del sito, solo lettura prodotti. Usa env su Vercel se c'è, altrimenti fallback alla chiave web già usata in Grazie.
const API_KEY = process.env.FIREBASE_API_KEY || "AIzaSyBabZpRL9LApSZpP9CubWDc98a-JZIdlcA";
const SITE = "https://ilmondodellapelle.it";
const LOGO = "https://ilmondodellapelle.it/logo.png";

function esc(s) {
  if (s == null) return "";
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function fv(f) {
  if (!f) return null;
  if (f.stringValue !== undefined) return f.stringValue;
  if (f.integerValue !== undefined) return parseInt(f.integerValue, 10);
  if (f.doubleValue !== undefined) return parseFloat(f.doubleValue);
  if (f.booleanValue !== undefined) return f.booleanValue;
  if (f.arrayValue && f.arrayValue.values) return f.arrayValue.values.map(fv);
  if (f.mapValue && f.mapValue.fields) {
    const o = {};
    for (const k in f.mapValue.fields) o[k] = fv(f.mapValue.fields[k]);
    return o;
  }
  return null;
}

function categoriaGoogle(cat) {
  const c = String(cat || "").toUpperCase();
  if (c.includes("GIUBB") || c.includes("GILET") || c.includes("GIACCA")) return "Apparel &amp; Accessories &gt; Clothing &gt; Coats &amp; Jackets";
  if (c.includes("BORS")) return "Apparel &amp; Accessories &gt; Handbags, Wallets &amp; Cases &gt; Handbags";
  if (c.includes("CINTUR")) return "Apparel &amp; Accessories &gt; Clothing Accessories &gt; Belts";
  if (c.includes("SCARP") || c.includes("STIVAL") || c.includes("STIVALE") || c.includes("BOOT")) return "Apparel &amp; Accessories &gt; Shoes";
  if (c.includes("CAPPEL")) return "Apparel &amp; Accessories &gt; Clothing Accessories &gt; Hats";
  if (c.includes("ACCESSORI")) return "Apparel &amp; Accessories &gt; Clothing Accessories";
  if (c.includes("PANTAL")) return "Apparel &amp; Accessories &gt; Clothing &gt; Pants";
  return "Apparel &amp; Accessories &gt; Clothing";
}

function genderGoogle(genere) {
  const g = String(genere || "").toUpperCase();
  if (g.includes("DONNA") || g.includes("FEMMIN")) return "female";
  if (g.includes("UOMO") || g.includes("MASCH")) return "male";
  return "unisex";
}

module.exports = async (req, res) => {
  try {
    let docs = [];
    let pageToken = "";
    for (let _pg = 0; _pg < 10; _pg++) {
      const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/prodotti?pageSize=500&key=${API_KEY}` + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
      const r = await fetch(url);
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || "Errore Firestore");
      if (Array.isArray(j.documents)) docs = docs.concat(j.documents);
      pageToken = j.nextPageToken || "";
      if (!pageToken) break;
    }

    let items = "";
    for (const d of docs) {
      const f = d.fields || {};
      const rawId = String(fv(f.id) || d.name.split("/").pop() || "").trim();
      if (!rawId) continue;
      const id = esc(rawId);
      const nomeRaw = String(fv(f.nome) || "Prodotto pelle").trim();
      const nome = esc(nomeRaw);
      const descrizione = esc(String(fv(f.descrizione) || nomeRaw || "").substring(0, 4500));
      const prezzoBase = Number(fv(f.prezzo) || 0);
      const sconto = Number(fv(f.sconto) || 0);
      const prezzo = sconto > 0 ? prezzoBase * (1 - sconto / 100) : prezzoBase;
      if (!prezzo || prezzo <= 0) continue;
      let _img = fv(f.immagine) || (Array.isArray(fv(f.immagini)) ? fv(f.immagini)[0] : "") || "";
      // Foto base64: Google vuole un link, usa il ponte /api/foto con id documento Firebase
      const docId = String(d.name.split("/").pop() || rawId).trim();
      if (typeof _img === "string" && (_img.startsWith("data:") || _img.length > 2000)) {
        _img = `https://www.ilmondodellapelle.it/api/foto?id=${encodeURIComponent(docId)}`;
      }
      if (!_img) _img = LOGO;
      const immagine = esc(String(_img));
      const categoria = fv(f.categoria) || "GIUBBOTTI";
      const marca = esc(fv(f.marca) || "Il Mondo della Pelle");
      const coloreRaw = String(fv(f.colore) || "").trim();
      const colore = esc(coloreRaw);
      const materialeRaw = String(fv(f.materiale) || "").trim();
      const materiale = esc(materialeRaw);
      const genere = genderGoogle(fv(f.genere));
      const esaurito = fv(f.esaurito) === true;
      const link = `${SITE}/?prodotto=${encodeURIComponent(rawId)}`;

      const tq = fv(f.taglieQuantita);
      const varianti = [];
      if (Array.isArray(tq) && tq.length > 0) {
        for (const v of tq) {
          const tg = String((v && (v.taglia || v.size)) || "").trim();
          const q = Math.max(0, Number((v && (v.qty ?? v.quantita)) || 0) || 0);
          if (!tg) continue;
          varianti.push({ taglia: tg, qty: q });
        }
      }
      if (varianti.length === 0) {
        const tagliaSingola = String(fv(f.taglia) || "").trim();
        const qtySingola = Number(fv(f.quantita) || 0);
        varianti.push({ taglia: tagliaSingola, qty: qtySingola, singola: true });
      }

      for (const v of varianti) {
        const qty = Number(v.qty || 0);
        const disponibilita = (!esaurito && qty > 0) ? "in_stock" : "out_of_stock";
        const varIdRaw = v.singola ? rawId : `${rawId}-${v.taglia}`;
        const varId = esc(varIdRaw);
        const varTitle = v.singola ? nome : esc(nomeRaw + " - Taglia " + v.taglia);
        const sizeXml = v.taglia ? `\n    <g:size>${esc(v.taglia)}</g:size>` : "";
        const colorXml = coloreRaw ? `\n    <g:color>${colore}</g:color>` : "";
        const materialXml = materialeRaw ? `\n    <g:material>${materiale}</g:material>` : "";
        const groupXml = v.singola ? "" : `\n    <g:item_group_id>${id}</g:item_group_id>`;
        items += `  <item>
    <g:id>${varId}</g:id>${groupXml}
    <g:title>${varTitle}</g:title>
    <g:description>${descrizione}</g:description>
    <g:link>${esc(link)}</g:link>
    <g:image_link>${immagine}</g:image_link>
    <g:condition>used</g:condition>
    <g:availability>${disponibilita}</g:availability>
    <g:price>${prezzo.toFixed(2)} EUR</g:price>
    <g:brand>${marca}</g:brand>${colorXml}${sizeXml}
    <g:gender>${genere}</g:gender>
    <g:age_group>adult</g:age_group>${materialXml}
    <g:google_product_category>${categoriaGoogle(categoria)}</g:google_product_category>
    <g:identifier_exists>false</g:identifier_exists>
    <g:shipping>
      <g:country>IT</g:country>
      <g:service>Standard</g:service>
      <g:price>5.00 EUR</g:price>
    </g:shipping>
  </item>
`;
      }
    }
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>Il Mondo della Pelle</title>
<link>${SITE}</link>
<description>Giubbotti, borse e accessori in vera pelle - pezzi unici selezionati a mano</description>
${items}</channel>
</rss>`;
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate");
    res.status(200).send(xml);
  } catch (e) {
    res.status(500).send("Errore feed: " + e.message);
  }
};
