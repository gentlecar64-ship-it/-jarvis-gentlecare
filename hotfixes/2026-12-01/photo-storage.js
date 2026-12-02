'use strict';

// Stand-alone store adapter. The internal reference is never exposed by the API.
function installPhotoStorage(store, root) {
  const fs = require('node:fs');
  const path = require('node:path');
  const crypto = require('node:crypto');
  if (!path.isAbsolute(root)) throw new Error('Photo storage requires an absolute path');
  const fields = {photos:['captureImage','url','photoUrl','image','imageData','dataUrl'],vehicles:['photoUrl'],observations:['photoUrl']};
  const raw = {list:store.list.bind(store),create:store.create.bind(store),update:store.update.bind(store)};
  const refPrefix='mavik-photo:v1:';
  const media = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/heic':'heic','image/heif':'heif','image/bmp':'bmp','image/tiff':'tiff','image/avif':'avif','audio/webm':'webm','audio/mp4':'m4a'};
  const hash = data => crypto.createHash('sha256').update(data).digest('hex');
  const fail = (message,cause) => Object.assign(new Error(message), {status:503,cause});
  const prepare = () => {
    try {
      if(!fs.statSync(path.parse(root).root).isDirectory()) throw new Error('Root unavailable');
      fs.mkdirSync(root,{recursive:true});
      if(!fs.statSync(root).isDirectory()) throw new Error('Not a directory');
    } catch(e) {throw fail('Stockage des photos indisponible sur D:. Vérifiez le disque et les droits d’accès. Aucune photo n’a été enregistrée sur C:.',e);}
  };
  const filename = (mime,digest) => path.join(root,digest+'.'+media[mime]);
  const decode = (mime,b64) => {
    if (!media[mime] || typeof b64!=='string' || b64.length>30_000_000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw Object.assign(new Error('Photo ou enregistrement invalide, format non pris en charge.'),{status:422});
    const bytes=Buffer.from(b64,'base64');
    if (!bytes.length || bytes.toString('base64').replace(/=+$/,'')!==b64.replace(/=+$/,'')) throw Object.assign(new Error('Fichier média base64 invalide.'),{status:422});
    return bytes;
  };
  function readVerified(mime,digest) {
    try {
      const p=filename(mime,digest);
      if (!fs.lstatSync(p).isFile()) throw new Error('Not a regular file');
      const bytes=fs.readFileSync(p);
      if (hash(bytes)!==digest) throw new Error('SHA256 mismatch');
      return bytes;
    } catch(e) { throw fail('Photo inaccessible ou altérée sur D:. Vérifiez le disque et les sauvegardes. Aucun fichier n’a été remplacé.',e); }
  }
  function saveBytes(mime,bytes) {
    prepare();
    const digest=hash(bytes), p=filename(mime,digest);
    if (!fs.existsSync(p)) {
      const tmp=p+'.'+crypto.randomUUID()+'.tmp';
      try {
        const fd=fs.openSync(tmp,'wx',0o600);
        try {fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);} finally {fs.closeSync(fd);}
        if (hash(fs.readFileSync(tmp))!==digest) throw new Error('Write verification failed');
        fs.renameSync(tmp,p);
      } catch(e) {throw fail('Écriture de la photo impossible sur D:. Vérifiez l’espace disponible et les droits. Réessayez sans supprimer la photo de l’iPhone.',e);}
      finally {try {fs.unlinkSync(tmp);} catch(e) {if(e.code!=='ENOENT') console.warn('[MAVIK photos] temporary file:',e.code);}}
    }
    readVerified(mime,digest);
    return refPrefix+mime+':'+digest;
  }
  function parseRef(value) {
    if(typeof value!=='string'||!value.startsWith(refPrefix)) return null;
    const match=/^mavik-photo:v1:([a-z]+\/[a-z0-9]+):([a-f0-9]{64})$/.exec(value);
    if(!match||!media[match[1]]) throw fail('Référence de photo invalide.');
    return {mime:match[1],digest:match[2]};
  }
  function externalize(collection,input) {
    const out={...input};
    for (const field of fields[collection]||[]) {
      const value=out[field];
      if (typeof value!=='string') continue;
      if (value.startsWith(refPrefix)) throw Object.assign(new Error('Référence interne de photo interdite en entrée.'),{status:400});
      if (!/^data:image\//i.test(value)) continue;
      const match=/^data:(image\/[a-z0-9]+);base64,([A-Za-z0-9+/]+=*)$/i.exec(value);
      if (!match) throw Object.assign(new Error('Format de photo non pris en charge.'),{status:422});
      out[field]=saveBytes(match[1].toLowerCase(),decode(match[1].toLowerCase(),match[2]));
    }
    if (collection==='photos' && out.remarkAudio && typeof out.remarkAudio==='object' && typeof out.remarkAudio.data==='string' && out.remarkAudio.data) {
      const {data,format}=out.remarkAudio;
      if (data.startsWith(refPrefix)) throw Object.assign(new Error('Référence interne interdite.'),{status:400});
      if (!['webm','mp4'].includes(format)) throw Object.assign(new Error('Format audio non pris en charge.'),{status:422});
      const mime='audio/'+format;
      out.remarkAudio={...out.remarkAudio,data:saveBytes(mime,decode(mime,data))};
    }
    return out;
  }
  function hydrate(collection,record) {
    if (!record || !fields[collection]) return record;
    const result={...record};
    for(const field of fields[collection]) {
      const ref=parseRef(result[field]);
      if(ref) result[field]='data:'+ref.mime+';base64,'+readVerified(ref.mime,ref.digest).toString('base64');
    }
    if (collection==='photos'&&result.remarkAudio?.data) {
      const ref=parseRef(result.remarkAudio.data);
      if(ref) result.remarkAudio={...result.remarkAudio,data:readVerified(ref.mime,ref.digest).toString('base64')};
    }
    return result;
  }
  store.list = collection => {const rows=raw.list(collection);return fields[collection]?rows.map(r=>hydrate(collection,r)):rows;};
  store.create = (collection,input) => hydrate(collection,raw.create(collection,fields[collection]?externalize(collection,input):input));
  store.update = (collection,id,input) => hydrate(collection,raw.update(collection,id,fields[collection]?externalize(collection,input):input));
  // Migrate only fields with actual embedded media, never URLs, existing references or unrelated records.
  // A verified backup of the database on D: is required before changing legacy records.
  const migration={running:false,done:false,migrated:0,bytesMoved:0,error:null,backup:null};
  async function migrateLegacy() {
    if(migration.running) return {...migration};
    migration.running=true; migration.done=false; migration.error=null;
    function legacyFields(collection,row) {
      const patch={};
      for(const k of fields[collection]) if(typeof row[k]==='string'&&/^data:image\//i.test(row[k])) patch[k]=row[k];
      if(collection==='photos'&&typeof row.remarkAudio?.data==='string'&&row.remarkAudio.data&&!row.remarkAudio.data.startsWith(refPrefix)) patch.remarkAudio=row.remarkAudio;
      return patch;
    }
    try {
      prepare();
      const candidates=[];
      for(const collection of Object.keys(fields)) for(const row of raw.list(collection)) {
        if(Object.keys(legacyFields(collection,row)).length) candidates.push({collection,id:row.id});
      }
      if(candidates.length) {
        if(!store.DATA_FILE||!fs.statSync(store.DATA_FILE).isFile()) throw new Error('Sauvegarde de la base locale impossible : migration non lancée.');
        const bytes=fs.readFileSync(store.DATA_FILE), digest=hash(bytes);
        const backups=path.join(root,'migration-backups'); fs.mkdirSync(backups,{recursive:true});
        const copy=path.join(backups,'gcos-local-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID()+'.json');
        const fd=fs.openSync(copy,'wx',0o600); try {fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
        if(hash(fs.readFileSync(copy))!==digest) throw new Error('Sauvegarde non conforme : migration annulée.');
        migration.backup=copy;
      }
      for(const {collection,id} of candidates) {
        // Yield to the existing PC/iPhone requests, then re-read the current record to avoid stale writes.
        await new Promise(resolve=>setImmediate(resolve));
        const current=raw.list(collection).find(r=>r.id===id);
        if(!current) continue;
        const patch=legacyFields(collection,current);
        if(!Object.keys(patch).length) continue;
        const converted=externalize(collection,patch);
        // Only after every asset of this row has been written and verified.
        raw.update(collection,id,converted);
        migration.migrated++;
        migration.bytesMoved+=Buffer.byteLength(JSON.stringify(patch))-Buffer.byteLength(JSON.stringify(converted));
      }
      migration.done=true;
    }catch(e){migration.error=e.message;}
    finally{migration.running=false;}
    return {...migration};
  }
  function status(){let available=true,error=null;try{prepare();}catch(e){available=false;error=e.message;}return {root,available,error,migration:{...migration}};}
  return {status,migrateLegacy};
}
module.exports={installPhotoStorage};
