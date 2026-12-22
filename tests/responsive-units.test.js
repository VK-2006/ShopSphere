const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');

for(const name of ['style.css','premium.css','mobile.css']){
  test(`${name} uses relative CSS lengths and media breakpoints`,()=>{
    const css=readFileSync(`public/${name}`,'utf8');
    assert.doesNotMatch(css,/-?(?:\d+(?:\.\d+)?|\.\d+)px\b/i);
    const widths=[...css.matchAll(/@media\b[^{}]*\((?:min|max)-width\s*:\s*([^\)]+)\)/g)];
    assert.ok(widths.length>0,'Expected responsive width breakpoints');
    for(const [,value] of widths)assert.match(value.trim(),/^\d+(?:\.\d+)?em$/);
  });
}
