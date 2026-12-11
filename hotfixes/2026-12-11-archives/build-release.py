#!/usr/bin/env python3
"""Build a version-compatible Jarvis correction from its published 0.40.112 assets."""
from pathlib import Path
import json, hashlib, zipfile, base64, re, sys, subprocess
source=Path(__file__).resolve().parent
directory=Path(sys.argv[1]).resolve();directory.mkdir(parents=True,exist_ok=True)
sha=lambda b:hashlib.sha256(b).hexdigest()
original={
'0.40.108': '738f11fab4d1e69aeedc954d8db97820d06ea429acbb319e47aaf3a87c245e36',
'0.40.110': 'd4f3abe2ce3d15f51ba3181b77b40221f9f4d145cdc3c073b0503d8ca978c244',
'0.40.111': 'c5f3aa30c97a3e11580fa26a80e4b7a205d376cc8f6c810fa77b58a2786ab236'}
target112={'server.js':'b3a1f2b8932e87c17aa20a2d7a86c3efcc103a6a406bbddd3ca4c787e7f0458e','package.json':'1e4e847d24681d71005fbc6c24bdf0a65ccacaa08c3b5e1e3a4390692b5477cf','devis-native-router.js':'b359fff1a755206ffeee9a0d25e8505f9906f7cbc1b19a8636c085e4daee9aa1'}
versions={};out={}
for version,expected in original.items():
    archive=directory/('base-'+version+'.zip')
    assert sha(archive.read_bytes())==expected,('unexpected archive digest',version)
    with zipfile.ZipFile(archive) as z:
        manifest=json.loads(z.read('manifest.json'))['files']
        assert set(z.namelist())==set(manifest)|{'manifest.json'}
        for name,value in manifest.items():
            b=z.read(name);assert sha(b)==value['after']==target112[name],(version,name)
            if name in out: assert out[name]==b
            out[name]=b
        versions[version]={k:v['before'] for k,v in manifest.items()}
versions['0.40.112']={k:target112[k] for k in ('server.js','package.json')}
versions['0.40.113']={'server.js':'dbb44a79bc7c07b345e9f1560a5c0584cea2ae66063c1bf90aaa22ae91610248','package.json':'4ac2513840dcf62b91cc480d2cb1e156ffb0f31f96f43e29667e39461dfbb052'}
s=out['server.js'].decode()
module=(source/'commercial-documents.js').read_text()
def one(text,old,new):
    assert text.count(old)==1,('missing or duplicate anchor',old[:200],text.count(old))
    return text.replace(old,new,1)
module=one(module,"const logo = fs.readFileSync(path.join(__dirname,'gentlecare-commercial-logo.jpg'));","const logo = Buffer.from("+json.dumps(base64.b64encode((source/'gentlecare-commercial-logo.jpg').read_bytes()).decode())+",'base64');")
module=one(module,"fs.readFileSync(path.join(__dirname,'commercial-directory.js'),'utf8')",json.dumps((source/'commercial-directory.js').read_text(),ensure_ascii=False))
module=one(module,"fs.readFileSync(path.join(__dirname,'commercial-documents.html'),'utf8')",json.dumps((source/'commercial-documents.html').read_text(),ensure_ascii=False))
module=one(module,'module.exports={','return {')
bundle='const commercialDocuments = (() => {\n'+module+'\n})();\n'
s=one(s,"const localStore = require('./local-store');\n","const localStore = require('./local-store');\n"+bundle)
# Guards wrap the already-installed photo storage adapter, not its raw functions.
anchor="const photoStorage=process.platform==='win32' ? installPhotoStorage(localStore,'D:\\\\GentleCarE\\\\Photos\\\\atelier') : null;"
assert s.count(anchor)==1
s=one(s,anchor,anchor+'\ncommercialDocuments.installGuards(localStore);')
s=one(s,'<section id="factures"><h2>Factures</h2>','<section id="factures"><h2>Factures</h2><p><a href="/documents-commercial">Créer et archiver les devis et factures GentleCarE</a></p>')
anchor='  let content = fs.readFileSync(filePath, \'utf8\');'
s=one(s,anchor,anchor+'''
  if (['quotes.html','devis-native.html','jarvis.html','alpha.html'].includes(fileName)) content = content.replace(/<body\\b[^>]*>/i, opening => opening + '<nav style="padding:10px 16px;background:#142a32"><a href="/documents-commercial" style="color:#c6e8a1;font-weight:700">Devis et factures · PDF GentleCarE</a></nav>');''')
start=s.index('function servePage(');end=s.index('function requireUser(',start)
s=s[:start]+one(s[start:end],'  return html(res, 200, content);',"  if (fileName === 'alpha.html') content = commercialDocuments.injectDirectory(content);\n  return html(res, 200, content);")+s[end:]
s=one(s,"const protectedPages = ['/pieces'","const protectedPages = ['/documents-commercial','/pieces'")
s=one(s,'    const user = requireUser(req);','''    const user = requireUser(req);
    if (url.pathname.startsWith('/api/commercial/') && req.method==='POST' && req.headers.origin && req.headers.origin!==requestOrigin(req)) return json(res,403,{error:'Origine de la demande non autorisée.'});
    if (await commercialDocuments.handle(req,res,url,user,{store:localStore,json,html,binary,readBody,bootstrap:AUTH_BOOTSTRAP})) return;''')
s=one(s,'if (size > 10_000_000)',"if (size > (req.url === '/api/commercial/batch-import' ? 26_000_000 : 10_000_000))")
out['server.js']=s.encode()
out['package.json']=one(out['package.json'].decode(),'"version": "0.40.112"','"version": "0.40.114"').encode()
assert json.loads(out['package.json'])['version']=='0.40.114'
# Preserve the existing iPhone list fix exactly and the original software update button.
assert 'Tous les devis en cours' in s and 'atelierSearch' in s and 'MAVIK_JARVIS_UPDATE_V1' in s
for k,b in out.items(): (directory/k).write_bytes(b)
subprocess.run(['node','--check',str(directory/'server.js')],check=True)
subprocess.run(['node','--check',str(directory/'devis-native-router.js')],check=True)
subprocess.run(['node',str(source/'test-commercial-documents.js')],check=True)
for p in (source/'commercial-directory.js',source/'commercial-documents.js'):subprocess.run(['node','--check',str(p)],check=True)
inline='\n'.join(re.findall(r'<script>(.*?)</script>',(source/'commercial-documents.html').read_text(),re.S))
(directory/'commercial-inline.js').write_text(inline)
subprocess.run(['node','--check',str(directory/'commercial-inline.js')],check=True)
# Exercise the exact embedded module independently, not against any production data.
prefix=bundle.replace('const commercialDocuments =','module.exports =',1)
(directory/'commercial-documents.js').write_text(prefix)
test=(source/'test-commercial-documents.js').read_text()
(directory/'test-commercial-documents.js').write_text(test)
subprocess.run(['node',str(directory/'test-commercial-documents.js')],check=True)
for version, before in versions.items():
    file=directory/('MAVIK-CORRECTIF-DEPUIS-'+version+'.zip')
    with zipfile.ZipFile(file,'w',zipfile.ZIP_DEFLATED) as z:
        z.writestr('manifest.json',json.dumps({'files':{k:{'before':v,'after':sha(out[k])} for k,v in before.items()}}))
        for k in before:z.writestr(k,out[k])
    with zipfile.ZipFile(file) as z:assert z.testzip() is None
    print(file.name,sha(file.read_bytes()),len(file.read_bytes()))
