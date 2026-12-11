'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const mod=require('./commercial-documents');
const db={clients:[{id:'cl',name:'Monsieur Test',address:'10 rue de démonstration, 64990 Villefranque',email:'exemple@example.invalid'}],vehicles:[{id:'v',brand:'BMW',model:'GS',registration:'EX-000-EX'}],quotes:[{id:'q',number:'DEV-2026-0037',clientId:'cl',vehicleId:'v',totalTtc:550,depositTtc:275,discountAmountTtc:50,status:'Accepté'},{id:'r',number:'DEV-2026-0038',clientId:'cl',vehicleId:'v',totalTtc:1200,status:'Accepté'}],documents:[{id:'old',category:'Facture',number:'FAC202611002',status:'Acquittée'}]};
const store={list:t=>db[t],create(t,o){const row={...o,id:'new'+db[t].length};db[t].push(row);return row;},update(t,id,o){const r=db[t].find(x=>x.id===id);Object.assign(r,o);return r;},remove(t,id){db[t]=db[t].filter(x=>x.id!==id);}};
assert.equal(mod.nextInvoice('FAC202611002','2026-11-30',true),'FAC202611003');
assert.equal(mod.nextInvoice('FAC202611002','2026-12-01',true),'FAC202612003');
assert.equal(mod.nextInvoice('FAC202611002','2026-12-01',false),'FAC202612003');
assert.throws(()=>mod.nextInvoice('FAC202612001','2026-11-30',true));
assert.throws(()=>mod.invoiceNext(store));
mod.installGuards(store);
const user={id:'direction'};
const osBank=require('node:os');const bankTemp=fs.mkdtempSync(path.join(osBank.tmpdir(),'mavik-bank-test-'));store.DATA_FILE=path.join(bankTemp,'gcos-local.json');process.on('exit',()=>fs.rmSync(bankTemp,{recursive:true,force:true}));
assert.throws(()=>mod.configureBank(store,{holder:'Test',bank:'Test',iban:'FR00INVALID',bic:'TESTFRPP',verified:true},user));
mod.configureBank(store,{holder:'TEST SYNTHETIQUE',bank:'BANQUE TEST',iban:'FR1420041010050500013M02606',bic:'TESTFRPP',verified:true},user);

