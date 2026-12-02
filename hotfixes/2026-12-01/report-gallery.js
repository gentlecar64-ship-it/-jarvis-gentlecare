'use strict';
// Pure report model. Persistence, authenticated media upload and PDF rendering
// must be wired by the server; this module never changes workshop status.
const phases=['avant','pendant','apres'];
const zones=['Compartiment moteur','Train avant','Train arrière','Pont arrière','Châssis','Soubassements','Bas de caisse','Passages de roue','Protection finale'];
function reportModel({client={},vehicle={},quote={},intervention={},saved={}}={}) {
 const gallery=Object.fromEntries(phases.map(p=>[p,Array.isArray(saved.gallery?.[p])?saved.gallery[p].map(x=>({...x})):[]]));
 return {client:{name:client.name||'',companyName:client.companyName||''},vehicle:{brand:vehicle.brand||'',model:vehicle.model||'',registration:vehicle.registration||'',year:vehicle.year||'',mileage:vehicle.mileage??''},quoteNumber:quote.number||'',interventionId:intervention.id||'',closed:Boolean(intervention.workshopClosedAt||intervention.closedAt),planned:quote.lines||[],performed:saved.performed||'',products:saved.products||[],recommendations:saved.recommendations||'',gallery,zones:[...new Set([...zones,...(saved.zones||[])])],revision:saved.revision||0};
}
function addPhoto(model,phase,photo) {
 if(!phases.includes(phase)||!photo?.id||!photo?.zone||typeof photo.url!=='string'||!/^\/(?![\/\\])/.test(photo.url))throw new Error('Photo ou phase invalide');
 const gallery=Object.fromEntries(phases.map(p=>[p,[...model.gallery[p]]]));
 if(phases.some(p=>gallery[p].some(x=>x.id===photo.id)))return model;
 gallery[phase].push({id:photo.id,zone:photo.zone,url:photo.url,comment:String(photo.comment||'')});
 return {...model,gallery,revision:model.revision+1};
}
function comparisons(model) {return [...new Set([...model.zones,...phases.flatMap(p=>model.gallery[p].map(x=>x.zone))])].map(zone=>({zone,...Object.fromEntries(phases.map(p=>[p,model.gallery[p].filter(x=>x.zone===zone)]))}));}
module.exports={reportModel,addPhoto,comparisons};
