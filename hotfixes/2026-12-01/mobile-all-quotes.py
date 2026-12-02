#!/usr/bin/env python3
"""Patch the verified 0.40.111 server; do not overwrite unknown builds."""
import sys, hashlib, json, zipfile
from pathlib import Path
src=Path(sys.argv[1])
s=src.read_bytes().decode('utf-8')
def replace(old,new):
    global s
    if s.count(old)!=1:
        raise RuntimeError(f"Unexpected anchor count {s.count(old)}: {old[:100]}")
    s=s.replace(old,new,1)
replace('Dossiers transmis à l’atelier</h2><div id=\\"atelierDossiers\\" role=\\"status\\"></div>', 'Tous les devis en cours</h2><label>Rechercher un dossier<input id=\\"atelierSearch\\" type=\\"search\\" placeholder=\\"Client, immatriculation, numéro\\"></label><button type=\\"button\\" id=\\"atelierRefresh\\">Actualiser</button><div id=\\"atelierDossiers\\" role=\\"status\\"></div>')
replace(r"      if (!records.length) host.textContent = 'Aucun dossier transmis.';\n",r"      if (!records.length) host.textContent = 'Aucun dossier en cours.';\n")
replace(r"        row.textContent = [item.number,item.label,item.status].filter(Boolean).join(' · ') + ' ';\n",r"        row.dataset.search=[item.number,item.label,item.status,item.registration].filter(Boolean).join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');\n        row.textContent = [item.number,item.label,item.status].filter(Boolean).join(' · ') + ' ';\n        if(item.registration){const open=document.createElement('button');open.type='button';open.textContent='Identifier le véhicule';open.onclick=()=>{if(draft||busy||recording||extraSending||extraQueue.length){report('Terminez ou quittez la capture en cours avant de changer de véhicule.');return;} $('plate').value=item.registration;$('plate').oninput();$('plate').scrollIntoView({block:'center'});void $('lookup').onclick();};row.append(open);}\n        if(item.quoteId){const link=document.createElement('a');link.href='/quotes?quote='+encodeURIComponent(item.quoteId);link.textContent='Ouvrir le devis';row.append(link);}\n")
# Within the embedded HTML string, Unicode regex needs escaped backslashes.
s=s.replace(r"replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');\n        row.textContent",r"replace(/[\\u0300-\\u036f]/g,'').replace(/[^a-z0-9]/g,'');\n        row.textContent",1)
replace(r"    } catch (error) { host.textContent = 'Dossiers indisponibles : ' + error.message; }\n  }\n  $('newStudy').onclick",r"      filterAtelierDossiers();\n    } catch (error) { host.textContent = 'Dossiers indisponibles : ' + error.message; }\n  }\n  function filterAtelierDossiers(){const q=$('atelierSearch').value.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').replace(/[^a-z0-9]/g,'');for(const row of $('atelierDossiers').querySelectorAll('[data-search]'))row.hidden=!row.dataset.search.includes(q);}\n  $('atelierSearch').oninput=filterAtelierDossiers;\n  $('atelierRefresh').onclick=()=>void loadAtelierDossiers();\n  setInterval(()=>{if(!document.hidden&&!$('atelierDossiers').closest('[hidden]')&&!busy&&!recording)void loadAtelierDossiers();},30000);\n  $('newStudy').onclick")
start=s.index("      const vehicles = new Map",s.index("if (req.method === 'GET' && url.pathname === '/api/workshop/mobile-dossiers')"))
end=s.index("      return json(res, 200, {records});",start)
s=s[:start]+r"""      const vehicles = new Map(localStore.list('vehicles').map(vehicle => [vehicle.id,vehicle]));
      const clients = auth.can(user,'clients.read') ? new Map(localStore.list('clients').map(client=>[client.id,client])) : new Map();
      const interventions = localStore.list('interventions').filter(item => !item.dashboardArchivedAt && !item.archivedAt && !item.deletedAt);
      const active=r=>sharedActiveRecord(r)&&!r.dashboardArchivedAt&&!r.followupRemovedAt&&!r.closedAt&&!/annul|refus|archiv|supprim|clôtur|termin|livr/i.test([r.status,r.workflowStatus,r.directionDecision].filter(Boolean).join(' '));
      const direction=['admin','associate'].includes(user.role);
      const allQuotes=localStore.list('quotes');
      const requests=quoteRequests.list(localStore,user).filter(active);
      const label=(r,v)=>[clients.get(r.clientId||v?.clientId)?.name||clients.get(r.clientId||v?.clientId)?.companyName||'',v?.brand||r.brand,v?.model||r.model,v?.registration||r.registration].filter(Boolean).join(' · ');
      const records=allQuotes.filter(q=>active(q)&&(direction||q.workshopCaptureBatch||q.createdBy===user.id||q.requestedByUserId===user.id)).map(quote=>{
        const vehicle=vehicles.get(quote.vehicleId);
        const intervention=interventions.find(item=>item.id===quote.interventionId||item.quoteId===quote.id);
        const closed=Boolean(intervention?.workshopClosedAt||intervention?.closedAt||/termin|livr|annul/i.test(intervention?.status||''));
        return {number:quote.number,quoteId:quote.id,label:label(quote,vehicle),registration:vehicle?.registration||quote.registration||'',updatedAt:quote.updatedAt||quote.createdAt||'',interventionId:intervention?.id,reportUrl:typeof intervention?.reportUrl==='string'&&/^\/(?![\/\\])/.test(intervention.reportUrl)?intervention.reportUrl:'',canGenerateReport:!closed&&auth.can(user,'interventions.write'),closed,status:closed?'Clôturé atelier':(intervention?.workflowStatus||intervention?.status||quote.workflowStatus||quote.status||'En attente de validation')};
      });
      const quoteIds=new Set(allQuotes.map(q=>q.id));
      for(const request of requests){
        if(quoteIds.has(request.sharedFinalQuoteId)||quoteIds.has(request.quoteId)||allQuotes.some(q=>q.quoteRequestId===request.id))continue;
        const vehicle=vehicles.get(request.vehicleId);
        records.push({number:request.number,requestId:request.id,label:label(request,vehicle),registration:vehicle?.registration||request.registration||'',updatedAt:request.updatedAt||request.createdAt||'',status:request.status||'Brouillon'});
      }
      records.sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)));
"""+s[end:]
src.write_bytes(s.encode('utf-8'))
