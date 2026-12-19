"use strict";
const test=require("node:test"), assert=require("node:assert/strict"), fs=require("node:fs"), path=require("node:path"), vm=require("node:vm");
const M=require("../web/applications/applications-model.js");
const sample=(id="a-1",patch={})=>({id,company:"Real employer entered by user",role:"Inference engineer",url:"https://example.org/careers/role",status:"planned",appliedAt:"",nextAt:"",notes:"",...patch});

test("application CRUD keeps IDs stable and deletion can be restored",()=>{
  let list=M.upsert([],sample()); list=M.upsert(list,sample("a-1",{status:"interview",notes:"Prepare a benchmark report"}));
  assert.equal(list.length,1); assert.equal(list[0].status,"interview");
  const removed=list[0]; list=M.remove(list,"a-1"); assert.equal(list.length,0);
  assert.deepEqual(M.upsert(list,removed),[removed]);
  assert.throws(()=>M.upsert(Array.from({length:100},(_,i)=>sample(`a-${i}`)),sample("new")),/limit/);
});

test("backup validates shape, lengths, dates, identifiers and versions before a merge",()=>{
  assert.deepEqual(M.parse(M.backup([sample()])),[sample()]);
  const envelope={format:M.FORMAT,version:1,records:[sample()]};
  for(const patch of [{version:2},{records:{}},{records:[sample(),sample()]},{records:[sample("a",{nextAt:"2025-02-29"})]},{records:[sample("a",{company:5})]},{records:[sample("a",{notes:"x".repeat(4001)})]},{records:[sample("a",{url:"javascript:alert(1)"})]},{records:[sample("a",{url:"https://user:secret@example.org/"})]},{records:[sample("a",{extra:true})]},{records:[sample("bad id")]}]) assert.throws(()=>M.parse(JSON.stringify({...envelope,...patch})));
  assert.throws(()=>M.parse(" ".repeat(M.MAX_BYTES+1)),/size/);
  const result=M.merge([sample("a",{notes:"Local private note"})],[sample("a",{notes:"Incoming conflict"}),sample("b")]);
  assert.equal(result.added,1);assert.equal(result.conflicts,1);assert.equal(result.records[0].notes,"Local private note");
});

test("due dates are calendar dates, including leap years, and closed records are excluded",()=>{
  assert.equal(M.date("2024-02-29"),true);assert.equal(M.date("2025-02-29"),false);assert.equal(M.date("2026-04-31"),false);assert.equal(M.date("1899-01-01"),false);assert.equal(M.date("2026-1-01"),false);
  assert.equal(M.today(new Date(2026,0,2,0,1)),"2026-01-02");
  assert.equal(M.due(sample("a",{nextAt:"2026-01-02"}),"2026-01-02"),true);
  assert.equal(M.due(sample("a",{nextAt:"2026-01-03"}),"2026-01-02"),false);
  assert.equal(M.due(sample("a",{nextAt:"2026-01-01",status:"closed"}),"2026-01-02"),false);
  assert.equal(M.due(sample(),"2026-01-02"),false);
});

test("Markdown escapes injected HTML, links and headings; only validated HTTPS links survive",()=>{
  const md=M.markdown([sample("a",{company:"<img src=x onerror=alert(1)>",role:"[click](javascript:alert(1))",notes:"# heading\n<script>alert(1)</script>\n![image](https://evil.test/a)",url:"https://example.org/role?q=<tag>"})],"en");
  assert.ok(!md.includes("<img"));assert.ok(!md.includes("<script>"));assert.ok(!md.includes("[click]("));assert.ok(!md.includes("![image]("));
  assert.ok(md.includes("&lt;script&gt;"));assert.ok(md.includes("<https://example.org/role?q=%3Ctag%3E>"));assert.ok(md.includes("Private draft"));
});

