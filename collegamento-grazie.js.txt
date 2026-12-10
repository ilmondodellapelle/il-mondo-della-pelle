// collegamento-grazie.js - File a parte, collega index a grazie.html senza toccare i pagamenti
// Caricato da index con una sola riga: <script src="/collegamento-grazie.js"></script> prima di </body>
// Fa 2 cose, senza toccare apertura Carta / Stripe:
// 1. Salva ordine in Admin PRIMA del pagamento, quando FINALE salva snapshot_ordine_86, con stato "In attesa", stesso ID di Stripe, con prodotti e indirizzo
// 2. Dopo che checkout è aperto, chiede all'API ogni 2 sec se è pagato, se sì apre grazie.html (che poi salva come "Nuovo" e mostra messaggio)
(function(){
  try{
    if(window._collegamentoGrazie86) return;
    window._collegamentoGrazie86 = true;
    var FIREBASE_CONFIG = {apiKey:"AIzaSyBabZpRL9LApSZpP9CubWDc98a-JZIdlcA",authDomain:"il-mondo-della-pelle.firebaseapp.com",projectId:"il-mondo-della-pelle",storageBucket:"il-mondo-della-pelle.firebasestorage.app",messagingSenderId:"1080937087626",appId:"1:1080937087626:web:3f7c9e5e6a3b8d2c1e0f"};
    function euro(v){ try{ return Number(v||0); }catch(e){ return 0; } }
    function getOrderId(){
      try{ var att = JSON.parse(localStorage.getItem('ordine_in_attesa_86')||'{}'); if(att && att.id) return String(att.id); }catch(e){}
      try{ if(window._orderId86) return String(window._orderId86); }catch(e){}
      return '';
    }
    function getSnapshot(){
      try{ var raw = localStorage.getItem('snapshot_ordine_86'); if(raw) return JSON.parse(raw); }catch(e){}
      return null;
    }
    // 1. Salva prima del pagamento, quando snapshot appare
    var ultimoSnapshotSalvato = '';
    var giaSalvatoInAttesa = {};
    function salvaInAttesa(){
      try{
        var snap = getSnapshot();
        if(!snap) return;
        var oid = getOrderId();
        if(!oid) return;
        var chiave = oid + '|' + JSON.stringify(snap).length + '|' + (snap.ts||'');
        if(giaSalvatoInAttesa[chiave]) return;
        // Solo se snapshot è recente (<30 min) e non è già stato salvato come Nuovo
        try{ if(snap.ts && (Date.now() - Number(snap.ts) > 30*60*1000)) return; }catch(e){}
        var cliente = snap.cliente || {};
        var itemsRaw = snap.items || [];
        var items = [];
        var totaleProdotti = 0;
        try{
          items = itemsRaw.map(function(it){
            var p = it.product || it.prodotto || it || {};
            var nome = p.nome || p.name || it.nome || 'Prodotto';
            var prezzo = Number(p.prezzo || p.price || it.prezzo || 0);
            var qty = Number(it.qty || it.quantita || it.quantity || 1);
            var taglia = p.taglia || p.size || it.taglia || '';
            var id = p.id || it.id || '';
            totaleProdotti += prezzo * qty;
            return { product: { id: String(id||''), nome: String(nome||''), prezzo: prezzo, sconto: 0, colore: String(p.colore||''), taglia: String(taglia||''), categoria: String(p.categoria||''), pezzoUnico: false, immagine: String(p.immagine||p.image||''), immagini: [], descrizione: '', condizioni: '', materiale: '', marca: '', genere: '', disponibilita: '' }, qty: qty };
          });
        }catch(e){}
        if(items.length === 0) return;
        // Non sovrascrivere se già salvato come Nuovo da grazie.html: grazie.html salva con stato Nuovo, noi salviamo solo In attesa se non c'è ancora
        // Usiamo merge, e stato In attesa solo se non esiste ancora come Nuovo - per sicurezza, salviamo solo se non abbiamo già salvato questo oid come In attesa
        giaSalvatoInAttesa[chiave] = true;
        try{
          if(!window.firebase || !window.firebase.apps || window.firebase.apps.length === 0){
            try{ window.firebase.initializeApp(FIREBASE_CONFIG); }catch(e){}
          }
          var db = window.firebase.firestore();
          var ordine = {
            id: String(oid),
            data: new Date().toISOString(),
            cliente: { nome: String(cliente.nome||''), email: String(cliente.email||''), telefono: String(cliente.telefono||''), indirizzo: String(cliente.indirizzo||''), cap: String(cliente.cap||''), citta: String(cliente.citta||'') },
            items: items,
            totale: Number(snap.totale || totaleProdotti || 0),
            totaleProdotti: Number(totaleProdotti||0),
            sconto: 0,
            metodoPagamento: String(snap.metodo || 'carta'),
            stato: 'In attesa',
            tracking: '',
            tipoSpedizione: String(snap.tipoSpedizione || snap.tipoSped || ''),
            dataRitiro: String(snap.dataRitiro || ''),
            fasciaRitiro: String(snap.fasciaRitiro || '')
          };
          db.collection('ordini').doc(String(oid)).set(ordine, {merge:true}).catch(function(){});
        }catch(e){}
      }catch(e){}
    }
    // Controlla snapshot ogni 1 sec, senza toccare pagamento: se appare, salva in attesa
    setInterval(salvaInAttesa, 1000);
    // 2. Dopo che checkout è aperto, chiedi all'API ogni 2 sec se è pagato, se sì apri grazie.html
    var giaAperto = false;
    var ultimoSid = '';
    setInterval(function(){
      try{
        if(giaAperto) return;
        if(window.location.pathname.indexOf('grazie.html')!==-1) return;
        // Solo se checkout è davvero aperto ora
        var checkoutEl = document.getElementById('embedded-checkout-86h');
        var aperto = false;
        try{
          if(window._checkout86h) aperto = true;
          if(checkoutEl && checkoutEl.offsetParent !== null && checkoutEl.innerHTML && checkoutEl.innerHTML.length > 100) aperto = true;
          if(!aperto) return;
        }catch(e){ return; }
        // Solo sessionId di questa apertura, da window, non da localStorage vecchio
        var sid = window._sessionIdStripe86 || '';
        if(!sid) return;
        var oid = getOrderId();
        if(!oid) return;
        if(ultimoSid !== sid){ ultimoSid = sid; giaAperto = false; }
        var urlApi = '/api/create-payment-intent';
        try{ var u = (window.localStorage.getItem('stripe_url')||'').trim(); if(u && u.indexOf('vercel')!==-1) urlApi = u; }catch(e){}
        fetch(urlApi, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({action:'session_total', sessionId: sid})})
        .then(function(r){ return r.json(); }).then(function(d){
          try{
            var pagato = (d && (d.paid === true || d.payment_status === 'paid' || d.status === 'complete'));
            if(!pagato) return;
            var oidStripe = (d && d.orderId) || '';
            if(oidStripe && String(oidStripe) !== String(oid)) return;
            if(giaAperto) return;
            giaAperto = true;
            var tot = (d && (d.totale != null ? d.totale : d.total)) || '';
            var dest = '/grazie.html?order=' + encodeURIComponent(oid) + '&session_id=' + encodeURIComponent(sid) + (tot !== '' ? '&totale=' + encodeURIComponent(tot) : '');
            window.location.href = dest;
          }catch(e){}
        }).catch(function(){});
      }catch(e){}
    }, 2000);
  }catch(e){}
})();
