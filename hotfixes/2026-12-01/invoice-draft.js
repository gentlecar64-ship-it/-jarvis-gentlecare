'use strict';
// Pure calculations for invoice drafts. No numbering, issuing or storage.
function cents(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100)) || Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) throw new Error('Montant TTC invalide');
  return Math.round(value * 100);
}
function split(gross, rate) {
  if (!Number.isInteger(rate) || rate < 0 || rate > 10000) throw new Error('Taux TVA invalide (points de base)');
  const net = Number((BigInt(gross) * 10000n + BigInt(10000 + rate) / 2n) / BigInt(10000 + rate));
  return { ht: net, tva: gross - net, ttc: gross };
}
function prepare({ totalTtc, vatBasisPoints, payments, issuedDeposits = [] }) {
  const total = cents(totalTtc);
  if (!Array.isArray(payments) || !Array.isArray(issuedDeposits)) throw new Error('Historique invalide');
  const ids = new Set();
  const ledger = new Map();
  let paid = 0;
  for (const p of payments) {
    if (typeof p.id !== 'string' || !p.id.trim() || ids.has(p.id)) throw new Error('Identifiant de paiement absent ou duplique');
    ids.add(p.id);
    const amount = cents(p.amountTtc);
    if (!amount || !['deposit','full','balance'].includes(p.kind) || !['cheque','cash','card','transfer'].includes(p.mode) || !/^\d{4}-\d{2}-\d{2}T/.test(p.at || '') || !Number.isFinite(Date.parse(p.at))) throw new Error('Paiement non confirme ou incomplet');
    ledger.set(p.id, { ...p, amount });
    paid += amount;
    if (paid > total) throw new Error('Trop-percu : rapprochement manuel requis');
  }
  const invoiced = new Set(), numbers = new Set();
  let prior = { ht:0,tva:0,ttc:0 };
  for (const d of issuedDeposits) {
    const payment = ledger.get(d.paymentId);
    if (!payment || payment.kind !== 'deposit' || invoiced.has(d.paymentId) || typeof d.number !== 'string' || !d.number.trim() || numbers.has(d.number)) throw new Error('Facture acompte incoherente');
    if (!Number.isSafeInteger(d.ht) || !Number.isSafeInteger(d.tva) || d.ht < 0 || d.tva < 0 || d.ht + d.tva !== payment.amount || d.ttc !== payment.amount || d.vatBasisPoints !== vatBasisPoints) throw new Error('Ventilation acompte incoherente');
    invoiced.add(d.paymentId); numbers.add(d.number);
    for (const k of ['ht','tva','ttc']) prior[k] += d[k];
  }
  const full = split(total, vatBasisPoints);
  const deposits = [...ledger.values()].filter(p=>p.kind==='deposit' && !invoiced.has(p.id)).map(p=>({ paymentId:p.id, date:p.at, mode:p.mode, ...split(p.amount,vatBasisPoints), status:'BROUILLON' }));
  const remaining = {ht:full.ht-prior.ht,tva:full.tva-prior.tva,ttc:full.ttc-prior.ttc};
  if (remaining.ht<0 || remaining.tva<0) throw new Error('Ecart de ventilation TVA a controler');
  return { unit:'centimes', total:full, deposits, priorDeposits:prior, paid, balance:total-paid, settled:paid===total, finalDraft: deposits.length ? null : { ...remaining, priorNumbers:[...numbers], status:'BROUILLON' } };
}
module.exports = { prepare };