test("storage failures retain current records, and unreadable originals require explicit replacement",()=>{
  let failure=true, saved=null;
  const store=M.createStore({getItem:()=>null,setItem:(_,text)=>{if(failure)throw Error("quota");saved=text;}});
  assert.equal(store.set([sample()]),false);assert.equal(store.error,"save");assert.equal(store.records.length,1);
  failure=false;assert.equal(store.retry(),true);assert.equal(M.parse(saved).length,1);
  let writes=0;const corrupt=M.createStore({getItem:()=>"not JSON",setItem:()=>writes++});
  corrupt.set([sample()]);assert.equal(writes,0);assert.equal(corrupt.blocked,true);
  corrupt.retry(true);assert.equal(writes,1);assert.equal(corrupt.blocked,false);
});

function memory(initial=[]) {
  let raw=M.backup(initial), fail=false;
  return {
    getItem:()=>raw,
    setItem:(_,text)=>{ if (fail) throw Error("quota"); raw=text; },
    fail(value=true){ fail=value; },
    list:()=>M.parse(raw)
  };
}

test("two tabs preserve independent additions, edits and deletions including retries",()=>{
  const storage=memory([sample("one"),sample("two")]);
  const a=M.createStore(storage),b=M.createStore(storage);
  assert.ok(a.set(M.upsert(a.records,sample("a"))));
  assert.ok(b.set(M.upsert(b.records,sample("b"))));
  assert.deepEqual(storage.list().map(r=>r.id),["one","two","a","b"]);
  assert.ok(a.set(M.remove(a.records,"one")));
  assert.ok(b.set(M.upsert(b.records,sample("two",{notes:"B's edit"}))));
  assert.deepEqual(storage.list().map(r=>r.id),["two","a","b"]);
  storage.fail();
  assert.equal(a.set(M.remove(a.records,"b")),false);
  storage.fail(false);
  assert.ok(b.set(M.upsert(b.records,sample("new"))));
  assert.ok(a.retry());
  assert.deepEqual(storage.list(),[sample("two",{notes:"B's edit"}),sample("a"),sample("new")]);
  assert.equal(b.set(M.upsert(b.records,sample("b",{notes:"Stale edit"}))),false);
  assert.equal(b.error,"conflict");
  assert.equal(storage.list().some(r=>r.id==="b"),false);
  assert.equal(b.retry(),false);
  assert.ok(b.reload());
  assert.deepEqual(b.records,a.records);
});

test("different changes to one ID, unreadable storage and concurrent limits fail closed",()=>{
  for (const action of [list=>M.remove(list,"one"),list=>M.upsert(list,sample("one",{notes:"Mine"}))]) {
    const storage=memory([sample("one")]);
    const a=M.createStore(storage),b=M.createStore(storage);
    assert.ok(a.set([sample("one",{notes:"Theirs"})]));
    const next=action(b.records);
    assert.equal(b.set(next),false);
    assert.equal(b.error,"conflict");
    assert.equal(b.retry(true),false);
    assert.deepEqual(b.records,next);
    assert.deepEqual(storage.list(),a.records);
  }
  const storage=memory(Array.from({length:99},(_,i)=>sample("role-"+i)));
  const a=M.createStore(storage),b=M.createStore(storage);
  assert.ok(a.set(M.upsert(a.records,sample("first"))));
  assert.equal(b.set(M.upsert(b.records,sample("second"))),false);
  assert.equal(b.error,"limit");
  assert.deepEqual(storage.list(),a.records);
  storage.setItem(M.STORAGE_KEY,"bad-1");
  assert.equal(a.set(M.remove(a.records,"first")),false);
  assert.ok(a.blocked);
  storage.setItem(M.STORAGE_KEY,"bad-2");
  assert.equal(a.retry(true),false,"Confirmation was for different unreadable content");
  assert.equal(storage.getItem(),"bad-2");
  storage.setItem(M.STORAGE_KEY,M.backup([sample("recovered")]));
  assert.ok(a.retry(true));
  assert.deepEqual(storage.list(),[sample("recovered")],"Never replace a newly recovered valid file");
});

