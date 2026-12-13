// leggi-firebase.js - fa SOLO lettura da Firebase, non salva niente
(function(){
  function fmt(n){ var v=Number(n||0); if(!isFinite(v)) v=0; return "€ " + v.toFixed(2).replace(".", ","); }
  function getId(){
    try{ var u=new URLSearchParams(location.search); var id=u.get("ordine")||""; if(id) return String(id); }catch(e){}
    return "";
  }
  function render(o, idUrl){
    if(!o || !o.cliente) return;
    var nc = String(((o.cliente.nome||"")+" "+(o.cliente.cognome||"")).trim());
    var h = "<div style='margin:16px 0 8px;font-weight:800;font-size:14px'>Dati cliente</div>";
    if(nc) h += "<div class='row'><span>NOME E COGNOME:</span><b>"+nc+"</b></div>";
    if(o.cliente.telefono) h += "<div class='row'><span>TELEFONO:</span><b>"+o.cliente.telefono+"</b></div>";
    if(o.cliente.email) h += "<div class='row'><span>E-MAIL:</span><b>"+o.cliente.email+"</b></div>";
    var tp = String(o.tipoSpedizione||"").toLowerCase();
    if(tp==="spedizione"){
      var ind = String(((o.cliente.indirizzo||o.cliente.via)||"")+" "+(o.cliente.cap||"")+" "+(o.cliente.citta||"")).trim();
      if(ind) h += "<div class='row'><span>INDIRIZZO:</span><b>"+ind+"</b></div>";
    } else if(tp==="ritiro"){
      var rt = String(((o.dataRitiro||"")+" "+(o.fasciaRitiro||"")).trim());
      if(rt) h += "<div class='row'><span>RITIRO:</span><b>"+rt+"</b></div>";
    }
    var elCli = document.getElementById("datiCliente"); if(elCli) elCli.innerHTML = h;
    if(o.items && Array.isArray(o.items) && o.items.length){
      var hp = "<div style='margin:16px 0 8px;font-weight:800;font-size:14px'>Prodotto</div>";
      o.items.forEach(function(it){
        var p = it.product || it;
        var ar = String(it.art || p.art || it.id || p.id || "").trim();
        var nm = String(it.nome || p.nome || it.name || "Prodotto");
        var co = String(it.colore || p.colore || "");
        var tg = String(it.taglia || p.taglia || "");
        var pr = Number(it.prezzo || p.prezzo || it.price || 0);
        var q = Number(it.qty || it.quantita || 1);
        var left = ""; if(ar) left += "Art. "+ar+" - "; left += nm; if(co) left += " - "+co; if(tg) left += " - Taglia "+tg;
        hp += "<div class='row'><span>"+left+"</span><b>"+fmt(pr*q)+"</b></div>";
      });
      var elProd = document.getElementById("prodotto"); if(elProd) elProd.innerHTML = hp;
    }
    try{
      var elSub = document.getElementById("ordineSub");
      if(elSub) elSub.textContent = "Ordine #"+String(o.id||idUrl)+"  •  "+(o.metodoPagamento||o.metodo||"carta")+(o.cliente.email?"  -  "+o.cliente.email:"");
    }catch(e){}
  }
  function fetchOrd(){
    var idUrl = getId();
    if(!idUrl) return;
    try{
      if(!window.firebase) return;
      if(!window.firebase.apps || window.firebase.apps.length===0){
        window.firebase.initializeApp({apiKey:"AIzaSyBabZpRL9LApSZpP9CubWDc98a-JZIdlcA",authDomain:"il-mondo-della-pelle.firebaseapp.com",projectId:"il-mondo-della-pelle",storageBucket:"il-mondo-della-pelle.firebasestorage.app",messagingSenderId:"1080937087626",appId:"1:1080937087626:web:3f7c9e5e6a3b8d2c1e0f"});
      }
      var db = window.firebase.firestore();
      db.collection("ordini").doc(String(idUrl)).get().then(function(doc){
        if(!doc.exists) return;
        var o = doc.data(); if(!o) return;
        render(o, idUrl);
      }).catch(function(){});
    }catch(e){}
  }
  function ls(src, cb){ var s=document.createElement("script"); s.src=src; s.onload=cb; s.onerror=cb; document.head.appendChild(s); }
  if(window.firebase && window.firebase.firestore){ fetchOrd(); }
  else { ls("https://www.gstatic.com/firebasejs/8.10.1/firebase-app.js", function(){ ls("https://www.gstatic.com/firebasejs/8.10.1/firebase-firestore.js", fetchOrd); }); }
})();
