'use strict';
// Read-only projection. No changes to the store or existing records.
const active = r => r && !r.deletedAt && !r.archivedAt;
function clientHistory(store, clientId) {
  if(typeof clientId!=='string'||!clientId.trim()) throw new Error('CLIENT_REQUIRED');
  const read = key => { const rows=store.list(key); if(!Array.isArray(rows)) throw new Error('INVALID_COLLECTION:'+key); return rows.filter(active); };
  const client=read('clients').find(r=>r.id===clientId);
  if(!client) throw Object.assign(new Error('CLIENT_NOT_FOUND'),{status:404});
  const vehicles=read('vehicles').filter(r=>r.clientId===clientId);
  const vehicleIds=new Set(vehicles.map(r=>r.id));
  const owned=r=>r.clientId ? r.clientId===clientId : vehicleIds.has(r.vehicleId);
  const quotes=read('quotes').filter(owned), requests=read('quoteRequests').filter(owned), interventions=read('interventions').filter(owned);
  const quoteIds=new Set(quotes.map(r=>r.id)), requestIds=new Set(requests.map(r=>r.id)), interventionIds=new Set(interventions.map(r=>r.id));
  const related=r=>r.clientId ? r.clientId===clientId : r.vehicleId ? vehicleIds.has(r.vehicleId) : quoteIds.has(r.quoteId)||requestIds.has(r.quoteRequestId)||interventionIds.has(r.interventionId);
  const documents=read('documents').filter(related), photos=read('photos').filter(related), communications=read('communications').filter(related), planning=read('planningBlocks').filter(related);
  const invoices=documents.filter(r=>/facture|avoir|invoice/i.test([r.category,r.type,r.title,r.number].filter(Boolean).join(' ')));
  const reports=documents.filter(r=>/rapport|report/i.test([r.category,r.type,r.title].filter(Boolean).join(' ')));
  const timeline=[];
  const add=(r,type,date)=>{if(typeof date==='string'&&/^\d{4}-\d{2}-\d{2}/.test(date)&&Number.isFinite(Date.parse(date)))timeline.push({type,date,id:r.id,number:r.number||'',title:r.title||'',status:r.status||'',vehicleId:r.vehicleId||''});};
  for(const r of quotes){add(r,'devis',r.createdAt);add(r,'devis accepté',r.acceptedAt);}
  for(const r of requests)add(r,'demande de devis',r.createdAt);
  for(const r of interventions){add(r,'dépôt',r.arrivalTime);add(r,'intervention prévue',r.scheduledDate);add(r,'début intervention',r.startedAt);add(r,'fin intervention',r.completedAt);add(r,'restitution',r.departureTime);}
  for(const r of invoices)add(r,'facture',r.issueDate||r.invoiceDate||r.createdAt);
  for(const r of reports)add(r,'rapport',r.createdAt);
  for(const r of communications)add(r,'communication',r.sentAt||r.createdAt);
  for(const r of planning)add(r,'planning',r.startDate);
  timeline.sort((a,b)=>a.date.localeCompare(b.date)||a.type.localeCompare(b.type));
  return {client,vehicles,quotes,requests,interventions,documents,invoices,reports,photos,communications,planning,timeline};
}
module.exports={clientHistory};