test("a failed delete cannot erase a later edit on retry, and a failed read cannot authorize a write",()=>{
  const storage=memory([sample("a")]);
  const a=M.createStore(storage), b=M.createStore(storage);
  storage.fail();
  assert.equal(a.set([]),false);
  storage.fail(false);
  assert.ok(b.set([sample("a",{notes:"Changed during outage"})]));
  assert.equal(a.retry(),false);
  assert.equal(a.error,"conflict");
  assert.deepEqual(storage.list(),b.records);
  let readable=false;
  const c=M.createStore({getItem(){if (!readable) throw Error("permission");return storage.getItem();},setItem:storage.setItem});
  assert.equal(c.set([sample("c")]),false);
  assert.equal(c.retry(true),false);
  assert.deepEqual(storage.list(),b.records);
  readable=true;
  assert.ok(c.retry());
  assert.deepEqual(storage.list(),[...b.records,sample("c")]);
});

// Small event-capable DOM, running the real browser script rather than a copy of its logic.
function harness(options={}) {
  class Element {
    constructor(tag="div",id="") {this.tagName=tag;this.id=id;this.value="";this.textContent="";this.children=[];this.listeners={};this.dataset={};this.hidden=false;this.checked=false;this.disabled=false;this.files=[];this.className="";this.classList={toggle:()=>{},add:()=>{}};}
    append(...els){this.children.push(...els);} replaceChildren(...els){this.children=[...els];} setAttribute(k,v){this[k]=v;} focus(){} scrollIntoView(){} remove(){} click(){return this.dispatch("click");}
    addEventListener(name,fn){(this.listeners[name]??=[]).push(fn);} async dispatch(name){for(const fn of this.listeners[name]||[])await fn({preventDefault(){}});}
    reset(){for(const id of ["company","role","url","appliedAt","nextAt","notes"])els[id].value="";els.status.value="planned";}
  }
  const html=fs.readFileSync(path.join(__dirname,"../web/applications/index.html"),"utf8"),els={},all=[];
  for(const match of html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/g)) {
    const id=match[2].match(/\bid="([^"]+)"/)?.[1]||"",el=new Element(match[1],id);if(id)els[id]=el;
    for(const [attr,key] of [["data-i18n","i18n"],["data-language-link","languageLink"]]) {const value=match[2].match(new RegExp(attr+'="([^"]+)"'))?.[1];if(value)el.dataset[key]=value;}
    el.hidden=/\bhidden\b/.test(match[2]);all.push(el);
  }
  els.status.value="planned";els["filter-status"].value="all";
  const storage=options.storage??new Map(options.initialSaved===undefined?[]:[[M.STORAGE_KEY,options.initialSaved]]),writes=[];let failSave=!!options.failSave;
  const localStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>{if(failSave&&key===M.STORAGE_KEY)throw Error("quota");storage.set(key,value);writes.push({key,value});}};
  const document={getElementById:id=>{assert.ok(els[id],id);return els[id];},createElement:tag=>new Element(tag),querySelectorAll:selector=>all.filter(el=>selector==="[data-i18n]"?el.dataset.i18n:selector==="[data-language-link]"?el.dataset.languageLink:false),documentElement:{},body:new Element("body"),addEventListener(){}};
  const requests=[], listeners={};
  const sandbox={ApplicationsModel:M,document,localStorage,location:new URL("https://example.org/applications/"+(options.search??"")),history:{replaceState(){}},URL,URLSearchParams,Blob,TextEncoder,setTimeout:()=>{},crypto:{randomUUID:()=>`generated-${writes.length}-${Math.random()}`.replace(/\./g,"-")},window:{addEventListener(type,fn){listeners[type]=fn;},confirm:()=>options.confirm!==false},
    navigator:{locks:options.locks},
    fetch:async(url,init)=>{requests.push({url,init});return {ok:!options.offline,json:async()=>({jobs:options.jobs})};}
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../web/applications/applications.js"),"utf8"),sandbox);
  return {els,storage,writes,requests,listeners,links:all.filter(el=>el.dataset.languageLink),setFailure:value=>{failSave=value;},fill:(patch={})=>{const record=sample("ignored",patch);for(const key of ["company","role","url","status","appliedAt","nextAt","notes"])els[key].value=record[key];},event:(id,event="click")=>els[id].dispatch(event)};
}

