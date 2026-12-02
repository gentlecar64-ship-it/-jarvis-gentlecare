'use strict';
// Computes the next candidate from a COMPLETE, reconciled, chronological ledger.
// Call only within the durable issuance transaction; never reserve numbers for drafts.
function monthOf(date) {
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date de facture invalide');
  const d=new Date(date+'T00:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==date) throw new Error('Date de facture invalide');
  return date.slice(0,7).replace('-','');
}
function nextNumber({issueDate, ledger, reconciled=false}) {
  const month=monthOf(issueDate);
  if(reconciled!==true||!Array.isArray(ledger)) throw new Error('Historique comptable non rapproche');
  let previousDate='', seq=0;
  for(const item of ledger) {
    const m=/^FAC(\d{6})(\d{3,})$/.exec(item.number);
    if(!m||m[1]!==monthOf(item.issueDate)||item.issueDate<previousDate) throw new Error('Historique non chronologique ou numero invalide');
    const n=Number(m[2]);
    if(!Number.isSafeInteger(n)||n!==seq+1||m[2]!==String(n).padStart(3,'0')) throw new Error('Doublon ou rupture de sequence');
    seq=n; previousDate=item.issueDate;
  }
  if(issueDate<previousDate) throw new Error('Date anterieure a la derniere facture');
  if(!Number.isSafeInteger(seq+1)) throw new Error('Compteur hors limites');
  return 'FAC'+month+String(seq+1).padStart(3,'0');
}
module.exports={nextNumber};
