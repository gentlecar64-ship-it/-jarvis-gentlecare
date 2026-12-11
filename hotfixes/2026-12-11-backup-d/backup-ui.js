function mavikPhotoStorageUi(){
  const target=document.getElementById('backupD')||document.getElementById('administration');if(!target)return;
  const panel=document.createElement('section');panel.id='mavikBackupPanel';panel.style.cssText='padding:14px;border:1px solid #789;background:#18323f;border-radius:12px;margin:12px 0';
  if(document.getElementById(panel.id))return;
  const h=document.createElement('h3');h.textContent='Sauvegarder sur D: — photos, devis, factures';
  const notice=document.createElement('p');notice.textContent='Copie complète, contrôlée fichier par fichier. Les dossiers d’origine restent en place.';
  const status=document.createElement('p');status.setAttribute('role','status');status.textContent='Vérification du disque D:…';
  const button=document.createElement('button');button.type='button';button.textContent='Sauvegarder sur D: maintenant';
  const refresh=document.createElement('button');refresh.type='button';refresh.textContent='Vérifier l’état';refresh.style.marginLeft='8px';
  const detail=document.createElement('p');detail.style.overflowWrap='anywhere';
  const url='/api/workshop/backup-d';let busy=false,timer=null;
  const format=n=>(Number(n||0)/1048576).toFixed(1)+' Mio';
  async function request(method){const r=await fetch(url,{method,cache:'no-store',headers:method==='POST'?{'Content-Type':'application/json'}:{},...(method==='POST'?{body:'{}'}:{})});const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||'Erreur '+r.status);return data;}
  function show(data){
    button.disabled=!!data.running;refresh.disabled=!!busy;
    status.textContent=[data.available?'Disque D: disponible':data.driveError||'D: indisponible',data.running?'Sauvegarde en cours':data.status,data.running||data.done?data.files+'/'+data.total+' fichiers · '+format(data.bytes):'',data.error].filter(Boolean).join(' — ');
    const last=data.last;
    detail.textContent=last?'Dernière sauvegarde : '+new Date(last.date).toLocaleString('fr-FR')+' — '+last.files+' fichiers · '+format(last.bytes)+' — '+last.path+(last.missing?.length?' — Attention : '+last.missing.length+' fichier(s) source référencé(s) non retrouvé(s) : '+last.missing.slice(0,10).join(', '):' — Empreintes contrôlées.'):'Aucune sauvegarde D: vérifiée trouvée.';
    if(data.running&&!timer)timer=setInterval(()=>load(),1200);
    if(!data.running&&timer){clearInterval(timer);timer=null;}
  }
  async function load(){if(busy)return;busy=true;try{show(await request('GET'));}catch(e){button.disabled=false;status.textContent='Impossible de vérifier la sauvegarde : '+e.message;}finally{busy=false;refresh.disabled=false;}}
  button.onclick=async()=>{if(busy)return;busy=true;button.disabled=true;status.textContent='Démarrage de la sauvegarde…';try{show(await request('POST'));}catch(e){status.textContent='Sauvegarde non lancée : '+e.message;button.disabled=false;}finally{busy=false;refresh.disabled=false;}};
  refresh.onclick=load;
  panel.append(h,notice,button,refresh,status,detail);
  if(target.id==='administration'){const importLink=document.createElement('a');importLink.textContent='Importer les archives en groupe';importLink.href='/documents-commercial#batchImport';importLink.style.display='block';panel.append(importLink);
    const migrate=document.createElement('button');migrate.type='button';migrate.textContent='Relancer le transfert des anciennes photos vers D: (distinct de la sauvegarde)';
    const migrationStatus=document.createElement('p');migrationStatus.setAttribute('role','status');
    migrate.onclick=async()=>{migrate.disabled=true;try{const r=await fetch('/api/workshop/photo-storage',{method:'POST'}),d=await r.json();if(!r.ok)throw Error(d.error||'Erreur '+r.status);migrationStatus.textContent=d.running?'Transfert lancé. La sauvegarde reste distincte.':d.error||'Vérification terminée.';let attempts=0;const poll=setInterval(async()=>{try{const r=await fetch('/api/workshop/photo-storage',{cache:'no-store'}),d=await r.json();if(!r.ok)throw Error(d.error||'Erreur '+r.status);migrationStatus.textContent=d.running?'Transfert des photos en cours…':[d.migration?.error,d.native?.error,d.migration?.done?'Transfert atelier terminé.':'Transfert à vérifier.',d.native?.migrated===undefined?'':d.native.migrated+' photo(s) de devis déplacée(s).'].filter(Boolean).join(' ');if(!d.running||++attempts>300){clearInterval(poll);migrate.disabled=false;}}catch(e){clearInterval(poll);migrationStatus.textContent=e.message;migrate.disabled=false;}},1500);}catch(e){migrationStatus.textContent='Transfert non lancé : '+e.message;migrate.disabled=false;}};
    panel.append(migrate,migrationStatus);}
  target.append(panel);load();
}
