
// Feed automatico Google Merchant Center - Il Mondo della Pelle
// Legge i prodotti da Firestore "prodotti" e li restituisce come XML Google Shopping
// Ogni volta che carichi un prodotto in Admin, il feed lo vede da solo
// Quando vendi un pezzo unico (quantita 0), il feed dice out_of_stock e Google lo toglie

const PROJECT_ID = "il-mondo-della-pelle";
const API_KEY = "AIzaSyD8x1QZv0ZqJ8x1QZv0ZqJ8x1QZv0ZqJ8"; // chiave pubblica del sito, solo lettura prodotti
const SITE = "https://ilmondodellapelle.it";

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
  if (c.includes("BORSA")) return "Apparel &amp; Accessories &gt; Handbags, Wallets &amp; Cases &gt; Handbags";
  if (c.includes("CINTUR")) return "Apparel &amp; Accessories &gt; Clothing Accessories &gt; Belts";
  if (c.includes("SCARPA")) return "Apparel &amp; Accessories &gt; Shoes";
  if (c.includes("ACCESSORI")) return "Apparel &amp; Accessories &gt; Clothing Accessories";
  return "Apparel &amp; Accessories &gt; Clothing";
}

module.exports = async (req, res) => {
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/prodotti?pageSize=500&key=${API_KEY}`;
    const r = await fetch(url);
    const j = await r.json();
    const docs = j.documents || [];
    let items = "";
    for (const d of docs) {
      const f = d.fields || {};
      const id = esc(fv(f.id) || d.name.split("/").pop());
      const nome = esc(fv(f.nome) || "Prodotto pelle");
      const descrizione = esc((fv(f.descrizione) || nome).substring(0, 4500));
      const prezzoBase = Number(fv(f.prezzo) || 0);
      const sconto = Number(fv(f.sconto) || 0);
      const prezzo = sconto > 0 ? prezzoBase * (1 - sconto / 100) : prezzoBase;
      if (!prezzo || prezzo <= 0) continue;
      let _img = fv(f.immagine) || (Array.isArray(fv(f.immagini)) ? fv(f.immagini)[0] : "") || "";
      // Google non accetta foto base64 (data:...), usa logo del sito
      if (typeof _img === "string" && _img.startsWith("data:")) _img = "https://ilmondodellapelle.it/logo.png";
      if (typeof _img === "string" && _img.length > 2000) _img = "https://ilmondodellapelle.it/logo.png";
      const immagine = esc(_img);
      const categoria = fv(f.categoria) || "GIUBBOTTI";
      const marca = esc(fv(f.marca) || "Il Mondo della Pelle");
      const esaurito = fv(f.esaurito) === true;
      let qty = Number(fv(f.quantita) || 0);
      // Se ha taglieQuantita, somma le qty
      const tq = fv(f.taglieQuantita);
      if (Array.isArray(tq) && tq.length > 0) {
        qty = tq.reduce((a, x) => a + Math.max(0, Number(x.qty || 0) || 0), 0);
      }
      const disponibilita = (!esaurito && qty > 0) ? "in_stock" : "out_of_stock";
      const link = `${SITE}/?prodotto=${encodeURIComponent(id)}`;
      items += `  <item>
    <g:id>${id}</g:id>
    <g:title>${nome}</g:title>
    <g:description>${descrizione}</g:description>
    <g:link>${esc(link)}</g:link>
    ${immagine ? `<g:image_link>${immagine}</g:image_link>` : ""}
    <g:condition>used</g:condition>
    <g:availability>${disponibilita}</g:availability>
    <g:price>${prezzo.toFixed(2)} EUR</g:price>
    <g:brand>${marca}</g:brand>
    <g:google_product_category>${categoriaGoogle(categoria)}</g:google_product_category>
    <g:identifier_exists>false</g:identifier_exists>
    <g:shipping>
      <g:country>IT</g:country>
      <g:service>Standard</g:service>
      <g:price>6.90 EUR</g:price>
    </g:shipping>
  </item>
`;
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
