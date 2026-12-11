(()=>{'use strict';
let pending,loaded=0;
function history(){if(!pending||Date.now()-loaded>15000){loaded=Date.now();pending=fetch('/api/commercial/client-history',{cache:'no-store'}).then(async r=>{if(!r.ok)throw Error('Documents indisponibles');return (await r.json()).byClient||{};}).catch(e=>{pending=undefined;throw e;});}return pending;}
function make(tag,text){const el=document.createElement(tag);if(text)el.textContent=text;return el;}
function euro(n){return typeof n==='number'&&Number.isFinite(n)?n.toLocaleString('fr-FR',{style:'currency',currency:'EUR'}):'Montant à confirmer';}
window.mavikCommercialHistory=async function(heading,clientId){
  const card=heading.parentElement;if(!card||card.querySelector('[data-commercial-history]'))return;
  const details=make('details');details.dataset.commercialHistory='1';details.style.cssText='margin:14px 0 6px;padding:12px;border:1px solid #40636f;border-radius:10px';
  const label=make('summary','Devis et factures · Chargement…');label.style.cssText='cursor:pointer;color:#c6e8a1;font-weight:700';details.append(label);card.append(details);
  try{
    const rows=(await history())[clientId]||[];if(!details.isConnected)return;
    const quotes=rows.filter(r=>r.type==='Devis'),invoices=rows.filter(r=>r.type==='Facture');
    label.textContent='Devis et factures ('+quotes.length+' devis · '+invoices.length+' facture'+(invoices.length===1?'':'s')+(rows.length>quotes.length+invoices.length?' · '+(rows.length-quotes.length-invoices.length)+' autre(s) document(s)':'')+')';
    details.open=rows.length>0;
    for(const [title,items] of [['Devis',quotes],['Factures',invoices],['Rapports et autres documents',rows.filter(r=>!['Devis','Facture'].includes(r.type))]]){
      const h=make('strong',title);h.style.display='block';h.style.margin='12px 0 4px';details.append(h);
      if(!items.length){details.append(make('p','Aucun document enregistré.'));continue;}
      const ul=make('ul');ul.style.cssText='margin:0;padding-left:22px';
      for(const row of items){
        const li=make('li');li.style.cssText='margin:8px 0;overflow-wrap:anywhere';
        li.append(make('strong',row.number+' · '+euro(row.total)),make('div',[row.vehicle,row.date,row.status].filter(Boolean).join(' · ')));
        const link=make('a',row.url?'Ouvrir le PDF':row.quoteId?'Voir / préparer le document':'PDF non enregistré');
        if(row.url){link.href=row.url;link.target='_blank';link.rel='noopener';}
        else if(row.quoteId)link.href='/documents-commercial?client='+encodeURIComponent(clientId)+'&quote='+encodeURIComponent(row.quoteId);
        link.style.cssText='color:#b6df80;display:inline-block;margin-top:3px';li.append(link);ul.append(li);
      }details.append(ul);
    }
    const a=make('a','Gérer les devis et factures de ce client');a.href='/documents-commercial?client='+encodeURIComponent(clientId);a.style.cssText='display:inline-block;color:#b6df80;margin:12px 0 3px';details.append(a);const imp=make('a','Importer un PDF existant');imp.href='/documents-commercial?client='+encodeURIComponent(clientId)+'#import';imp.style.cssText='display:block;color:#b6df80;margin:8px 0';details.append(imp);const batch=make('a','Importer les archives en groupe');batch.href='/documents-commercial#batchImport';batch.style.cssText='display:block;color:#b6df80;margin:8px 0';details.append(batch);
  }catch{details.remove();}
};
})();
