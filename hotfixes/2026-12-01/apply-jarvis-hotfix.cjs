'use strict';
// Jarvis 2026-12-01: application hors mise a jour generale, compatible uniquement
// avec les fichiers locaux identifies par leurs empreintes SHA-256.
// Usage: node apply-jarvis-hotfix.cjs [racine GCOS] [--check]
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const cp = require('node:child_process');
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const root = path.resolve(process.argv.slice(2).find(a => a !== '--check') || 'C:\\Mavik-GCOS');
const dryRun = process.argv.includes('--check');
const payload = JSON.parse(zlib.gunzipSync(Buffer.from(fs.readFileSync(path.join(__dirname,'jarvis-hotfix-payload.txt'),'utf8').trim(),'base64')).toString('utf8'));
function applyEdits(text, edits) {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) || [];
  for (const [from,to,replacement] of edits.slice().reverse()) lines.splice(from,to-from,replacement);
  return lines.join('');
}
function replaceOnce(text, before, after) {
  if (text.indexOf(before) < 0 || text.indexOf(before) !== text.lastIndexOf(before)) throw Error('Motif inattendu : ' + before.slice(0,100));
  return text.replace(before, () => after);
}
function patchServer(text, spec) {
  const anchor = "url.pathname === '/iphone') return html(res, 200, ";
  const at = text.indexOf(anchor);
  if (at < 0 || at !== text.lastIndexOf(anchor)) throw Error('Route iPhone non reconnue');
  const start = at + anchor.length;
  const end = text.indexOf('\n',start);
  const suffix = text.slice(start,end);
  if (!suffix.endsWith(');')) throw Error('Fin route iPhone non reconnue');
  const page = JSON.parse(suffix.slice(0,-2));
  let out = text.slice(0,start) + JSON.stringify(applyEdits(page,spec.edits)) + text.slice(end-2);
  out = replaceOnce(out, 'const {clientId, registration, type} = await readBody(req);', 'const {clientId, registration, type, brand, model} = await readBody(req);');
  out = replaceOnce(out, "vehicleType:type === 'Moto' ? 'moto' : 'automobile', category:type, createdBy:user.id", "vehicleType:type === 'Moto' ? 'moto' : 'automobile', category:type, brand:String(brand || '').trim().slice(0,100), model:String(model || '').trim().slice(0,100), createdBy:user.id");
  return out;
}
function run() {
  const jobs = [
    {relative:'server/server.js',spec:payload.server,transform:patchServer},
    {relative:'server/public/quote-studio-client.js',spec:payload.quote,transform:(text,spec)=>applyEdits(text,spec.edits)}
  ];
  for (const job of jobs) {
    job.file = path.join(root,job.relative);
    job.before = fs.readFileSync(job.file);
    const current = hash(job.before);
    if (current === job.spec.after) { console.log('DEJA INSTALLE : '+job.relative); continue; }
    if (current !== job.spec.before) throw Error('Version locale incompatible : '+job.relative+' SHA256 '+current+' ; aucun fichier modifie.');
    job.after = Buffer.from(job.transform(job.before.toString('utf8'),job.spec),'utf8');
    if (hash(job.after) !== job.spec.after) throw Error('Empreinte finale inattendue : '+job.relative+' ; aucun fichier modifie.');
    console.log('COMPATIBLE : '+job.relative);
  }
  const changes = jobs.filter(j=>j.after);
  if (dryRun || !changes.length) {console.log(dryRun?'CONTROLE OK - aucune modification':'CORRECTIFS DEJA INSTALLES');return;}
  const stamp = new Date().toISOString().replace(/[:.]/g,'-')+'-'+process.pid;
  const backupDir = path.join(root,'server','backups','hotfix-iphone-'+stamp);
  fs.mkdirSync(backupDir,{recursive:true});
  try {
    for (const job of changes) {
      job.temp = job.file+'.hotfix-'+stamp+'.js';
      job.backup = path.join(backupDir,job.relative);
      fs.mkdirSync(path.dirname(job.backup),{recursive:true});
      fs.writeFileSync(job.backup,job.before,{flag:'wx'});
      fs.writeFileSync(job.temp,job.after,{flag:'wx'});
      cp.execFileSync(process.execPath,['--check',job.temp],{stdio:'inherit'});
    }
    for (const job of changes) if (hash(fs.readFileSync(job.file)) !== job.spec.before) throw Error('Fichier modifie pendant la verification : '+job.relative);
    const applied = [];
    try {
      for (const job of changes) {
        applied.push(job);
        fs.renameSync(job.temp,job.file);
        if (hash(fs.readFileSync(job.file)) !== job.spec.after) throw Error('Verification finale impossible : '+job.relative);
        console.log('INSTALLE : '+job.relative);
      }
    } catch (error) {
      for (const job of applied.reverse()) fs.copyFileSync(job.backup,job.file);
      throw error;
    }
    console.log('CORRECTIFS INSTALLES - sauvegarde : '+backupDir);
  } finally {
    for (const job of changes) if (job.temp && fs.existsSync(job.temp)) fs.unlinkSync(job.temp);
  }
}
try {run();} catch (error) {console.error(error.message);process.exitCode=1;}