test("actual UI keeps failed saves in memory, exports them and retries persistence",async()=>{
  const h=harness({failSave:true}); h.fill({company:"My entered company",notes:"Local note"});await h.event("record-form","submit");
  assert.equal(h.els["storage-warning"].hidden,false);assert.equal(h.els.records.children.length,1);
  await h.event("export-json");assert.equal(M.parse(h.els["export-text"].value)[0].company,"My entered company");
  h.setFailure(false);await h.event("storage-retry");assert.equal(M.parse(h.storage.get(M.STORAGE_KEY)).length,1);assert.equal(h.els["storage-warning"].hidden,true);
});

test("actual UI requires import confirmation, invalidates preview after editing, and preserves conflicts",async()=>{
  const h=harness(); h.fill({notes:"Keep local"});await h.event("record-form","submit");
  const existing=M.parse(h.storage.get(M.STORAGE_KEY))[0];
  h.els["import-text"].value=M.backup([{...existing,notes:"Replace local?"},sample("incoming")]);await h.event("preview");
  assert.equal(M.parse(h.storage.get(M.STORAGE_KEY)).length,1);assert.equal(h.els["import-preview"].hidden,false);
  await h.event("import-text","input");await h.event("confirm-import");assert.equal(M.parse(h.storage.get(M.STORAGE_KEY)).length,1);
  await h.event("preview");await h.event("confirm-import");const final=M.parse(h.storage.get(M.STORAGE_KEY));assert.equal(final.length,2);assert.equal(final[0].notes,"Keep local");
});

