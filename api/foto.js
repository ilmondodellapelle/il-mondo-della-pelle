// Ponte foto Google Merchant - Il Mondo della Pelle
// Legge la foto base64 da Firestore "prodotti" e la restituisce come vera immagine.
// Esempi: /api/foto?id=ID_PRODOTTO   oppure   /api/foto?nome=Nome%20Prodotto
// Non modifica Firebase, Index o feed. Solo lettura.

const crypto = require("crypto");

const PROJECT_ID = "il-mondo-della-pelle";
const API_KEY = process.env.FIREBASE_API_KEY || "AIzaSyBabZpRL9LApSZpP9CubWDc98a-JZIdlcA";
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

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

async function docById(id) {
  const url = `${BASE}/prodotti/${encodeURIComponent(id)}?key=${API_KEY}`;
  const r = await fetch(url);
  if (!r.ok) return null;
  const j = await r.json();
  return j && j.fields ? j : null;
}

async function docByField(field, value) {
  const values = [{ stringValue: String(value) }];
  if (/^\d+$/.test(String(value))) values.push({ integerValue: String(value) });
  for (const v of values) {
    const r = await fetch(`${BASE}:runQuery?key=${API_KEY}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "prodotti" }],
          where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: v } },
          limit: 1
        }
      })
    });
    if (!r.ok) continue;
    const j = await r.json();
    if (Array.isArray(j)) {
      for (const row of j) {
        if (row && row.document && row.document.fields) return row.document;
      }
    }
  }
  return null;
}

module.exports = async (req, res) => {
  try {
    const q = req.query || {};
    const id = String(q.id || q.prodotto || "").trim().slice(0, 200);
    const nome = String(q.nome || "").trim().slice(0, 200);
    let n = parseInt(q.n || "0", 10);
    if (isNaN(n) || n < 0 || n > 9) n = 0;

    if (!id && !nome) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.status(400).send("Manca id prodotto. Esempio: /api/foto?id=ID_PRODOTTO");
    }

    let doc = null;
    if (id) doc = (await docById(id)) || (await docByField("id", id));
    if (!doc && nome) doc = await docByField("nome", nome);
    if (!doc) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.status(404).send("Prodotto non trovato");
    }

    const f = doc.fields || {};
    const immagini = fv(f.immagini);
    let img = "";
    if (Array.isArray(immagini) && immagini[n]) img = String(immagini[n]);
    if (!img && n === 0) img = String(fv(f.immagine) || "");
    if (!img && Array.isArray(immagini) && immagini[0]) img = String(immagini[0]);
    if (!img) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.status(404).send("Foto non trovata");
    }

    if (/^https?:\/\//i.test(img)) {
      res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400");
      return res.redirect(302, img);
    }

    let mime = "image/jpeg";
    let b64 = img.trim();
    const m = b64.match(/^data:([^;,]+);base64,([\s\S]*)$/);
    if (m) {
      mime = m[1] || mime;
      b64 = m[2];
    }
    b64 = b64.replace(/\s/g, "");
    const buf = Buffer.from(b64, "base64");
    if (!buf.length) {
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      return res.status(404).send("Foto vuota");
    }

    const etag = '"' + crypto.createHash("sha256").update(buf).digest("hex").slice(0, 32) + '"';
    res.setHeader("Content-Type", mime);
    res.setHeader("Content-Length", String(buf.length));
    res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800");
    res.setHeader("ETag", etag);
    if (req.headers && req.headers["if-none-match"] === etag) return res.status(304).end();
    if (req.method === "HEAD") return res.status(200).end();
    return res.status(200).send(buf);
  } catch (e) {
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    return res.status(500).send("Errore foto");
  }
};
