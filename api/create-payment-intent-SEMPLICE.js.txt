// API SEMPLICE - Solo crea sessione embedded, niente altro. Cosi Carta si apre.
const Stripe = require('stripe');
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);
module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Usa POST' });
  try {
    if (!process.env.STRIPE_SECRET_KEY) return res.status(500).json({ error: 'Manca STRIPE_SECRET_KEY' });
    let data = {};
    try { data = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); } catch { data = {}; }
    if (data.action === 'session_total' || data.getTotal === true) {
      const sid = String(data.sessionId || data.session_id || data.id || '').trim();
      if (!sid) return res.status(400).json({ error: 'Manca sessionId' });
      const sess = await stripe.checkout.sessions.retrieve(sid);
      return res.status(200).json({ total: sess.amount_total ? sess.amount_total/100 : null, amount_total: sess.amount_total, payment_status: sess.payment_status, status: sess.status, metadata: sess.metadata || {} });
    }
    const orderId = String(data.orderId || data.order_id || Date.now());
    const totale = Number(data.totale || data.total || data.amount || 0);
    const base = String(data.base || 'https://ilmondodellapelle.it');
    const prodotti = Array.isArray(data.prodotti) ? data.prodotti : (Array.isArray(data.items) ? data.items : []);
    let amountCents = 0;
    if (totale > 0) {
      amountCents = Math.round(totale * 100);
    } else if (prodotti.length > 0) {
      for (const p of prodotti) {
        const pr = Number(p.prezzo || p.price || 0) * 100;
        const q = Number(p.qty || p.quantita || 1);
        amountCents += Math.round(pr * q);
      }
    }
    if (amountCents < 50) amountCents = 50;
    const nome = prodotti.length > 0 ? String(prodotti[0].nome || prodotti[0].name || 'Ordine') : 'Ordine IL MONDO DELLA PELLE';
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      ui_mode: 'embedded',
      return_url: base + '/grazie.html?order=' + encodeURIComponent(orderId) + '&session_id={CHECKOUT_SESSION_ID}',
      line_items: [{ price_data: { currency: 'eur', product_data: { name: nome }, unit_amount: amountCents }, quantity: 1 }],
      metadata: { orderId: orderId, metodo: String(data.metodo || 'carta'), totale: String(amountCents/100), prodotti: JSON.stringify(prodotti).slice(0,4000) },
      customer_email: data.email || undefined,
      allow_promotion_codes: true,
    });
    return res.status(200).json({ clientSecret: session.client_secret, sessionId: session.id, orderId: orderId });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: e.message || 'Errore API' });
  }
};
