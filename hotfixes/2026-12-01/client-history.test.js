'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {clientHistory}=require('./client-history');
const db={clients:[{id:'a'},{id:'b'}],vehicles:[{id:'v',clientId:'a'},{id:'w',clientId:'b'}],quotes:[{id:'q',vehicleId:'v',createdAt:'2026-11-17'}],quoteRequests:[],interventions:[{id:'i',vehicleId:'v',arrivalTime:'2026-11-24T10:00:00Z',departureTime:'2026-11-27T15:00:00Z'}],documents:[{id:'f',quoteId:'q',category:'Facture',issueDate:'2026-11-30'},{id:'x',clientId:'b',vehicleId:'v',category:'Facture'}],photos:[{id:'p',interventionId:'i'},{id:'z',vehicleId:'w'}],communications:[],planningBlocks:[]};
const store={list:k=>db[k]};
test('dossier client et isolation',()=>{let h=clientHistory(store,'a');assert.deepEqual(h.invoices.map(x=>x.id),['f']);assert.deepEqual(h.photos.map(x=>x.id),['p']);assert.deepEqual(h.timeline.map(x=>x.type),['devis','dépôt','restitution','facture']);});
test('client inconnu',()=>assert.throws(()=>clientHistory(store,'unknown')));
test('projection sans modification',()=>{let before=JSON.stringify(db);clientHistory(store,'a');assert.equal(JSON.stringify(db),before);});
