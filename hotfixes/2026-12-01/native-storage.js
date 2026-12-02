  // New native-devis photos are stored on D:; old URL identifiers remain unchanged.
  const legacyPhotoDir = path.join(dataDir, 'devis-photos');
  const photoDir = options.photoDir || (process.platform === 'win32' ? 'D:\\GentleCarE\\Photos\\devis' : legacyPhotoDir);
  const photoHash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  function ensurePhotoDir() {
    try {
      if(!path.isAbsolute(photoDir)||!fs.statSync(path.parse(photoDir).root).isDirectory()) throw new Error('D: absent');
      fs.mkdirSync(photoDir,{recursive:true});
    } catch(e) {throw Object.assign(new Error('Le stockage des photos des devis sur D: est indisponible.'),{status:503,cause:e});}
  }
  function writeNativePhoto(file,bytes) {
    ensurePhotoDir();
    const dest=path.join(photoDir,file), digest=photoHash(bytes);
    if(!fs.existsSync(dest)) {
      const tmp=dest+'.'+crypto.randomUUID()+'.tmp';
      try {
        const fd=fs.openSync(tmp,'wx',0o600);
        try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
        if(photoHash(fs.readFileSync(tmp))!==digest) throw new Error('Copie non conforme');
        fs.renameSync(tmp,dest);
      } finally {try{fs.unlinkSync(tmp);}catch(e){if(e.code!=='ENOENT')console.warn('[MAVIK devis photos]',e.code);}}
    }
    if(!fs.lstatSync(dest).isFile()||photoHash(fs.readFileSync(dest))!==digest) throw new Error('Conflit de fichier photo sur D:, original conservé.');
  }
  function readNativePhoto(file) {
    const dest=path.join(photoDir,file), legacy=path.join(legacyPhotoDir,file);
    if(fs.existsSync(dest)) return fs.readFileSync(dest);
    if(photoDir!==legacyPhotoDir&&fs.existsSync(legacy)) return fs.readFileSync(legacy);
    throw Object.assign(new Error('Photo introuvable sur D: ou dans son emplacement initial.'),{status:503});
  }
  function storePhoto(photo, quoteId) {
    const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(photo.data);
    if (!match) throw new Error('Photo invalide');
    const [, format, encoded] = match;
    const bytes = Buffer.from(encoded, 'base64');
    if (!bytes.length || bytes.toString('base64').replace(/=+$/,'')!==encoded.replace(/=+$/,'')) throw new Error('Photo invalide');
    const file = `${crypto.randomUUID()}.${format}`;
    writeNativePhoto(file,bytes);
    photo.data = `/api/devis-native/quote/${quoteId}/photo/${photo.id}/file/${file}`;
  }
  async function migratePhotos() {
    const result={migrated:0,bytesMoved:0,embedded:0,error:null};
    try {
      ensurePhotoDir();
      const db=readDb();
      const embedded=Object.values(db.quotes).flatMap(q=>(q.photos||[]).filter(p=>/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(p.data)).map(p=>[p,q.id]));
      if(embedded.length) {
        const copy=path.join(photoDir,'devis-native-backup-'+crypto.randomUUID()+'.json');
        const bytes=fs.readFileSync(dbFile);writeNativePhoto(path.basename(copy),bytes);
        for(const [photo,quoteId] of embedded) storePhoto(photo,quoteId);
        writeDb(db);result.embedded=embedded.length;
      }
      if(photoDir!==legacyPhotoDir&&fs.existsSync(legacyPhotoDir)) {
        for(const file of fs.readdirSync(legacyPhotoDir)) {
          if(!/^[a-f0-9-]{36}\.(jpeg|png|webp)$/.test(file)) continue;
          await new Promise(resolve=>setImmediate(resolve));
          const src=path.join(legacyPhotoDir,file);
          if(!fs.existsSync(src)||!fs.lstatSync(src).isFile())continue;
          const bytes=fs.readFileSync(src);writeNativePhoto(file,bytes);
          // Never remove the original if either file changed or if verification fails.
          if(photoHash(fs.readFileSync(src))!==photoHash(bytes))throw new Error('Photo source modifiée : migration suspendue.');
          fs.unlinkSync(src);result.migrated++;result.bytesMoved+=bytes.length;
        }
      }
    }catch(e){result.error=e.message;}
    return result;
  }