test("actual UI handles editing, undo, language changes and hostile text without HTML",async()=>{
  const h=harness();h.fill({company:"<img onerror=alert(1)>",notes:"Do not publish"});await h.event("record-form","submit");
  const card=h.els.records.children[0], actions=card.children.at(-1);assert.equal(card.children[1].textContent,"<img onerror=alert(1)>");
  await actions.children[0].click();h.els.notes.value="Edited note";await h.event("record-form","submit");assert.equal(M.parse(h.storage.get(M.STORAGE_KEY))[0].notes,"Edited note");
  const before=h.storage.get(M.STORAGE_KEY);await h.event("language");assert.equal(h.storage.get(M.STORAGE_KEY),before);assert.equal(h.els.save.textContent,"Save on this device");
  await h.els.records.children[0].children.at(-1).children[1].click();assert.equal(M.parse(h.storage.get(M.STORAGE_KEY)).length,0);
  await h.event("undo");assert.equal(M.parse(h.storage.get(M.STORAGE_KEY))[0].notes,"Edited note");
  assert.deepEqual(h.requests,[],"Manual tracking should work completely offline");
  const source=fs.readFileSync(path.join(__dirname,"../web/applications/applications.js"),"utf8");
  assert.ok(!/innerHTML|insertAdjacentHTML|XMLHttpRequest|sendBeacon/.test(source));
  assert.equal(source.match(/fetch\(/g).length,1,"Only the static jobs file may be loaded");
});

test("actual UI blocks replacing unreadable saved data when explicit confirmation is declined",async()=>{
  const h=harness({initialSaved:"broken JSON",confirm:false});h.fill();await h.event("record-form","submit");await h.event("storage-retry");
  assert.equal(h.storage.get(M.STORAGE_KEY),"broken JSON");assert.equal(h.els["storage-warning"].hidden,false);
  await h.event("export-json");assert.equal(M.parse(h.els["export-text"].value).length,1);
});

test("actual UI clears stale import previews when a newly selected file fails",async()=>{
  const h=harness();h.els["import-text"].value=M.backup([sample()]);await h.event("preview");assert.equal(h.els["import-preview"].hidden,false);
  h.els["import-file"].files=[{size:100,text:async()=>{throw Error("read failed");}}];await h.event("import-file","change");await h.event("confirm-import");
  assert.equal(h.els["import-preview"].hidden,true);assert.equal(h.els["import-text"].value,"");assert.equal(h.storage.get(M.STORAGE_KEY),undefined);
});

test("real controller serializes saves, preserves active edits and offers conflict export and reload",async()=>{
  const storage=new Map(), seen=[];
  let queue=Promise.resolve();
  const locks={request(key,callback){seen.push(key);return queue=queue.then(callback);}};
  const a=harness({storage,locks}),b=harness({storage,locks});
  a.fill({company:"Tab A"}); b.fill({company:"Tab B"});
  await Promise.all([a.event("record-form","submit"),b.event("record-form","submit")]);
  assert.deepEqual(seen,[M.STORAGE_KEY,M.STORAGE_KEY]);
  assert.deepEqual(M.parse(storage.get(M.STORAGE_KEY)).map(r=>r.company),["Tab A","Tab B"]);
  a.listeners.storage({key:M.STORAGE_KEY});
  assert.equal(a.els.records.children.length,2);
  for(const page of [a,b]) await page.els.records.children[0].children.at(-1).children[0].click();
  a.els.notes.value="Saved in A";
  await a.event("record-form","submit");
  b.els.notes.value="Unsaved B";
  b.listeners.storage({key:M.STORAGE_KEY});
  b.listeners.focus();
  await b.event("record-form","submit");
  assert.equal(M.parse(storage.get(M.STORAGE_KEY))[0].notes,"Saved in A");
  assert.equal(b.els["storage-reload"].hidden,false);
  await b.event("storage-export");
  assert.equal(M.parse(b.els["export-text"].value)[0].notes,"Unsaved B");
  await b.event("storage-reload");
  assert.equal(b.els["storage-warning"].hidden,true);
  await b.event("export-json");
  assert.equal(M.parse(b.els["export-text"].value)[0].notes,"Saved in A");
});

const listing={id:"test-job",company:"Public fixture",title:"Test role",status:"approved",consent:true,expiresAt:"2099-12-31",applyUrl:"https://example.org/jobs/role"};
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test("job links fetch only the anonymous catalog and require explicit prefill and save",async()=>{
  const h=harness({search:"?job=test-job&lang=en&company=untrusted&url=https://wrong.example",jobs:[listing]});
  await settle();
  assert.equal(h.requests.length,1);
  const {url,init}=h.requests[0];
  assert.equal(url,"../data.json");
  assert.equal(init.credentials,"omit");
  assert.equal(init.referrerPolicy,"no-referrer");
  assert.equal(init.mode,"same-origin");
  assert.equal(init.method??"GET","GET");
  assert.equal(init.body,undefined);
  assert.equal(h.els["fill-job"].hidden,false);
  assert.equal(h.els.company.value,"");
  assert.ok(h.links.every(link=>new URL(link.href).searchParams.get("lang")==="en"));
  await h.event("fill-job");
  assert.equal(h.els.company.value,listing.company);
  assert.equal(h.els.role.value,listing.title);
  assert.equal(h.els.url.value,listing.applyUrl);
  assert.equal(h.els.status.value,"planned");
  assert.equal(h.storage.size,0);
  h.els.company.value="Manual edit";
  await h.event("fill-job");
  assert.equal(h.els.company.value,"Manual edit");
  await h.event("record-form","submit");
  assert.equal(M.parse(h.storage.get(M.STORAGE_KEY))[0].company,"Manual edit");
  assert.equal(h.requests.length,1);
});

test("unknown, unapproved, withdrawn, expired and invalid jobs cannot overwrite user input",async()=>{
  for(const patch of [{id:"different"},{status:"withdrawn"},{status:"pending"},{consent:false},{expiresAt:"2020-12-20"},{expiresAt:"2099-02-29"},{applyUrl:"javascript:alert(1)"},{applyUrl:"https://a:b@example.org/"},{company:""}]){
    const h=harness({search:"?job=test-job",jobs:[{...listing,...patch}]});
    h.fill({company:"Existing draft"});
    await settle();
    assert.equal(h.els["fill-job"].hidden,true);
    await h.event("fill-job");
    assert.equal(h.els.company.value,"Existing draft");
    assert.equal(h.storage.size,0);
  }
  assert.ok(M.publicJob([listing],listing.id,listing.expiresAt));
  assert.equal(M.publicJob([listing],listing.id,"2100-01-01"),null);
});
