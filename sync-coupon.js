// sync-coupon.js - Vercel Function - FIX Promotion Code
// In Stripe Coupon e Promotion Code sono due cose diverse.
// Il campo Aggiungi codice in Stripe cerca il Promotion Code, non il Coupon.
// Prima creavamo solo il Coupon, quindi Stripe diceva codice non valido.
// Ora creiamo tutti e due con lo stesso codice.
// Regola: attivo in Admin = Coupon attivo + Promotion Code attivo in Stripe
// Disattivo o elimino in Admin = Coupon cancellato + Promotion Code disattivato in Stripe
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
    if (!process.env.STRIPE_SECRET_KEY) return res.status(500).json({ error: 'Manca STRIPE_SECRET_KEY su Vercel' });
    let data = {};
    try { data = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); } catch { data = {}; }
    const buoni = Array.isArray(data.buoni) ? data.buoni : [];
    const eliminati = Array.isArray(data.eliminati) ? data.eliminati : [];
    const risultati = [];

    async function disattivaPromotionCode(codice) {
      try {
        const list = await stripe.promotionCodes.list({ code: codice, limit: 10 });
        for (const pc of list.data) {
          if (pc.active) {
            try { await stripe.promotionCodes.update(pc.id, { active: false }); } catch {}
          }
        }
      } catch {}
    }

    async function assicuraPromotionCode(codice) {
      try {
        const list = await stripe.promotionCodes.list({ code: codice, limit: 10 });
        const attivo = list.data.find((x) => x.active && !x.deleted);
        if (attivo) return 'promotion code gia attivo';
        const disattivo = list.data.find((x) => !x.active);
        if (disattivo) {
          await stripe.promotionCodes.update(disattivo.id, { active: true });
          return 'promotion code riattivato';
        }
        await stripe.promotionCodes.create({ coupon: codice, code: codice, active: true });
        return 'promotion code creato';
      } catch (e) {
        if (e && e.code === 'resource_already_exists') return 'promotion code gia esistente';
        return 'errore promotion code: ' + (e.message || e);
      }
    }

    for (const codiceRaw of eliminati) {
      const codice = String(codiceRaw || '').trim().toUpperCase();
      if (!codice) continue;
      await disattivaPromotionCode(codice);
      try {
        await stripe.coupons.del(codice);
        risultati.push({ codice, azione: 'cancellato in Stripe (eliminato in Admin) + promotion code spento' });
      } catch (e) {
        if (e && e.code === 'resource_missing') risultati.push({ codice, azione: 'gia assente in Stripe' });
        else risultati.push({ codice, azione: 'errore cancellazione: ' + (e.message || e) });
      }
    }

    for (const b of buoni) {
      const codice = String(b.codice || '').trim().toUpperCase();
      if (!codice) continue;
      const tipo = b.tipo || '%';
      const valore = Number(b.valore || 0);
      const attivo = !!b.attivo;

      if (!attivo) {
        await disattivaPromotionCode(codice);
        try {
          await stripe.coupons.del(codice);
          risultati.push({ codice, azione: 'cancellato in Stripe (disattivato in Admin) + promotion code spento' });
        } catch (e) {
          if (e && e.code === 'resource_missing') risultati.push({ codice, azione: 'gia assente in Stripe (disattivato)' });
          else risultati.push({ codice, azione: 'errore cancellazione: ' + (e.message || e) });
        }
        continue;
      }

      let esistente = null;
      try { esistente = await stripe.coupons.retrieve(codice); } catch {}
      let daRicreare = false;
      if (esistente && !esistente.deleted) {
        const importoGiusto = tipo === '%' ? (esistente.percent_off === valore) : (esistente.amount_off === Math.round(valore * 100) && esistente.currency === 'eur');
        if (!importoGiusto) daRicreare = true;
      }
      if (daRicreare) {
        try { await stripe.coupons.del(codice); } catch {}
        esistente = null;
      }
      if (!esistente || esistente.deleted) {
        try {
          if (tipo === '%') await stripe.coupons.create({ id: codice, percent_off: valore, duration: 'once', name: codice });
          else await stripe.coupons.create({ id: codice, amount_off: Math.round(valore * 100), currency: 'eur', duration: 'once', name: codice });
          risultati.push({ codice, azione: 'coupon creato in Stripe' });
        } catch (e) {
          if (e && e.code !== 'resource_already_exists') {
            risultati.push({ codice, azione: 'errore creazione coupon: ' + (e.message || e) });
            continue;
          }
        }
      } else {
        risultati.push({ codice, azione: 'coupon gia attivo in Stripe, importo giusto' });
      }
      const esitoPromo = await assicuraPromotionCode(codice);
      risultati.push({ codice, azione: esitoPromo });
    }

    return res.status(200).json({ ok: true, risultati });
  } catch (e) {
    return res.status(500).json({ error: e.message || String(e) });
  }
};
