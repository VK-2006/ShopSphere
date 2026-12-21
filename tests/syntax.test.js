const {test}=require('node:test');
const {execFileSync}=require('node:child_process');
const {readdirSync}=require('node:fs');
for(const dir of ['backend','public'])for(const name of readdirSync(dir).filter(n=>n.endsWith('.js')))test(dir+'/'+name,()=>execFileSync(process.execPath,['--check',dir+'/'+name]));
