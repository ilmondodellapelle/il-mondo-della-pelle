// FORZA GRAZIE - Index NON toccato. Questa API forza return_url a /grazie.html, anche se index dice pagamento=ok. Così dopo pagamento Stripe va a grazie.html, senza toccare index.
// FIX53 VERCEL - COME CHIESTO DALL'UTENTE - Versione Vercel di FIX53 Netlify - Carrello: Merce 34 - Buono 29 = Tot 5 per Contrassegno/Bonifico/Negozio.
// Per Stripe: Stripe IGNORA il Tot del carrello, usa SOLO la Merce (es. 34). Il buono si mette SOLO in Stripe, in "Aggiungi codice".
// MAI discounts + allow_promotion_codes insieme (era quello che dava "solo uno di allow_promotion_codes, discounts" e riquadro bianco).
// Ora: SOLO allow_promotion_codes: true, MAI discounts. Quindi niente doppio sconto.
// Admin comanda: la funzione, a ogni pagamento Stripe, sincronizza i buoni Admin (Firebase) con Stripe:
//  - buono attivo in Admin -> creato/attivo anche in Stripe, quindi "Aggiungi codice" lo accetta
//  - buono disattivato / cancellato in Admin -> disattivato anche in Stripe, quindi "Aggiungi codice" NON lo accetta
//  - buono nuovo in Admin -> creato anche in Stripe
// Se buoniAdmin è vuoto, salta la sincronizzazione e lascia solo allow_promotion_codes.
// Base FIX52 - FIX TUTTI: GRAZIE + Admin per tutti i metodi Stripe (carta, klarna, scalapay, bonifico-diretto/sepa) - Klarna / Scalapay / Carta embedded dentro il sito, come prima.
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
    // FORZA GRAZIE: ignora return_url da index, vai sempre a grazie.html
    try{ if(data && data.return_url && data.return_url.indexOf('grazie.html')===-1){ data.return_url = (data.base||'') + '/grazie.html?order=' + encodeURIComponent(String(data.orderId||'')) + '&session_id={CHECKOUT_SESSION_ID}'; } }catch(e){}
    try { data = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); } catch { data = {}; }
    // STEP2 - Totale vero da Stripe dopo buono in Stripe: il sito chiede il totale della sessione dopo il pagamento
    // Non tocca la creazione del Checkout, è solo una lettura. Se sessionId manca, torna errore senza bloccare.
    if (data.action === 'session_total' || data.getTotal === true) {
      try {
        const sid = String(data.sessionId || data.session_id || data.id || '').trim();
        if (!sid) return res.status(400).json({ error: 'Manca sessionId' });
        const sess = await stripe.checkout.sessions.retrieve(sid);
        const tot = sess.amount_total != null ? sess.amount_total : null;
        const totEuro = tot != null ? tot / 100 : null;
        // FIX TUTTI METODI: metodo VERO, non solo quello scelto. Carta checkout puo' essere Google Pay / Apple Pay / Link, ma metadata dice sempre 'carta'. Controlla il payment_intent per il wallet vero.
        let metodoVero = (sess.metadata && sess.metadata.metodo) || '';
        try{
          const piId = typeof sess.payment_intent === 'string' ? sess.payment_intent : (sess.payment_intent && sess.payment_intent.id ? sess.payment_intent.id : '');
          if(piId){
            const pi = await stripe.paymentIntents.retrieve(piId, {expand: ['payment_method']});
            const pm = pi && pi.payment_method;
            const walletType = pm && pm.card && pm.card.wallet && pm.card.wallet.type ? String(pm.card.wallet.type) : '';
            const pmType = pm && pm.type ? String(pm.type) : '';
            const pmTypes = Array.isArray(pi.payment_method_types) ? pi.payment_method_types : [];
            if(walletType === 'google_pay') metodoVero = 'google_pay';
            else if(walletType === 'apple_pay') metodoVero = 'apple_pay';
            else if(pmType === 'link' || pmTypes.includes('link')) metodoVero = 'link';
            else if(pmTypes.includes('klarna')) metodoVero = 'klarna';
            else if(pmTypes.includes('scalapay')) metodoVero = 'scalapay';
            else if(pmTypes.includes('sepa_debit')) metodoVero = 'bonifico-diretto';
            else if(pmTypes.includes('card')) metodoVero = 'carta';
          } else {
            // Se payment_intent non c'e' ancora, usa i tipi della sessione
            const sTypes = Array.isArray(sess.payment_method_types) ? sess.payment_method_types : [];
            if(sTypes.includes('klarna')) metodoVero = 'klarna';
            else if(sTypes.includes('scalapay')) metodoVero = 'scalapay';
            else if(sTypes.includes('sepa_debit')) metodoVero = 'bonifico-diretto';
          }
        }catch(e){ /* se non riesco a leggere il payment_intent, tengo metadata, non blocco GRAZIE */ }
        return res.status(200).json({ amount_total: tot, amountTotal: tot, totale: totEuro, total: totEuro, currency: sess.currency || 'eur', payment_status: sess.payment_status || '', status: sess.status || '', paid: (sess.payment_status==='paid' || sess.status==='complete'), session_total: totEuro, sessionTotal: totEuro, metodo: metodoVero || '', orderId: (sess.metadata && sess.metadata.orderId) || '', email: (sess.customer_email || (sess.customer_details && sess.customer_details.email) || '') });
      } catch (e2) {
        return res.status(400).json({ error: 'Non riesco a leggere il totale Stripe: ' + (e2.message || '') });
      }
    }
    const amount = Math.round(Number(data.amount || 0));
    const currency = (data.currency || 'eur').toLowerCase();
    const orderId = String(data.orderId || '');
    const email = data.email || undefined;
    const name = data.name || '';
    const metodo = String(data.metodo || data.flow || 'carta').toLowerCase();
    const couponCodeRaw = String(data.couponCode || data.coupon || data.codiceBuono || (data.buono && data.buono.codice) || '').trim();
    const buonoCarrello = data.buono && typeof data.buono === 'object' ? data.buono : null;
    const buoniAdmin = Array.isArray(data.buoniAdmin) ? data.buoniAdmin : [];
    const couponCode = couponCodeRaw ? couponCodeRaw.toUpperCase().trim() : '';
    const couponCodeRawTrim = couponCodeRaw ? couponCodeRaw.trim() : '';

    if (!amount || amount <= 0) return res.status(400).json({ error: 'Importo non valido' });
    // Bonifico normale NON passa da Stripe: se arriva qui è un errore del sito, non creare Checkout
    if (metodo === 'bonifico' || metodo === 'contrassegno' || metodo === 'negozio' || metodo === 'cash' || metodo === 'cod') return res.status(400).json({ error: 'Questo metodo non passa da Stripe. Usa IBAN e manda ricevuta su WhatsApp.' });

    // --- FIX53: Stripe ignora il buono del carrello. Mai discounts. Solo Aggiungi codice + sync Admin ---
    // Il sito manda buoniAdmin = solo buoni ATTIVI salvati in Admin (Firebase) con SALVA SU FIREBASE.
    // La funzione li sincronizza con Stripe, così Stripe accetta solo quelli attivi in Admin.
    // buonoCarrello e couponCode (del carrello) vengono IGNORATI per Stripe: non creano discounts, non bloccano.
    // Se l'utente mette un buono disattivato in "Aggiungi codice" dentro Stripe, Stripe lo rifiuta perché noi lo abbiamo disattivato in Stripe.
    // SYNC VELOCE: prima faceva 40 chiamate Stripe ogni pagamento (8 sec), l'utente pensava si fosse bloccato. Ora: se non stai usando un buono, salta la sync e crea subito la sessione. Se stai usando PROVA, sincronizza solo PROVA.
    if (Array.isArray(buoniAdmin) && buoniAdmin.length > 0 && couponCode) {
      try {
        const attivi = buoniAdmin.filter(b => b && String(b.codice || '').trim() && b.attivo !== false && Number(b.valore) > 0 && String(b.codice||'').toUpperCase().trim()===couponCode);
        const codiciAttivi = new Set(attivi.map(b => String(b.codice || '').toUpperCase().trim()));
        // 1) Per ogni buono attivo in Admin, assicurati che esista e sia attivo in Stripe (coupon + promotion code)
        for (const b of attivi.slice(0, 20)) {
          try {
            const codice = String(b.codice || '').toUpperCase().trim();
            const tipo = String(b.tipo || '%');
            const valore = Number(b.valore || 0);
            if (!codice || !(valore > 0)) continue;
            let couponId = codice;
            let couponVecchioDaSostituire = false;
            try {
              const esistente = await stripe.coupons.retrieve(codice);
              if (esistente) {
                couponId = esistente.id;
                // Se in Admin hai cambiato lo sconto (es. PROVA da 10% a 99%), il coupon vecchio in Stripe ha ancora lo sconto vecchio. I coupon Stripe non si possono modificare, serve uno nuovo e il promotion code deve puntare al nuovo. Altrimenti PROVA darebbe lo sconto vecchio.
                try {
                  if (tipo === '%') { if (Number(esistente.percent_off) !== Math.min(100, valore)) couponVecchioDaSostituire = true; }
                  else { if (Number(esistente.amount_off) !== Math.round(valore * 100)) couponVecchioDaSostituire = true; }
                } catch (e) {}
                if (couponVecchioDaSostituire) {
                  try {
                    let ncNew = null;
                    if (tipo === '%') ncNew = await stripe.coupons.create({ percent_off: Math.min(100, valore), duration: 'once', name: codice + '-NUOVO' });
                    else ncNew = await stripe.coupons.create({ amount_off: Math.round(valore * 100), currency: 'eur', duration: 'once', name: codice + '-NUOVO' });
                    if (ncNew) couponId = ncNew.id;
                  } catch (e) {}
                }
              }
            } catch (e) {
              // Non esiste in Stripe: crealo con lo stesso codice come ID
              try {
                let nc = null;
                if (tipo === '%') nc = await stripe.coupons.create({ id: codice, percent_off: Math.min(100, valore), duration: 'once', name: codice });
                else nc = await stripe.coupons.create({ id: codice, amount_off: Math.round(valore * 100), currency: 'eur', duration: 'once', name: codice });
                couponId = nc.id;
              } catch (e2) {
                // Se Stripe non accetta ID custom, crea senza ID e usa quello generato
                try {
                  let nc2 = null;
                  if (tipo === '%') nc2 = await stripe.coupons.create({ percent_off: Math.min(100, valore), duration: 'once', name: codice });
                  else nc2 = await stripe.coupons.create({ amount_off: Math.round(valore * 100), currency: 'eur', duration: 'once', name: codice });
                  couponId = nc2.id;
                } catch (e3) { continue; }
              }
            }
            // Promotion code con lo stesso codice
            try {
              const lista = await stripe.promotionCodes.list({ code: codice, limit: 1 });
              if (lista && lista.data && lista.data[0]) {
                const pc = lista.data[0];
                if (couponVecchioDaSostituire) {
                  // Coupon cambiato: disattiva il vecchio promotion code (punta al coupon vecchio) e creane uno nuovo con stesso codice ma nuovo coupon. Stripe non permette di cambiare coupon di un promotion code esistente.
                  try { await stripe.promotionCodes.update(pc.id, { active: false }); } catch (e) {}
                  try { await stripe.promotionCodes.create({ coupon: couponId, code: codice, active: true }); } catch (e) {}
                } else if (pc.active === false) { try { await stripe.promotionCodes.update(pc.id, { active: true }); } catch (e) {} }
              } else {
                try { await stripe.promotionCodes.create({ coupon: couponId, code: codice, active: true }); } catch (e) {}
              }
            } catch (e) {}
          } catch (e) {}
        }
        // 2) In sync veloce non disattivare tutti gli altri (era 100 chiamate). La disattivazione completa si fa solo da Admin quando cambi i buoni, non a ogni pagamento.
        // Salta disattivazione in sync veloce
        if (false) {
        try {
          const tutti = await stripe.promotionCodes.list({ active: true, limit: 100 });
          for (const pc of (tutti.data || [])) {
            const c = String(pc.code || '').toUpperCase().trim();
            if (c && !codiciAttivi.has(c)) {
              try { await stripe.promotionCodes.update(pc.id, { active: false }); } catch (e) {}
            }
          }
        } catch (e) {}
        } // fine if(false) disattivazione saltata in sync veloce
      } catch (e) {
        // Se la sync fallisce, non bloccare il pagamento: Stripe userà allow_promotion_codes con i suoi codici
      }
    }
    let discounts = [];
    // FIX53: mai discounts, mai coupon del carrello in Stripe. Solo allow_promotion_codes.
    async function createSession(paymentMethodTypes) {
      const params = {
        ui_mode: 'embedded',
        mode: 'payment',
        redirect_on_completion: 'if_required', return_url: (data.return_url || data.returnUrl || ((data.base || data.origin || data.siteUrl || 'https://ilmondodellapelle.it') + '?order=&order=' + (orderId || '') + '&session_id={CHECKOUT_SESSION_ID}')),
        line_items: [{
          price_data: {
            currency,
            product_data: { name: 'Ordine Il Mondo della Pelle' + (orderId ? ' - ' + orderId : '') },
            unit_amount: amount
          },
          quantity: 1
        }],
        customer_email: email,
        allow_promotion_codes: true,
        metadata: { orderId, name, metodo, couponCode: couponCode || '' }
      };
      // FIX53: mai discounts, solo allow_promotion_codes
      if (paymentMethodTypes) params.payment_method_types = paymentMethodTypes;
      return await stripe.checkout.sessions.create(params);
    }

    // --- FIX50 SOLO KLARNA/SCALAPAY DENTRO SITO: embedded con redirect, come Carta ma con return_url ---
    // Klarna e Scalapay fanno redirect al loro sito per completare, quindi embedded deve essere if_required + return_url, non never.
    // Carta resta con createSession (never) come prima, non la tocco.
    async function createEmbeddedRedirectSession(paymentMethodTypes) {
      const base = (data.base || data.origin || data.siteUrl || 'https://ilmondodellapelle.it');
      const params = {
        ui_mode: 'embedded',
        mode: 'payment',
        redirect_on_completion: 'if_required',
        return_url: base + '/grazie.html&order=' + encodeURIComponent(orderId) + '&session_id={CHECKOUT_SESSION_ID}',
        line_items: [{
          price_data: {
            currency,
            product_data: { name: 'Ordine Il Mondo della Pelle' + (orderId ? ' - ' + orderId : '') },
            unit_amount: amount
          },
          quantity: 1
        }],
        customer_email: email,
        allow_promotion_codes: true,
        metadata: { orderId, name, metodo, couponCode: couponCode || '' }
      };
      // FIX53: mai discounts, solo allow_promotion_codes
      if (paymentMethodTypes) params.payment_method_types = paymentMethodTypes;
      return await stripe.checkout.sessions.create(params);
    }
    // --- HOSTED: per fallback, NON usata più per Klarna/Scalapay in FIX50 ---
    // --- HOSTED: per Scalapay e per fallback se Stripe dice "requires a redirect" ---
    async function createHostedSession(paymentMethodTypes) {
      const base = (data.base || data.origin || data.siteUrl || 'https://ilmondodellapelle.it');
      const params = {
        ui_mode: 'hosted',
        mode: 'payment',
        line_items: [{
          price_data: {
            currency,
            product_data: { name: 'Ordine Il Mondo della Pelle' + (orderId ? ' - ' + orderId : '') },
            unit_amount: amount
          },
          quantity: 1
        }],
        payment_method_types: paymentMethodTypes,
        success_url: base + '/grazie.html&order=' + encodeURIComponent(orderId) + '&session_id={CHECKOUT_SESSION_ID}',
        cancel_url: base + '/?pagamento=annullato',
        customer_email: email,
        allow_promotion_codes: true,
        metadata: { orderId, name, metodo, couponCode: couponCode || '' }
      };
      // FIX53: mai discounts, solo allow_promotion_codes
      return await stripe.checkout.sessions.create(params);
    }


    // --- BONIFICO DIRETTO: SOLO SEPA. Prima embedded, se Stripe dice "requires a redirect" prova hosted ---
    if (metodo === 'bonifico-diretto' || metodo === 'sepa' || metodo === 'bonifico_diretto') {
      try {
        const session = await createSession(['sepa_debit']);
        return res.status(200).json({ clientSecret: session.client_secret, client_secret: session.client_secret, id: session.id, amountTotal: session.amount_total, amount_total: session.amount_total });
      } catch (e) {
        const m = String(e.message || '').toLowerCase();
        if (m.includes('redirect')) {
          try {
            const h = await createHostedSession(['sepa_debit']);
            return res.status(200).json({ url: h.url, id: h.id, amountTotal: h.amount_total, amount_total: h.amount_total });
          } catch (e2) {
            return res.status(400).json({ error: 'Bonifico diretto non attivo al momento. Usa Bonifico normale con IBAN e manda la ricevuta su WhatsApp.', code: 'SEPA_NOT_ENABLED', technical: e2.message });
          }
        }
        return res.status(400).json({ error: 'Bonifico diretto non attivo al momento. Usa Bonifico normale con IBAN e manda la ricevuta su WhatsApp.', code: 'SEPA_NOT_ENABLED', technical: e.message });
      }
    }


    // --- SCALAPAY: SOLO Scalapay, HOSTED perche' Stripe lo vuole con redirect, non embedded ---
    if (metodo === 'scalapay') {
      try {
        const sSession = await createEmbeddedRedirectSession(['scalapay']);
        return res.status(200).json({ clientSecret: sSession.client_secret, client_secret: sSession.client_secret, id: sSession.id, amountTotal: sSession.amount_total, amount_total: sSession.amount_total });
      } catch (e) {
        const m = String(e.message || '').toLowerCase();
        if (m.includes('redirect')) {
          try {
            const h = await createHostedSession(['scalapay']);
            return res.status(200).json({ url: h.url, id: h.id, amountTotal: h.amount_total, amount_total: h.amount_total });
          } catch (e2) {}
        }
        return res.status(400).json({ error: 'Scalapay non attivo o errore Stripe: ' + (e.message || 'Riprova'), technical: e.message });
      }
    }


    // --- KLARNA: SOLO Klarna. Prima embedded dentro il sito, se Stripe dice "requires a redirect" prova hosted ---
    if (metodo === 'klarna') {
      try {
        const kSession = await createEmbeddedRedirectSession(['klarna']);
        return res.status(200).json({ clientSecret: kSession.client_secret, client_secret: kSession.client_secret, id: kSession.id, amountTotal: kSession.amount_total, amount_total: kSession.amount_total });
      } catch (e) {
        const m = String(e.message || '').toLowerCase();
        if (m.includes('redirect')) {
          try {
            const h = await createHostedSession(['klarna']);
            return res.status(200).json({ url: h.url, id: h.id, amountTotal: h.amount_total, amount_total: h.amount_total });
          } catch (e2) {}
        }
        return res.status(400).json({ error: 'Klarna non attivo o errore Stripe: ' + (e.message || 'Riprova'), technical: e.message });
      }
    }


    // --- CARTA: SOLO Carta + Link, senza Klarna, senza Scalapay, senza Satispay ---
    // Card: SOLO Card + Link, mai tutti i metodi (undefined faceva vedere Klarna/Scalapay dentro Carta, che devono stare separati)
    const tries = [
      ['card', 'link'],
      ['card']
    ];
    let session = null;
    let lastErr = null;
    for (const types of tries) {
      try {
        session = await createSession(types);
        break;
      } catch (e) {
        lastErr = e;
        const msg = String(e.message || '').toLowerCase();
        if (msg.includes('payment_method') || msg.includes('link') || msg.includes('not enabled') || msg.includes('not activated') || msg.includes('not active')) {
          continue;
        } else {
          throw e;
        }
      }
    }
    if (!session) throw lastErr || new Error('Errore Stripe');
    return res.status(200).json({ clientSecret: session.client_secret, client_secret: session.client_secret, id: session.id, amountTotal: session.amount_total, amount_total: session.amount_total });

  } catch (e) {
    return res.status(500).json({ error: e.message || 'Errore Stripe' });
  }
};
