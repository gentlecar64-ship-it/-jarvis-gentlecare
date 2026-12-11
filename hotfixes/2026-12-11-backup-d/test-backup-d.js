'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {createBackupD}=require('./backup-d');
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'mavik-backup-test-'));
 try{
 const server=path.join(root,'server'),drive=path.join(root,'D'),business=path.join(drive,'GentleCarE');
 const data=path.join(server,'data'),photos=path.join(business,'Photos','atelier'),native=path.join(business,'Photos','devis'),gen=path.join(server,'public','generated','quotes'),pdfs=path.join(data,'commercial-pdf');
 for(const dir of [data,photos,native,gen,pdfs])fs.mkdirSync(dir,{recursive:true});
 const jpg=Buffer.from('synthetic photo bytes'),hash=crypto.createHash('sha256').update(jpg).digest('hex'),pdf=Buffer.from('%PDF-1.4 synthetic bytes'),pdfHash=crypto.createHash('sha256').update(pdf).digest('hex');
 fs.writeFileSync(path.join(photos,hash+'.jpg'),jpg);fs.writeFileSync(path.join(native,'abc.jpeg'),jpg);fs.writeFileSync(path.join(gen,'devis.pdf'),pdf);fs.writeFileSync(path.join(pdfs,'id.pdf'),pdf);
 fs.writeFileSync(path.join(data,'gcos-local.json'),JSON.stringify({photos:[{captureImage:'mavik-photo:v1:image/jpeg:'+hash}],documents:[{commercialArchive:true,commercialKey:'id',commercialSha256:pdfHash},{url:'/generated/quotes/devis.pdf'}]}));fs.writeFileSync(path.join(data,'devis-native.json'),JSON.stringify({quotes:{one:{photos:[{data:'/api/devis-native/quote/one/photo/xyz/file/abc.jpeg'}]}}}));
 const manager=createBackupD({serverRoot:server,driveRoot:drive,businessRoot:business});let r=await manager.testableRun();assert.equal(r.done,true);assert.equal(r.files,6);assert.deepEqual(r.missing,[]);
 assert.equal(fs.readFileSync(path.join(r.path,'photos','atelier-D',hash+'.jpg')).toString(),jpg.toString());assert.equal(fs.readFileSync(path.join(r.path,'documents','pdf-originaux','id.pdf')).toString(),pdf.toString());assert.ok(fs.existsSync(path.join(pdfs,'id.pdf')));
 let r2=await manager.testableRun();assert.notEqual(r.path,r2.path);assert.ok(fs.existsSync(r.path));
 assert.ok(createBackupD({serverRoot:server,driveRoot:drive,businessRoot:business}).status().last);
 fs.unlinkSync(path.join(native,'abc.jpeg'));r=await manager.testableRun();assert.equal(r.done,true);assert.equal(r.missing.length,1);
 const absent=createBackupD({serverRoot:server,driveRoot:path.join(root,'absent')});assert.equal(absent.status().available,false);assert.throws(()=>absent.start(),/D: indisponible/);
 console.log('OK: copie D, photos natives et atelier, PDF, base, empreintes, références manquantes, nouvelle sauvegarde distincte et disque absent.');
 }finally{fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
