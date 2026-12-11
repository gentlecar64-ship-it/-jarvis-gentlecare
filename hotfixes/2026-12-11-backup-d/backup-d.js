'use strict';
// Local Windows business archive. Sources are never removed or overwritten.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const fsp=fs.promises;
const digest=async file=>{const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);return h.digest('hex');};
function createBackupD({serverRoot,driveRoot='D:\\',businessRoot=path.join(driveRoot,'GentleCarE'),dataFile=path.join(serverRoot,'data','gcos-local.json'),generatedRoot=path.join(serverRoot,'public','generated')}){
  const destination=path.join(businessRoot,'Sauvegardes');
  const data=path.dirname(dataFile), sources=[
    {name:'base/gcos-local.json',file:dataFile,required:true},
    {name:'base/devis-native.json',file:path.join(data,'devis-native.json')},
    {name:'base/commercial-bank.json',file:path.join(data,'commercial-bank.json')},
    {name:'documents/pdf-originaux',file:path.join(data,'commercial-pdf'),tree:true},
    {name:'documents/generes',file:generatedRoot,tree:true},
    {name:'photos/anciens-devis',file:path.join(data,'devis-photos'),tree:true},
    {name:'photos/atelier-D',file:path.join(businessRoot,'Photos','atelier'),tree:true},
    {name:'photos/devis-D',file:path.join(businessRoot,'Photos','devis'),tree:true}
  ];
  let state={running:false,done:false,status:'Prêt',error:null,files:0,bytes:0,total:0,missing:[],path:null};
  const err=(message,code=503)=>Object.assign(new Error(message),{status:code});
  const skip=name=>name==='.gitkeep'||name==='migration-backups'||/^devis-native-backup-.*\.json$/i.test(name)||/\.tmp$/i.test(name);
  function checkDrive(){
    try{if(!path.isAbsolute(driveRoot)||!fs.statSync(driveRoot).isDirectory())throw Error('Disque absent');fs.accessSync(driveRoot,fs.constants.R_OK);}
    catch(e){throw err('Disque D: indisponible sur le PC serveur. Branchez ou vérifiez le disque, puis relancez. '+(e.code||''));}
  }
  async function inventory(){
    const files=[];
    async function walk(src,relative,required=false){
      let st;try{st=await fsp.lstat(src);}catch(e){if(e.code==='ENOENT'&&!required)return;throw e;}
      if(st.isSymbolicLink())throw Error('Lien de dossier non pris en charge : '+relative);
      if(st.isDirectory()){for(const name of (await fsp.readdir(src)).sort()){if(!skip(name))await walk(path.join(src,name),relative+'/'+name);}return;}
      if(!st.isFile())throw Error('Type de fichier non pris en charge : '+relative);
      files.push({file:src,name:relative,size:st.size,mtime:st.mtimeMs});
    }
    for(const src of sources)await walk(src.file,src.name,src.required);
    return files.sort((a,b)=>a.name.localeCompare(b.name));
  }
  function same(a,b){return a.length===b.length&&a.every((x,i)=>x.name===b[i].name&&x.size===b[i].size&&x.mtime===b[i].mtime);}
  function existingManifest(){
    try{
      const names=fs.readdirSync(destination,{withFileTypes:true}).filter(x=>x.isDirectory()&&/^MAVIK-/.test(x.name)).map(x=>x.name).sort().reverse();
      for(const name of names){try{const folder=path.join(destination,name), m=JSON.parse(fs.readFileSync(path.join(folder,'manifest.json'),'utf8'));if(m.verified===true)return {path:folder,date:m.date,files:m.files.length,bytes:m.files.reduce((n,f)=>n+f.bytes,0),missing:m.missing||[]};}catch{}}
    }catch{}return null;
  }
  function status(){let available=true,driveError=null;try{checkDrive();}catch(e){available=false;driveError=e.message;}return {...state,available,driveError,destination,last:state.done?{path:state.path,date:state.date,files:state.files,bytes:state.bytes,missing:state.missing}:existingManifest()};}
  function missingReferences(snapshot,index){
    const missing=new Set();
    function load(name){const file=path.join(snapshot,...name.split('/'));return fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;}
    const main=load('base/gcos-local.json');
    if(!main||typeof main!=='object')throw Error('Base clients illisible.');
    const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','image/heic':'heic','image/heif':'heif','image/bmp':'bmp','image/tiff':'tiff','image/avif':'avif','audio/webm':'webm','audio/mp4':'mp4'};
    const walk=v=>{if(typeof v==='string'){
       const photo=/^mavik-photo:v1:([^:]+):([a-f0-9]{64})$/.exec(v);
       if(photo){const file='photos/atelier-D/'+photo[2]+'.'+ext[photo[1]],row=index.get(file);if(!row||row.sha256!==photo[2])missing.add('Photo atelier '+photo[2].slice(0,12));}
       const native=/^\/api\/devis-native\/quote\/[^/]+\/photo\/[^/]+\/file\/([^/?]+)$/.exec(v);
       if(native&&!index.has('photos/devis-D/'+native[1])&&!index.has('photos/anciens-devis/'+native[1]))missing.add('Photo de devis '+native[1]);
       if(v.startsWith('/generated/')){let f;try{f='documents/generes/'+decodeURIComponent(v.slice(11));}catch{}if(f&&!index.has(f))missing.add('Document généré '+f.slice(20));}
    }else if(v&&typeof v==='object')for(const x of Object.values(v))walk(x);};
    walk(main);walk(load('base/devis-native.json'));
    for(const d of main.documents||[]){
      if(d.commercialArchive){const f='documents/pdf-originaux/'+d.commercialKey+'.pdf',r=index.get(f);if(!r||d.commercialSha256&&r.sha256!==d.commercialSha256)missing.add('PDF archive '+(d.number||d.commercialKey));}
      if(d.commercialPdf&&d.commercialSha256&&crypto.createHash('sha256').update(Buffer.from(d.commercialPdf,'base64')).digest('hex')!==d.commercialSha256)missing.add('PDF intégré '+(d.number||d.commercialKey));
    }
    return [...missing];
  }
  async function run(){
    let temp;
    try{
      checkDrive();await fsp.mkdir(destination,{recursive:true});
      const name='MAVIK-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID().slice(0,8);
      temp=path.join(destination,'.incomplete-'+name);await fsp.mkdir(temp);
      const initial=await inventory();state.total=initial.length;state.status='Copie et contrôle des fichiers';const files=[];
      for(const entry of initial){
        const target=path.join(temp,...entry.name.split('/'));await fsp.mkdir(path.dirname(target),{recursive:true});
        await fsp.copyFile(entry.file,target,fs.constants.COPYFILE_EXCL);
        const [original,copy]=await Promise.all([digest(entry.file),digest(target)]);
        if(original!==copy)throw Error('Fichier modifié pendant la sauvegarde : '+entry.name);
        files.push({path:entry.name,bytes:entry.size,sha256:copy});
        state.files++;state.bytes+=entry.size;
      }
      if(!same(initial,await inventory()))throw Error('Les dossiers ont changé pendant la copie. Relancez la sauvegarde après la saisie en cours.');
      const missing=missingReferences(temp,new Map(files.map(f=>[f.path,f])));
      const manifest={version:1,verified:true,date:new Date().toISOString(),files,missing};
      await fsp.writeFile(path.join(temp,'manifest.json'),JSON.stringify(manifest,null,2),{flag:'wx'});
      const final=path.join(destination,name);await fsp.rename(temp,final);
      state={...state,done:true,status:missing.length?'Sauvegarde vérifiée avec fichiers sources manquants':'Sauvegarde vérifiée',path:final,date:manifest.date,missing,error:null};
    }catch(e){state={...state,done:false,status:'Sauvegarde non terminée',error:e.message,missing:[],path:null};}
    finally{state.running=false;}
    return status();
  }
  function start(){if(state.running)return status();checkDrive();state={running:true,done:false,status:'Préparation du disque D:',error:null,files:0,bytes:0,total:0,missing:[],path:null};void run();return status();}
  async function testableRun(){if(state.running)throw err('Déjà en cours',409);checkDrive();state={running:true,done:false,status:'Préparation',error:null,files:0,bytes:0,total:0,missing:[],path:null};return run();}
  return {start,status,testableRun};
}
module.exports={createBackupD};