mod.initialize(store,{last:'FAC202611002',monthlyReset:false,exclusive:true},user);
assert.throws(()=>mod.initialize(store,{last:'FAC202611002',monthlyReset:true,exclusive:true},user));
const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const p={scope:'Nettoyage cryogénique des parties mécaniques accessibles, moteur, cadre et transmission. Traitement antirouille localisé.',reserves:'Sans protection anticorrosion. Les reprises de peinture restent à la charge du client.',offered:'Inspection préalable offerte',treatment:true,publicChecked:true,annexes:true};
const attach=(id,b,t)=>({...b,previewToken:mod.fingerprint(mod.snapshot(store,id,b,t))});
const d=mod.issue(store,'q',attach('q',p,'quote'),'quote',user);assert.equal(d.number,'DEV-2026-0037');assert.equal(d.totalHt,458.33);assert.equal(d.vatAmount,91.67);
assert.equal(mod.issue(store,'q',p,'quote',user).id,d.id);
assert.throws(()=>store.update('documents',d.id,{number:'FAUX'}));assert.throws(()=>store.remove('quotes','q'));assert.throws(()=>store.remove('documents','old'));
const b={...p,approvedQuote:true,serviceDate:day,dueDate:day,paid:275,payment:'Acompte : 275 EUR par virement.'};
assert.throws(()=>mod.issue(store,'q',{...b,previewToken:'invalid'},'invoice',user));
const first=mod.issue(store,'q',attach('q',b,'invoice'),'invoice',user);assert.equal(first.balanceTtc,275);assert.equal(first.totalTtc,550);
const second=mod.issue(store,'r',attach('r',{...b,paid:1200},'invoice'),'invoice',user);assert.equal(second.status,'Acquittée');assert.equal(Number(second.number.slice(-3)),Number(first.number.slice(-3))+1);assert.equal(mod.issue(store,'q',b,'invoice',user).id,first.id);
const output=process.argv[2];if(output){fs.mkdirSync(output,{recursive:true});fs.writeFileSync(path.join(output,'EXEMPLE-DEVIS.pdf'),Buffer.from(d.commercialPdf,'base64'));fs.writeFileSync(path.join(output,'EXEMPLE-FACTURE.pdf'),Buffer.from(first.commercialPdf,'base64'));}
console.log('OK: PDF, TVA, remise, acomptes, séquence, changement de mois, double validation, protection des archives et aperçu périmé.');
const history=mod.clientHistory(store);
assert.equal(history.cl.filter(x=>x.type==='Devis').length,2);
assert.equal(history.cl.filter(x=>x.type==='Facture').length,2);
assert.ok(history.cl.some(x=>x.type==='Facture'&&x.url.startsWith('/api/commercial/pdf/')));
assert.equal(history.cl.find(x=>x.type==='Devis'&&x.number==='DEV-2026-0037').total,550);
const page='<head></head><body><details id="clients-vehicules"></details><script>for(const client of list){const heading=document.createElement("strong"); heading.textContent = name;}</script></body>';
assert.ok(mod.injectDirectory(page).includes('queueMicrotask(() => window.mavikCommercialHistory(heading,client.id))'));
console.log('OK : historique par client et insertion dans Clients et véhicules.');
const os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'mavik-import-test-'));
try{
  store.DATA_FILE=path.join(temp,'gcos-local.json');
  const bytes=Buffer.from(d.commercialPdf,'base64');
  // Different original PDF bytes, still valid PDF.
  const source=Buffer.concat([bytes,Buffer.from('\n% Original archive test')]);
  const imported=mod.importPdf(store,{clientId:'cl',type:'quote',number:'REF-EXTERNE-001',date:day,total:550,pdf:source.toString('base64'),confirm:true},user);
  assert.equal(imported.number,'REF-EXTERNE-001');
  assert.deepEqual(fs.readFileSync(path.join(temp,'commercial-pdf',imported.commercialKey+'.pdf')),source);
  assert.equal(mod.importPdf(store,{clientId:'cl',type:'quote',number:'REF-EXTERNE-001',date:day,total:550,pdf:source.toString('base64'),confirm:true},user).id,imported.id);
  assert.ok(mod.clientHistory(store).cl.some(x=>x.number==='REF-EXTERNE-001'));
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log('OK : import de PDF historique sans modification des octets ni renumérotation.');
db.vehicles[0].clientId='cl';db.photos=[];
const batchTemp=fs.mkdtempSync(path.join(os.tmpdir(),'mavik-batch-test-'));store.DATA_FILE=path.join(batchTemp,'gcos-local.json');
try{
const input=Buffer.concat([Buffer.from(d.commercialPdf,'base64'),Buffer.from('\n% batch original')]);
const body={clientId:'cl',vehicleId:'v',kind:'quote',title:'Devis provisoire',provisional:true,date:day,number:'DEV-2026-0037',total:550,confirm:true,mime:'application/pdf',data:input.toString('base64'),sha256:require('node:crypto').createHash('sha256').update(input).digest('hex')};
assert.throws(()=>mod.batchImport(store,{...body,vehicleId:'wrong'},user));assert.throws(()=>mod.batchImport(store,{...body,sha256:'wrong'},user));assert.throws(()=>mod.batchImport(store,{...body,confirm:false},user));
assert.equal(mod.batchImport(store,body,user).title,'Devis provisoire');assert.equal(mod.batchImport(store,body,user).already,true);
assert.equal(db.documents.find(x=>x.commercialSha256===body.sha256).quoteId,'');
const image=Buffer.alloc(100);image[0]=255;image[1]=216;const photo={...body,kind:'photo',mime:'image/jpeg',title:'Photo test',data:image.toString('base64'),sha256:require('node:crypto').createHash('sha256').update(image).digest('hex')};
assert.throws(()=>mod.batchImport(store,{...photo,vehicleId:''},user));mod.batchImport(store,photo,user);assert.equal(mod.batchImport(store,photo,user).already,true);assert.equal(db.photos.length,1);assert.equal(db.photos[0].vehicleId,'v');assert.equal(mod.batchDirectory(store).clients[0].vehicles[0].id,'v');
assert.ok(mod.clientHistory(store).cl.some(x=>x.status.includes('provisoire')));
console.log('OK: import groupe, photos rattachées, originaux, validation, empreintes et absence de doublons.');
}finally{fs.rmSync(batchTemp,{recursive:true,force:true});}
