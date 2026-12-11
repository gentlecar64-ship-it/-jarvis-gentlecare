'use strict';
// MAVIK: documents commerciaux, sans dépendance PDF externe.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const logo = fs.readFileSync(path.join(__dirname,'gentlecare-commercial-logo.jpg'));
const COMPANY = ['GENTLECARE SARL · RCS Bayonne 105 817 647 · SIRET 105 817 647 00024', 'TVA FR83 105817647 · Capital social : 10 000 EUR (variable)', 'ZA Lantegia, chemin Lantegia, 64990 Villefranque · contact@gentlecare.fr · gentlecare.fr'];
const date = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date());
const fmt = n => (n/100).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}).replace(/\u202f/g,' ')+' EUR';
const cents = v => { const n=Number(v); if(!Number.isFinite(n)||n<0||n>10000000) fail('Montant invalide.'); return Math.round(n*100); };
const fail = (msg,status=400) => { throw Object.assign(new Error(msg),{status}); };
const clean = (v,max=4000) => String(v ?? '').trim().slice(0,max);
const active = r => r && !r.deletedAt && !r.archivedAt && !r.directoryRemovedAt && !r.directoryArchivedAt;
const actualDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
const invoicePattern = /^FAC(\d{4})(0[1-9]|1[0-2])(\d{3,})$/;
const numberKey = x => clean(x).replace(/[^a-z0-9]/gi,'').toUpperCase();
const invNo = d => numberKey(d.invoiceNumber || d.number || String(d.title||'').match(/\bFAC\d{9,}\b/i)?.[0]);
const records = (store, type) => store.list(type);
const issuedInvoice = d => /^facture$/i.test(d.category || '') && !!invNo(d) && !/brouillon/i.test(d.status||'');
const managed = d => d?.commercialIssued === true;
const settings = s => records(s,'documents').find(d=>d.commercialSeries===true);
const invoiceHistory = s => records(s,'documents').filter(issuedInvoice);
const compareInvoice = (a,b) => { const x=a.match(invoicePattern),y=b.match(invoicePattern); return (x[1]+x[2]).localeCompare(y[1]+y[2]) || Number(x[3])-Number(y[3]); };
function maxInvoice(store) {
  const values = invoiceHistory(store).map(invNo).filter(n=>invoicePattern.test(n));
  if(new Set(values).size!==values.length) fail('Doublons de factures existantes : contrôler les archives avant émission.',409);
  values.sort(compareInvoice);if(values.some((n,i)=>i>0&&Number(n.match(invoicePattern)[3])<=Number(values[i-1].match(invoicePattern)[3])))fail('Compteur historique non continu : rapprocher les archives.',409);return values.at(-1)||'';
}
function nextInvoice(last,day,reset) {
  const m=last.match(invoicePattern); if(!m) fail('Dernier numéro FAC incorrect.');
  const period=day.slice(0,7).replace('-',''); const old=m[1]+m[2];
  if(period<old) fail('Date antérieure à la dernière facture.',409);
  const seq=Number(m[3])+1;
  if(!Number.isSafeInteger(seq)) fail('Compteur hors limites.');
  return 'FAC'+period+String(seq).padStart(Math.max(3,m[3].length),'0');
}
function initialize(store,body,user) {
  if(settings(store)) fail('La série a déjà été configurée.',409);
  const last=numberKey(body.last), latest=maxInvoice(store);
  if(!invoicePattern.test(last) || compareInvoice(last,'FAC202611002')<0 || (latest && compareInvoice(last,latest)<0)) fail('Saisir le dernier numéro réellement émis (au moins FAC202611002 et toutes les factures archivées).');
  if(last.slice(3,9)>date().slice(0,7).replace('-','')) fail('Dernier numéro dans le futur.');
  if(body.monthlyReset!==false||body.exclusive!==true) fail('Confirmer le compteur continu et l’unicité du point de facturation.');
  return store.create('documents',{category:'Paramétrage commercial',title:'Série factures GentleCarE',commercialSeries:true,last,monthlyReset:false,exclusive:true,createdBy:user.id});
}
function invoiceNext(store) {
  const cfg=settings(store); if(!cfg) fail('Configurer la série avec le dernier numéro réel avant émission.',409);
  const local=maxInvoice(store);
  const last=local&&compareInvoice(local,cfg.last)>0?local:cfg.last;
  return nextInvoice(last,date(),false);
}
function bankFile(store){return path.join(path.dirname(store.DATA_FILE||path.join(__dirname,'data','gcos-local.json')),'commercial-bank.json');}
function verifiedBank(store){try{const b=JSON.parse(fs.readFileSync(bankFile(store),'utf8'));return b.verified===true?b:null;}catch{return null;}}
function configureBank(store,body,user){
  if(body.verified!==true)fail('Confirmer le RIB professionnel actuel.');
  const holder=clean(body.holder,120),bank=clean(body.bank,120),iban=clean(body.iban,100).replace(/\s/g,'').toUpperCase(),bic=clean(body.bic,20).replace(/\s/g,'').toUpperCase();
  if(!holder||!bank||!/[A-Z]{2}\d{2}[A-Z0-9]{11,30}/.test(iban)||!/^([A-Z]{6}[A-Z0-9]{2})([A-Z0-9]{3})?$/.test(bic))fail('Coordonnées bancaires incomplètes ou invalides.');
  let remainder=0;for(const c of iban.slice(4)+iban.slice(0,4)){for(const n of (/[A-Z]/.test(c)?String(c.charCodeAt(0)-55):c))remainder=(remainder*10+Number(n))%97;}if(remainder!==1)fail('IBAN invalide.');
  const file=bankFile(store);fs.mkdirSync(path.dirname(file),{recursive:true});const tmp=file+'.'+crypto.randomUUID()+'.tmp';fs.writeFileSync(tmp,JSON.stringify({holder,bank,iban,bic,verified:true,verifiedBy:user.id,verifiedAt:new Date().toISOString()}),{mode:0o600});fs.renameSync(tmp,file);
}
function getQuote(store,id) {
  const q=records(store,'quotes').find(r=>r.id===id&&active(r));
  if(!q) fail('Devis introuvable.',404); 
  const c=records(store,'clients').find(r=>r.id===q.clientId&&active(r));
  const v=records(store,'vehicles').find(r=>r.id===q.vehicleId&&active(r)) || {};
  if(!c) fail('Fiche client introuvable.',409);
  return {q,c,v};
}
function snapshot(store,id,body,type) {
  const {q,c,v}=getQuote(store,id);
  if(records(store,'quotes').some(r=>r.id!==id&&r.number===q.number)) fail('Plusieurs devis partagent ce numéro : corriger avant émission.',409);
  const scope=clean(body.scope), reserves=clean(body.reserves), offered=clean(body.offered,600);
  if(!scope || !c.name || !c.address || !q.number) fail('Renseigner le périmètre client, le nom, l’adresse et le numéro du devis.');
  if(!reserves && type==='quote') fail('Renseigner les exclusions et réserves techniques.');
  if(body.publicChecked!==true) fail('Confirmer que le texte ne contient aucune donnée interne.');
  const total=cents(q.totalTtc);
  if(total<=0) fail('Le prix TTC du devis doit être positif.');
  const discount=cents(q.discountAmountTtc||0);
  const ht=Math.round(total/1.2), beforeHt=Math.round((total+discount)/1.2);
  const pro=q.customerType==='professionnel'||c.customerType==='professionnel'||c.proAccountActive===true;
  const data={type,quoteId:id,quoteNumber:q.number,number:type==='quote'?q.number:'BROUILLON',date:date(),name:c.name,address:c.address,email:c.email||'',siret:c.siret||c.siren||'',vat:c.vatNumber||c.vat||'',pro,vehicle:[v.brand,v.model,v.registration].filter(Boolean).join(' · ') || clean(q.quoteSubject||q.service,160),scope,reserves,offered,
    forfait:body.treatment===true?'Forfait cryo + traitement':'Forfait cryo',total,ht,vatAmount:total-ht,discount,beforeHt,validUntil:q.validUntil||'',deposit:cents(body.deposit===''||body.deposit==null?(q.depositTtc??q.totalTtc/2):body.deposit)};
  if(type==='quote'){
    if(!v.registration)fail('Immatriculation vérifiée requise pour un devis définitif.');
    if(data.deposit>data.total)fail('L’acompte ne peut excéder le TTC.');
    data.bank=verifiedBank(store);
    if(!data.bank)fail('Configurer et vérifier le RIB professionnel avant édition du devis.');
    const valid=new Date(date()+'T12:00:00Z');valid.setUTCDate(valid.getUTCDate()+30);
    data.validUntil=valid.toISOString().slice(0,10);
    if(body.annexes!==true) fail('Préparer les CGV en vigueur et le rapport d’inspection à annexer au devis.');
    return data;
  }
  if(!/accepté|signé|validé|terminé|livré|acquitté|facture à finaliser|facture à valider/i.test([q.status,q.workflowStatus].join(' ')) || body.approvedQuote!==true) fail('Confirmer le devis accepté et la prestation réalisée.');
  if(!actualDate(body.serviceDate)||body.serviceDate>data.date||!actualDate(body.dueDate)||body.dueDate<data.date) fail('Dates de prestation et échéance invalides.');
  const paid=cents(body.paid||0); if(paid>total) fail('Le règlement ne peut excéder le TTC.');
  const payment=clean(body.payment,600);if(paid&&!payment)fail('Préciser les règlements encaissés (dates, moyen, montants).');
  const penalty=clean(body.penalty,160); if(pro&&!penalty)fail('Renseigner les pénalités de retard applicables au client professionnel.');
  return {...data,paid,payment,serviceDate:body.serviceDate,dueDate:body.dueDate,penalty,order:clean(body.order,100),balance:total-paid};
}
// PDF 1.4, polices standard WinAnsi, texte sélectionnable, pagination réelle.
const cp1252 = {'€':128,'’':146,'‘':145,'“':147,'”':148,'–':150,'—':151,'…':133,'œ':156,'Œ':140,'Ÿ':159,'•':149};
function pdfStr(v){return '('+Array.from(String(v).replace(/\r?\n/g,' '),c=>{const code=cp1252[c]??(c.charCodeAt(0)<=255?c.charCodeAt(0):63);return '\\'+code.toString(8).padStart(3,'0')}).join('')+')';}
function wrap(v,size=90){return String(v||'').split(/\r?\n/).flatMap(p=>{const lines=[];let line='';for(const word of p.split(/\s+/)){for(const part of word.match(new RegExp('.{1,'+size+'}','g'))||[]){if(line&&line.length+part.length+1>size){lines.push(line);line='';}line+=(line?' ':'')+part;}}lines.push(line);return lines;});}
function pdf(d,draft=false){
  const pages=[];let ops=[],y=0;
  const blue='0.09 0.19 0.37',dark='0.08 0.12 0.15',green='0.46 0.68 0.21',gray='0.91 0.94 0.92',white='1 1 1';
  const rect=(x,top,w,h,color)=>ops.push(color+' rg '+x+' '+(842-top-h)+' '+w+' '+h+' re f');
  const txt=(x,top,v,size=10,bold=false,color=dark)=>ops.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+color+' rg 1 0 0 1 '+x+' '+(842-top)+' Tm '+pdfStr(v)+' Tj ET');
  function page(){if(ops.length)pages.push(ops);ops=[];rect(0,0,595,110,dark);rect(0,110,595,4,green);ops.push('q 210 0 0 56 41 766 cm /Logo Do Q');txt(370,34,d.type==='quote'?'DEVIS':'FACTURE',20,true,white);txt(370,54,draft?(d.type==='quote'?d.number+' · BROUILLON':'BROUILLON — NON ÉMIS'):d.number,12,true,white);txt(370,74,d.date,10,false,white);y=145;}
  function space(h){if(y+h>770)page();}
  function para(v,size=10,color=dark,x=46,width=79){for(const line of wrap(v,width)){space(16);txt(x,y,line,size,false,color);y+=15;}}
  function head(v){space(42);y+=5;rect(41,y-12,3,18,green);txt(51,y,v,13,true,blue);y+=22;}
  page();
  if(d.type==='invoice') {
    txt(43,y,'ÉMETTEUR',10,true,blue);txt(322,y,'CLIENT',10,true,blue);y+=20;
    const issuer=['GENTLECARE - GentleCarE','ZA Lantegia, chemin Lantegia','64990 Villefranque, France','contact@gentlecare.fr'];
    const client=[d.name,...wrap(d.address,42),d.email,d.siret?'SIRET / SIREN : '+d.siret:'',d.vat?'TVA client : '+d.vat:''].filter(Boolean).flatMap(v=>wrap(v,42));
    for(let i=0;i<Math.max(issuer.length,client.length);i++){space(18);if(issuer[i])txt(43,y,issuer[i],10,i===0);if(client[i])txt(322,y,client[i],10,i===0);y+=15;}y+=12;
  } else {head('Client');para(d.name);para(d.address);if(d.email)para(d.email);if(d.siret)para('SIRET / SIREN : '+d.siret);if(d.vat)para('TVA client : '+d.vat);}

  space(40);for(const line of wrap(d.vehicle,56)){space(20);txt(46,y,line,14,true,blue);y+=21;}
  if(d.type==='invoice'){para('Devis '+d.quoteNumber+' · Prestation réalisée le '+d.serviceDate);if(d.order)para('Bon de commande : '+d.order);}
  else{head('Inspection préalable');para('Contrôle visuel et constat photographique des zones concernées.');}
  if(d.type==='invoice'){space(38);rect(43,y-13,509,24,blue);txt(54,y+3,'DÉSIGNATION',10,true,white);y+=31;}
  head(d.forfait);para(d.scope);
  if(d.offered){head('Prestations offertes');para(d.offered+' — 0,00 EUR');}
  if(d.reserves){head('Réserves et exclusions');para(d.reserves);}
  if(d.type==='quote')para('Intervention partielle et ciblée ; ne constitue pas une restauration complète du véhicule.');
  space(124);rect(43,y-12,509,109,dark);rect(43,y-12,3,109,green);
  if(d.discount){txt(54,y+4,'Forfait TTC avant remise',10,false,white);txt(405,y+4,fmt(d.total+d.discount),10,false,white);txt(54,y+17,'Remise commerciale TTC',10,false,white);txt(405,y+17,'-'+fmt(d.discount),10,false,white);}
  txt(54,y+35,'Total HT',11,false,white);txt(405,y+35,fmt(d.ht),11,false,white);txt(54,y+52,'TVA 20 %',11,false,white);txt(405,y+52,fmt(d.vatAmount),11,false,white);txt(54,y+80,'TOTAL TTC',15,true,white);txt(395,y+80,fmt(d.total),17,true,white);y+=122;
  if(d.type==='quote'){para('Validité : '+d.validUntil+' · Planning à convenir.');if(d.deposit){para('Acompte prévu : '+fmt(d.deposit)+' · Solde TTC à la restitution : '+fmt(d.total-d.deposit));para('À réception de l’acompte, nous vous proposerons une date d’intervention. La réservation sera confirmée après accord sur cette date.');}if(d.bank){para('Titulaire : '+d.bank.holder+' · Banque : '+d.bank.bank);para('IBAN : '+d.bank.iban+' · BIC : '+d.bank.bic);para('Libellé virement : '+d.quoteNumber);}head('Bon pour accord — date et signature');para("Je reconnais avoir pris connaissance du devis, du rapport d'inspection préalable ainsi que des conditions générales de vente de la SARL GentleCarE, annexées au présent devis, et les accepte.");space(68);y+=60;}
  else{head('Règlement');para('1 forfait de prestation de services · prix unitaire HT avant remise : '+fmt(d.beforeHt));para('Échéance : '+d.dueDate+' · Escompte pour paiement anticipé : néant.');if(d.penalty)para('Pénalités de retard : '+d.penalty);if(d.pro)para('Indemnité forfaitaire pour frais de recouvrement : 40 EUR.');if(d.payment)para(d.payment);para('Total encaissé : '+fmt(d.paid));space(42);rect(43,y-10,509,36,d.balance===0?gray:blue);txt(54,y+12,d.balance===0?'FACTURE ACQUITTÉE':'RESTE À PAYER',14,true,d.balance===0?blue:white);txt(395,y+12,fmt(d.balance),14,true,d.balance===0?blue:white);}
  pages.push(ops);
  const objs=[null,'<< /Type /Catalog /Pages 2 0 R >>',null,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const stream=(bytes,extra='')=>Buffer.concat([Buffer.from('<< /Length '+bytes.length+' '+extra+' >>\nstream\n'),bytes,Buffer.from('\nendstream')]);
  objs.push(stream(logo,'/Type /XObject /Subtype /Image /Width 460 /Height 123 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode'));
  const kids=[];
  pages.forEach((p,i)=>{ops=p;rect(42,790,511,1,green);COMPANY.forEach((line,j)=>txt(42,802+j*10,line,7));txt(495,832,(i+1)+' / '+pages.length,8);const idx=objs.length; kids.push(idx+' 0 R');objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Logo 5 0 R >> >> /Contents '+(idx+1)+' 0 R >>',stream(Buffer.from(p.join('\n'),'ascii')));});
  objs[2]='<< /Type /Pages /Count '+kids.length+' /Kids ['+kids.join(' ')+'] >>';
  const out=[Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n','latin1')], offsets=[0]; let length=out[0].length;
  for(let i=1;i<objs.length;i++){offsets.push(length);const b=Buffer.concat([Buffer.from(i+' 0 obj\n'),Buffer.isBuffer(objs[i])?objs[i]:Buffer.from(objs[i]),Buffer.from('\nendobj\n')]);out.push(b);length+=b.length;}
  out.push(Buffer.from('xref\n0 '+objs.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+objs.length+' /Root 1 0 R >>\nstartxref\n'+length+'\n%%EOF\n'));return Buffer.concat(out);
}
function existing(store,id,type){return records(store,'documents').find(d=>d.quoteId===id&&(type==='invoice'?issuedInvoice(d):managed(d)&&d.commercialType==='quote'));}
function issue(store,id,body,type,user) {
  const old=existing(store,id,type);if(old)return old;
  const d=snapshot(store,id,body,type);
  if(body.previewToken!==fingerprint(d)) fail('Dossier modifié depuis l’aperçu : régénérer le PDF.',409);
  if(type==='invoice')d.number=invoiceNext(store);
  else if(records(store,'documents').some(r=>managed(r)&&r.commercialType==='quote'&&r.number===d.number)) fail('Numéro de devis déjà utilisé.',409);
  const bytes=pdf(d), sha=crypto.createHash('sha256').update(bytes).digest('hex');
  // Numéro, contenu et fichier sont conservés dans le même enregistrement atomique local.
  const key=crypto.randomUUID(), url='/api/commercial/pdf/'+key;
  const record={title:(type==='invoice'?'Facture ':'Devis ')+d.number,category:type==='invoice'?'Facture':'Devis',commercialType:type,commercialIssued:true,commercialKey:key,number:d.number,quoteId:id,clientId:getQuote(store,id).q.clientId,vehicleId:getQuote(store,id).q.vehicleId,issueDate:d.date,status:type==='invoice'?(d.balance?'Émise':'Acquittée'):'Émis',url,pdfUrl:url,commercialPdf:bytes.toString('base64'),commercialSha256:sha,commercialSnapshot:d,createdBy:user.id,totalHt:d.ht/100,vatAmount:d.vatAmount/100,totalTtc:d.total/100,amountTtc:d.total/100,...(type==='invoice'?{invoiceNumber:d.number,invoiceDate:d.date,paidTtc:d.paid/100,balanceTtc:d.balance/100}: {})};
  const draft=type==='invoice'&&records(store,'documents').find(r=>r.quoteId===id&&/^facture$/i.test(r.category||'')&&/brouillon/i.test(r.status||'')&&!invNo(r)&&!r.url);
  // Ne pas réémettre une facture historique ; réutiliser seulement un brouillon non numéroté.
  const result=draft?store.update('documents',draft.id,record):store.create('documents',record);
  return result;
}
function fingerprint(d){return crypto.createHash('sha256').update(JSON.stringify(d)).digest('hex');}
function importPdf(store,body,user){
  if(body.confirm!==true)fail('Confirmer qu’il s’agit du PDF original déjà établi.');
  const client=records(store,'clients').find(c=>c.id===body.clientId&&active(c));
  if(!client)fail('Sélectionner un client existant.');
  const type=body.type==='invoice'?'invoice':body.type==='quote'?'quote':fail('Type de document inconnu.');
  const number=clean(body.number,80).toUpperCase();
  if(!/^[A-Z0-9][A-Z0-9 ./_-]{1,79}$/.test(number)||!actualDate(body.date)||body.date>date())fail('Référence ou date invalide.');
  if(type==='invoice'&&!invoicePattern.test(number))fail('La facture doit conserver sa référence FAC d’origine.');
  const total=cents(body.total);
  const bytes=Buffer.from(clean(body.pdf,9000000),'base64');
  if(bytes.length<100||bytes.length>6500000||bytes.subarray(0,5).toString()!=='%PDF-')fail('PDF original requis, 6,5 Mo maximum.');
  const sha=crypto.createHash('sha256').update(bytes).digest('hex');
  const docs=records(store,'documents');
  const dup=docs.find(d=>d.commercialSha256===sha);
  if(dup){if(dup.clientId!==client.id)fail('Ce PDF est déjà associé à un autre client.',409);return dup;}
  const existingDoc=docs.find(d=>String(d.category||'').toLowerCase()===(type==='invoice'?'facture':'devis')&&numberKey(d.invoiceNumber||d.number)===numberKey(number));
  if(existingDoc&&(existingDoc.clientId!==client.id||existingDoc.url||existingDoc.pdfUrl||managed(existingDoc)))fail('Cette référence existe déjà : contrôler la fiche avant import.',409);
  const candidates=records(store,'quotes').filter(q=>q.number&&numberKey(q.number)===numberKey(type==='quote'?number:body.quoteNumber));
  if(candidates.length>1||candidates.some(q=>q.clientId!==client.id))fail('Référence de devis ambiguë ou liée à un autre client.',409);
  const q=candidates[0];
  const selectedVehicle=body.vehicleId&&records(store,'vehicles').find(v=>active(v)&&v.id===body.vehicleId&&v.clientId===client.id);
  if(body.vehicleId&&!selectedVehicle||selectedVehicle&&q?.vehicleId&&q.vehicleId!==selectedVehicle.id||selectedVehicle&&existingDoc?.vehicleId&&existingDoc.vehicleId!==selectedVehicle.id)fail('Véhicule incohérent.',409);
  if(type==='invoice'&&q&&existing(store,q.id,'invoice')&&existing(store,q.id,'invoice').id!==existingDoc?.id)fail('Une facture est déjà liée à ce devis.',409);
  const key=crypto.randomUUID(),folder=path.join(path.dirname(store.DATA_FILE||path.join(__dirname,'data','gcos-local.json')),'commercial-pdf');
  fs.mkdirSync(folder,{recursive:true});
  const file=path.join(folder,key+'.pdf');fs.writeFileSync(file,bytes,{flag:'wx'});
  const url='/api/commercial/pdf/'+key;
  const record={title:(type==='invoice'?'Facture ':'Devis ')+number,category:type==='invoice'?'Facture':'Devis',commercialType:type,commercialIssued:true,commercialImported:true,commercialKey:key,commercialArchive:true,commercialSha256:sha,number,clientId:client.id,quoteId:q?.id||existingDoc?.quoteId||'',vehicleId:q?.vehicleId||existingDoc?.vehicleId||selectedVehicle?.id||'',issueDate:body.date,status:type==='invoice'?(body.paid===true?'Acquittée':'Émise · archive'):'Importé · original',url,pdfUrl:url,totalTtc:total/100,amountTtc:total/100,createdBy:user.id,...(type==='invoice'?{invoiceNumber:number,invoiceDate:body.date}:{})};
  try{return existingDoc?store.update('documents',existingDoc.id,record):store.create('documents',record);}catch(e){try{fs.unlinkSync(file)}catch{}throw e;}
}
// Historic archives: no issuance, no automatic creation of client records or numbering.
function batchDirectory(store) {
  const clients=records(store,'clients').filter(active);
  return {clients:clients.map(c=>({id:c.id,name:c.name,vehicles:records(store,'vehicles').filter(v=>active(v)&&v.clientId===c.id).map(v=>({id:v.id,brand:v.brand,model:v.model,registration:v.registration}))}))};
}
function batchImport(store,body,user){
  if(body.confirm!==true)fail('Confirmer le rattachement au bon dossier.');
  const client=records(store,'clients').find(c=>active(c)&&c.id===body.clientId);
  if(!client)fail('Sélectionner un client existant.');
  const vehicle=body.vehicleId?records(store,'vehicles').find(v=>active(v)&&v.clientId===client.id&&v.id===body.vehicleId):null;
  if(body.vehicleId&&!vehicle)fail('Véhicule non rattaché à ce client.');
  const title=clean(body.title,180), kind=clean(body.kind,30), mime=clean(body.mime,30);
  if(!title||!['quote','invoice','report','draft','photo'].includes(kind))fail('Document inconnu.');
  const encoded=body.data;if(typeof encoded!=='string'||encoded.length>26000000||! /^[A-Za-z0-9+/]+={0,2}$/.test(encoded))fail('Fichier invalide.');
  const bytes=Buffer.from(encoded,'base64'),sha=crypto.createHash('sha256').update(bytes).digest('hex');
  if(bytes.length<50||bytes.length>19000000||bytes.toString('base64')!==encoded||sha!==body.sha256)fail('Empreinte de fichier invalide.');
  if(kind==='photo'){
    const valid=mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216||mime==='image/png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||mime==='image/webp'&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP';
    if(!vehicle||!valid||bytes.length>12000000)fail('Photo valide et véhicule requis.');
    const existing=records(store,'photos').find(p=>p.archiveSha256===sha||p.captureImage==='data:'+mime+';base64,'+encoded);
    if(existing){if(existing.clientId!==client.id||existing.vehicleId!==vehicle.id)fail('Photo déjà rattachée à un autre dossier.',409);return {already:true,title};}
    const phase=['Avant','Pendant','Après'].includes(body.phase)?body.phase:'Historique';
    store.create('photos',{clientId:client.id,vehicleId:vehicle.id,title,category:'atelier-capture',captureImage:'data:'+mime+';base64,'+encoded,phase,notes:clean(body.note,400),archiveSha256:sha,source:'Import archives GentleCarE',createdBy:user.id});
    return {title};
  }
  if(mime!=='application/pdf'||bytes.subarray(0,5).toString()!=='%PDF-')fail('PDF original requis.');
  const previous=records(store,'documents').find(d=>d.commercialSha256===sha);
  if(previous){if(previous.clientId!==client.id||vehicle&&previous.vehicleId&&previous.vehicleId!==vehicle.id)fail('PDF déjà rattaché à un autre dossier.',409);return {already:true,title};}
  if(kind==='invoice'){
    const d=importPdf(store,{clientId:client.id,vehicleId:vehicle?.id,type:'invoice',number:body.number,date:body.date,total:body.total,quoteNumber:body.quoteNumber,paid:body.paid===true,pdf:encoded,confirm:true},user);
    return {title,number:d.number};
  }
  const number=clean(body.number,80).toUpperCase(), category=kind==='quote'?'Devis':kind==='report'?'Rapport':'Document';
  if(number&&!/^[A-Z0-9][A-Z0-9 ./_-]{1,79}$/.test(number))fail('Référence invalide.');
  if(!actualDate(body.date)||body.date>date())fail('Date d’archive invalide.');
  let quoteId='';
  if(kind==='quote'&&number){
    const same=records(store,'documents').filter(d=>d.category==='Devis'&&numberKey(d.number)===numberKey(number));
    if(same.some(d=>d.clientId!==client.id))fail('Référence déjà utilisée pour un autre client.',409);
    const qs=records(store,'quotes').filter(q=>numberKey(q.number)===numberKey(number));
    if(qs.some(q=>q.clientId!==client.id||vehicle&&q.vehicleId&&q.vehicleId!==vehicle.id))fail('Devis déjà rattaché à un autre dossier.',409);
    if(qs.length===1&&!same.length&&!body.provisional)quoteId=qs[0].id;
  }
  const key=crypto.randomUUID(),folder=path.join(path.dirname(store.DATA_FILE||path.join(__dirname,'data','gcos-local.json')),'commercial-pdf');
  fs.mkdirSync(folder,{recursive:true});const file=path.join(folder,key+'.pdf');fs.writeFileSync(file,bytes,{flag:'wx'});
  const url='/api/commercial/pdf/'+key;
  const status=kind==='quote'?'Archive · '+(body.provisional?'référence provisoire':number?'original':'sans numéro') : kind==='report'?'Rapport archivé':'Maquette · non émise';
  const record={title,category,commercialType:kind,commercialIssued:true,commercialImported:true,commercialKey:key,commercialArchive:true,commercialSha256:sha,number,clientId:client.id,vehicleId:vehicle?.id||'',quoteId,issueDate:body.date,status,url,pdfUrl:url,createdBy:user.id};
  if(body.total!==null&&body.total!==undefined)record.totalTtc=cents(body.total)/100;
  try{store.create('documents',record);}catch(e){try{fs.unlinkSync(file)}catch{}throw e;}return {title,number};
}

function clientHistory(store){
  const quotes=records(store,'quotes'), docs=records(store,'documents'), vehicles=records(store,'vehicles');
  const history=Object.create(null);
  const vehicleLabel=id=>{const v=vehicles.find(r=>r.id===id)||{};return [v.brand,v.model,v.registration].filter(Boolean).join(' · ');};
  const add=(clientId,item)=>{if(!clientId)return;(history[clientId] ||= []).push(item);};
  const safeUrl=v=>typeof v==='string'&&/^\/(?:api\/commercial\/pdf\/|generated\/)/.test(v)?v:'';
  for(const q of quotes){
    if(q.deletedAt&&!docs.some(d=>d.quoteId===q.id&&managed(d)))continue;
    const final=docs.find(d=>d.quoteId===q.id&&(/^devis$/i.test(d.category||''))&&(managed(d)||safeUrl(d.pdfUrl||d.url)));
    add(q.clientId||vehicles.find(v=>v.id===q.vehicleId)?.clientId,{type:'Devis',number:q.number||'Sans numéro',status:final?.status||q.status||'Brouillon',date:final?.issueDate||q.createdAt?.slice(0,10)||'',total:final?.totalTtc??q.totalTtc,vehicle:vehicleLabel(q.vehicleId),url:safeUrl(final?.pdfUrl||final?.url),quoteId:q.id});
  }
  for(const d of docs){
     const isInvoice=/^facture$/i.test(d.category||''),isQuote=/^devis$/i.test(d.category||'');
     const extra=d.commercialImported&&['Rapport','Document'].includes(d.category);if(!isQuote&&!isInvoice&&!extra)continue;
     const q=quotes.find(q=>q.id===d.quoteId);
     if(isQuote&&q)continue;
     add(d.clientId||q?.clientId||vehicles.find(v=>v.id===(d.vehicleId||q?.vehicleId))?.clientId,{type:isInvoice?'Facture':isQuote?'Devis':d.category,number:d.invoiceNumber||d.number||d.title||'À préparer',status:d.status||'Brouillon',date:d.issueDate||d.invoiceDate||d.createdAt?.slice(0,10)||'',total:d.totalTtc??d.amountTtc??q?.totalTtc,vehicle:vehicleLabel(d.vehicleId||q?.vehicleId),url:safeUrl(d.pdfUrl||d.url),quoteId:d.quoteId||''});
  }
  for(const items of Object.values(history))items.sort((a,b)=>String(b.date).localeCompare(String(a.date))||a.type.localeCompare(b.type));
  return history;
}
function injectDirectory(content){
  if(!content.includes('clients-vehicules')||!/(heading\.textContent\s*=\s*name[^\r\n]*;)/.test(content))return content;
  const script=fs.readFileSync(path.join(__dirname,'commercial-directory.js'),'utf8');
  return content.replace('<head>','<head><script>'+script+'</script>')
    .replace(/(heading\.textContent\s*=\s*name[^\r\n]*;)/g,'$1\n      if (typeof client !== "undefined" && client.id) queueMicrotask(() => window.mavikCommercialHistory(heading,client.id));');
}
function publicRecord(d){return {number:d.number||d.invoiceNumber,title:d.title,status:d.status,url:d.pdfUrl||d.url,date:d.issueDate||d.invoiceDate};}
function installGuards(store){
  if(store.__commercialGuards)return;store.__commercialGuards=true;
  const update=store.update.bind(store),remove=store.remove.bind(store);
  store.update=(collection,id,input)=>{const prev=['documents','quotes'].includes(collection)?records(store,collection).find(d=>d.id===id):null;if(collection==='documents'&&(managed(prev)||prev?.commercialSeries))fail('Document commercial définitif : modification interdite.',409);if(collection==='documents'&&issuedInvoice(prev||{})&&(Object.hasOwn(input,'number')&&numberKey(input.number)!==invNo(prev)||Object.hasOwn(input,'invoiceNumber')&&numberKey(input.invoiceNumber)!==invNo(prev)))fail('Numéro de facture historique immuable.',409);if(collection==='quotes'&&Object.hasOwn(input,'number')&&input.number!==prev?.number&&existing(store,id,'quote'))fail('Numéro du devis déjà émis : modification interdite.',409);return update(collection,id,input);};
  store.remove=(collection,id)=>{const prev=['documents','quotes'].includes(collection)?records(store,collection).find(d=>d.id===id):null;if(collection==='documents'&&(managed(prev)||prev?.commercialSeries||issuedInvoice(prev||{})))fail('Document émis : suppression interdite.',409);if(collection==='quotes'&&(existing(store,id,'quote')||existing(store,id,'invoice')))fail('Devis lié à un document émis : suppression interdite.',409);return remove(collection,id);};
}
async function handle(req,res,url,user,{store,json,html,binary,readBody,bootstrap=''}){
  if(url.pathname!=='/documents-commercial'&&!url.pathname.startsWith('/api/commercial/'))return false;
  if(!['admin','associate'].includes(user.role)){json(res,403,{error:'Accès réservé à la direction.'});return true;}
  installGuards(store);
  if(req.method==='GET'&&url.pathname==='/documents-commercial'){html(res,200,fs.readFileSync(path.join(__dirname,'commercial-documents.html'),'utf8').replace('<head>','<head>'+bootstrap));return true;}
  if(req.method==='GET'&&url.pathname==='/api/commercial/batch-directory'){json(res,200,batchDirectory(store));return true;}
  if(req.method==='POST'&&url.pathname==='/api/commercial/batch-backup'){
    const body=await readBody(req);if(body.confirm!==true||!store.DATA_FILE)fail('Sauvegarde préalable requise.');
    const backupDir=path.join(path.dirname(store.DATA_FILE),'commercial-import-backups');
    fs.mkdirSync(backupDir,{recursive:true});
    const bytes=fs.readFileSync(store.DATA_FILE),copy=path.join(backupDir,new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID()+'.json');
    fs.writeFileSync(copy,bytes,{flag:'wx'});
    if(!fs.readFileSync(copy).equals(bytes))fail('Sauvegarde non vérifiée. Import annulé.',503);
    json(res,201,{ok:true});return true;
  }
  if(req.method==='POST'&&url.pathname==='/api/commercial/batch-import'){json(res,201,batchImport(store,await readBody(req),user));return true;}
  if(req.method==='GET'&&url.pathname==='/api/commercial/client-history'){json(res,200,{byClient:clientHistory(store)});return true;}
  if(req.method==='GET'&&url.pathname==='/api/commercial/overview'){
    const cfg=settings(store);let next=null,error='',last='';try{last=maxInvoice(store);next=invoiceNext(store)}catch(e){error=e.message;}
    const docs=records(store,'documents');
    const filter=url.searchParams.get('client');
    const quotes=records(store,'quotes').filter(q=>active(q)&&(!filter||q.clientId===filter)).map(q=>{const c=records(store,'clients').find(c=>c.id===q.clientId)||{};const v=records(store,'vehicles').find(v=>v.id===q.vehicleId)||{};return {id:q.id,number:q.number,name:c.name,vehicle:[v.brand,v.model,v.registration].filter(Boolean).join(' '),total:q.totalTtc,status:q.status,scope:existing(store,q.id,'quote')?.commercialSnapshot?.scope||q.scope||'',reserves:existing(store,q.id,'quote')?.commercialSnapshot?.reserves||'',offered:existing(store,q.id,'quote')?.commercialSnapshot?.offered||'',treatment:existing(store,q.id,'quote')?.commercialSnapshot?.forfait==='Forfait cryo + traitement',quote:existing(store,q.id,'quote')?publicRecord(existing(store,q.id,'quote')):null,invoice:existing(store,q.id,'invoice')?publicRecord(existing(store,q.id,'invoice')):null};});
    json(res,200,{quotes,clients:records(store,'clients').filter(c=>active(c)&&(!filter||c.id===filter)).map(c=>({id:c.id,name:c.name})),next,configured:!!cfg,error,last,bankConfigured:!!verifiedBank(store),documents:docs.filter(d=>(managed(d)||issuedInvoice(d))&&(!filter||d.clientId===filter)).map(publicRecord)});return true;
  }
  if(req.method==='POST'&&url.pathname==='/api/commercial/bank'){configureBank(store,await readBody(req),user);json(res,200,{ok:true});return true;}
  if(req.method==='POST'&&url.pathname==='/api/commercial/import'){json(res,201,publicRecord(importPdf(store,await readBody(req),user)));return true;}
  if(req.method==='POST'&&url.pathname==='/api/commercial/series'){initialize(store,await readBody(req),user);json(res,201,{ok:true,next:invoiceNext(store)});return true;}
  const download=url.pathname.match(/^\/api\/commercial\/pdf\/([a-f0-9-]+)$/);
  if(req.method==='GET'&&download){const d=records(store,'documents').find(r=>managed(r)&&r.commercialKey===download[1]);if(!d)fail('PDF introuvable.',404);const bytes=d.commercialArchive?fs.readFileSync(path.join(path.dirname(store.DATA_FILE||path.join(__dirname,'data','gcos-local.json')),'commercial-pdf',d.commercialKey+'.pdf')):Buffer.from(d.commercialPdf,'base64');if(crypto.createHash('sha256').update(bytes).digest('hex')!==d.commercialSha256)fail('Archive PDF altérée.',409);binary(res,200,bytes,'application/pdf',{'Content-Disposition':'inline; filename="'+(d.number||d.title||'document').replace(/[^A-Z0-9-]/gi,'').slice(0,100)+'.pdf"','Cache-Control':'no-store'});return true;}
  const route=url.pathname.match(/^\/api\/commercial\/(quote|invoice)\/(preview|issue)\/([^/]+)$/);
  if(req.method==='POST'&&route){const body=await readBody(req),id=decodeURIComponent(route[3]);if(route[2]==='preview'){const d=snapshot(store,id,body,route[1]);binary(res,200,pdf(d,true),'application/pdf',{'Cache-Control':'no-store','X-Commercial-Preview':fingerprint(d)});}else{if(body.confirm!==true)fail('Validation explicite requise.');json(res,201,publicRecord(issue(store,id,body,route[1],user)));}return true;}
  json(res,404,{error:'Route inconnue.'});return true;
}
module.exports={batchImport,batchDirectory,handle,installGuards,pdf,nextInvoice,initialize,invoiceNext,issue,snapshot,fingerprint,clientHistory,injectDirectory,importPdf,configureBank};
