from pathlib import Path
import json, hashlib, subprocess, zipfile, re, sys
source=Path(__file__).parent.resolve(); directory=Path(sys.argv[1]).resolve();directory.mkdir(parents=True,exist_ok=True)
sha=lambda b:hashlib.sha256(b).hexdigest()
original={
'0.40.108':'d042b7dcb0fed5104710327b5e82c24c158766550e10c0d180d499911abab682',
'0.40.110':'002f4d4bfbd40a05d380bdb8c1b0642e3974b3fc27be38482990fd9f51889a1f',
'0.40.111':'4db7d8f73fd1549457c9701faf1f63e8a6dc5a0ee7ca20e5b62b4185706b75cb',
'0.40.112':'0a9bb7c9038b59abc615c41919b3b2fdac25cbebc4008bd474de573a6b58202b',
'0.40.113':'2a6ec5f5aed7dc0ee1f3068663700746f9133d35026489c3ac98b640efe18bce'}
target={'server.js':'951dde1c998c67a99cd6869645267e6e23cceeb601d027154fd501069fc34d02','package.json':'f4041c17aa947ee856c4fe9551811dfb44033123c4548bbb22e9b060df920d05','devis-native-router.js':'b359fff1a755206ffeee9a0d25e8505f9906f7cbc1b19a8636c085e4daee9aa1'}
versions={};out={}
for version,expected in original.items():
 p=directory/('base-'+version+'.zip');assert sha(p.read_bytes())==expected
 with zipfile.ZipFile(p) as z:
  m=json.loads(z.read('manifest.json'))['files'];assert set(z.namelist())==set(m)|{'manifest.json'}
  for k,v in m.items():
   b=z.read(k);assert sha(b)==v['after']==target[k]
   if k in out:assert out[k]==b
   out[k]=b
  versions[version]={k:v['before'] for k,v in m.items()}
versions['0.40.114']={k:target[k] for k in ('server.js','package.json')}
s=out['server.js'].decode()
def one(s,a,b):
 assert s.count(a)==1,(a[:120],s.count(a));return s.replace(a,b,1)
mod=(source/'backup-d.js').read_text();mod=one(mod,'module.exports={createBackupD};','return {createBackupD};')
bundle='const backupDModule=(()=>{\n'+mod+'\n})();\nconst backupD=backupDModule.createBackupD({serverRoot:__dirname,dataFile:localStore.DATA_FILE});\n'
s=one(s,"const localStore = require('./local-store');\n","const localStore = require('./local-store');\n"+bundle)
# Retain the old transfer route, but prevent it from running concurrently with the copy.
s=one(s,'if(!photoStorage||migrationRunning)return;','if(!photoStorage||migrationRunning||backupD.status().running)return;')
a=s.index('function mavikPhotoStorageUi(){'); b=s.index('\nfunction servePage(',a)
ui=(source/'backup-ui.js').read_text()
s=s[:a]+ui+'\n'+s[b:]
a="if (url.pathname === '/api/workshop/photo-storage' && ['GET','POST'].includes(req.method)) {"
s=one(s,a,"""if (url.pathname === '/api/workshop/backup-d' && ['GET','POST'].includes(req.method)) {
      if(!['admin','associate'].includes(user.role))return json(res,403,{error:'Réservé à la direction.'});
      if(process.platform!=='win32')return json(res,503,{error:'La sauvegarde D: doit être lancée sur le serveur Windows.'});
      if(req.method==='GET')return json(res,200,backupD.status());
      if(req.headers.origin&&req.headers.origin!==requestOrigin(req))return json(res,403,{error:'Origine de la demande non autorisée.'});
      if(migrationRunning)return json(res,409,{error:'Transfert des anciennes photos en cours. Relancez la sauvegarde une fois terminé.'});
      await readBody(req);
      return json(res,202,backupD.start());
    }
    """+a)
# Prevent old migration route returning a false success if backup running.
s=one(s,"if(req.method==='POST') { auth.requirePermission(user,'photos.write'); if(!migrationRunning)","if(req.method==='POST') { auth.requirePermission(user,'photos.write'); if(backupD.status().running)return json(res,409,{error:'Sauvegarde D: en cours.'}); if(!migrationRunning)")
# Direct links in the existing navigation and the commercial document page.
s=one(s,'Devis et factures · PDF GentleCarE</a></nav>', 'Devis et factures · PDF GentleCarE</a> <a href="/documents-commercial#batchImport" style="color:#c6e8a1;margin-left:12px">Importer les archives en groupe</a> <a href="/documents-commercial#backupD" style="color:#c6e8a1;margin-left:12px">Sauvegarder sur D:</a></nav>')
# Extract the exact HTML string from the embedded previous module; do not rebuild or modify unrelated logic.
anchor="if(req.method==='GET'&&url.pathname==='/documents-commercial'){html(res,200,"
start=s.index(anchor)+len(anchor);assert s[start]=='"'
page,end=json.JSONDecoder().raw_decode(s[start:])
assert '</header>' in page and 'id="batchImport"' in page and '</body>' in page
page=one(page,'</header>',' <a href="#batchImport" style="font-weight:bold">Importer les archives en groupe</a> <a href="#backupD" style="font-weight:bold">Sauvegarder sur D:</a></header><section id="backupD"></section>')
page=one(page,'</body>','<script>('+ui+')();</script></body>')
s=s[:start]+json.dumps(page,ensure_ascii=False)+s[start+end:]
# On the commercial page, the visible button always leads to the group import section, including after authentication.
out['server.js']=s.encode();out['package.json']=one(out['package.json'].decode(),'"version": "0.40.114"','"version": "0.40.115"').encode()
assert json.loads(out['package.json'])['version']=='0.40.115'
for k,b in out.items():(directory/k).write_bytes(b)
assert 'Tous les devis en cours' in s and 'atelierSearch' in s and 'MAVIK_JARVIS_UPDATE_V1' in s and 'batch-import' in s
for p in ('server.js','devis-native-router.js'):subprocess.run(['node','--check',str(directory/p)],check=True)
subprocess.run(['node','--check',str(source/'backup-ui.js')],check=True)
subprocess.run(['node',str(source/'test-backup-d.js')],check=True)
# Test the embedded module, not only its separate source.
(directory/'backup-d.js').write_text('module.exports=(()=>{\n'+mod+'\n})();\n')
(directory/'test-backup-d.js').write_bytes((source/'test-backup-d.js').read_bytes())
subprocess.run(['node',str(directory/'test-backup-d.js')],check=True)
(directory/'commercial-inline.js').write_text('\n'.join(re.findall(r'<script>(.*?)</script>',page,re.S)))
subprocess.run(['node','--check',str(directory/'commercial-inline.js')],check=True)
for version,before in versions.items():
 p=directory/('MAVIK-CORRECTIF-DEPUIS-'+version+'.zip')
 with zipfile.ZipFile(p,'w',zipfile.ZIP_DEFLATED) as z:
  z.writestr('manifest.json',json.dumps({'files':{k:{'before':v,'after':sha(out[k])} for k,v in before.items()}}))
  for k in before:z.writestr(k,out[k])
 with zipfile.ZipFile(p) as z:assert z.testzip() is None
 print(p.name,sha(p.read_bytes()),p.stat().st_size)
