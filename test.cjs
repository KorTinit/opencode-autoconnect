const assert = require("node:assert/strict")
const fs = require("node:fs")
const vm = require("node:vm")
const core = require("./gui/core")
const {prefix} = core
const hosts = ["example.org","lan.example.org","other.example.org"]
const urls = hosts.map(h=>"https://"+h)
const status = [200,200,200], delay = [65,4,22], pid = [1,1,2]
const prompts = [], tasks = [], toasts = [], timers = new Map(), secrets = new Map()
const contracts = {}, handlers = {}, commands = {}, calls = []
let now = 1000000
const generating = new Set()
let entries, slot, saved = [], current = "local", popup, menu, source, dispose, page, opened
const services = {
  Sessions:{List:({server})=>[{busy:generating.has(server)}]},
  // Simulate a missed Store.Changed signal across plugin halves.
  Store:{Value:()=>({Get:()=>saved, Set:v=>{saved=v},Changed:{Connect(){}}})},
  Secrets:{Available:()=>true,GetAsync:async k=>secrets.get(k),SetAsync:async(k,v)=>{secrets.set(k,v);return true},
    DeleteAsync:async k=>secrets.delete(k)},
  Contracts:{Provide:(k,v)=>{contracts[k]=v;handlers[k]?.()},Use:k=>({Get:()=>contracts[k],Changed:{Connect:f=>handlers[k]=f}})},
  Http:{FetchAsync:async req=>{
    const i=urls.findIndex(u=>u+"/api/info"===req.url)
    calls.push([i,req.basicAuth?.password])
    return {status:req.basicAuth?status[i]:401,json:{hostname:"test",version:"2.6.4",pid:pid[i]}}
  }},
  I18n:{Locale:()=>({id:"en"})},
  Servers:{Current:()=>current,Connect:k=>current=k,Changed:{Connect(){}}},
  Popover:{Toggle:m=>popup=popup?null:m.id,Close:()=>popup=null,IsOpen:id=>popup===id},
  Dialog:{Open:k=>opened=k,IsOpen:k=>opened===k,Close:()=>opened=null,SelectAsync:async()=>prompts.shift()},
  Toast:{Error:(_,m)=>toasts.push(m),Success(){}}
}
const ctx = {
  CreateEditor:()=>{let text="";return {SetText:v=>text=v,Text:()=>text}},
  AddDialog:d=>{page=d;return {Refresh(){}}},
  AddPopover:d=>{menu=d;return {Refresh(){}}},
  GetService:k=>services[k],Disposing:{Connect:f=>dispose=f},
  AddCommand:c=>commands[c.id]=c.run,AddSettingsPage:s=>assert.equal(s.page,"servers"),
  AddSlot:s=>{slot=s;return {Refresh(){}}},
  AddServerSource:spec=>{source=spec;return {SetEntries:rows=>entries=rows}}
}
function boot() {
  let manager
  for (const file of ["app","manager","init"]) {
    const sandbox = {module:{},Date:{now:()=>now},require:n=>n==="@opencode/plugin"?{defineApp:f=>f,defineWindow:f=>f}:
      n==="./manager.js"?manager:n==="@opencode/ui"?new Proxy({icon:name=>({name}),text:text=>({text})},
      {get:(obj,key)=>obj[key]||((p,c)=>({...p,c}))}):
      {...core,probe:async (h,r,p)=>{
        const answer=await core.probe(h,r,p)
        if(answer.ms!=null) answer.ms=delay[urls.indexOf(r.url)]
        return answer
      }},task:{spawn:f=>tasks.push(f())},
      setInterval(){},clearInterval(){},setTimeout:(f,ms)=>{timers.set(f,ms);return f},clearTimeout:f=>timers.delete(f)}
    vm.runInNewContext(fs.readFileSync(__dirname+"/gui/"+file+".js","utf8"),sandbox)
    if(file==="manager")manager=sandbox.module.exports
    else sandbox.module.exports(ctx)
  }
}
const trigger=()=>slot.render().c[0]
async function drain(){while(tasks.length)await tasks.shift()}
async function tick(){for(const f of [...timers.keys()]){timers.delete(f);f()}await drain()}
const panelItem=id=>flatten(menu.render()).find(x=>x.key===id)
async function press(id,...args){
  prompts.push(...args)
  if(!popup)await trigger().onPress()
  if(id){
    assert.equal(popup,"routes")
    const el=panelItem(id)
    if(el.onChange)await el.onChange({checked:!el.checked})
    else await el.onPress()
  }
  await drain()
}
function flatten(el){return [el,...(el.c||[]).flatMap(flatten)]}
const item=k=>flatten(page.render()).find(x=>x.key===k)
const fill=fields=>Object.entries(fields).forEach(([k,v])=>item(k).editor.SetText(v))
async function click(k){await item(k).onPress();await drain()}
async function save(fields){fill(fields);await click("save");await tick()}
async function main(){
  for (const u of ["http://lan","https://a@b","https://x/path","https://x?y","https://a:70000","https://127.1"])assert.equal(core.origin(u),null)
  boot()
  assert.equal(trigger().c[0].name,"globe")
  assert.equal(calls.length,0)
  await press(null)
  assert(item("password").secure)
  status[0]=401
  await save({name:"One",route:"WAN",url:urls[0],password:"test-one"})
  assert.equal(item("url").editor.Text(),urls[0])
  assert.equal(item("name").editor.Text(),"One")
  status[0]=200
  await save({password:"test-one"})
  assert.equal(entries.length,1)
  const first=entries[0].id
  assert.equal(item("connect").text,"Go to server")
  await click("connect")
  assert.equal(current,prefix+first)
  assert.equal(trigger().c[1].text,"65")
  services.I18n.Locale=()=>({id:"ru"})
  await press("measure")
  assert.equal(popup,"routes")
  assert.equal(menu.render().fill,"bg-base")
  assert.equal(menu.render().border,"border-base")
  assert.equal(panelItem("measure").icon,"refresh")
  assert.equal(panelItem("measure").text,undefined)
  assert.equal(panelItem("automatic").label,"Переходить на самый быстрый")
  assert.equal(panelItem("automatic").checked,true)
  assert([...timers.values()].includes(0))
  await tick()
  services.I18n.Locale=()=>({id:"en"})
  await press("manage",first)
  await click("add")
  assert(!item("password"))
  const before = calls.length
  fill({route:"Home",url:"http://10.0.0.1:8080"})
  await click("save")
  assert(flatten(page.render()).some(el=>el.text?.includes("HTTP is not encrypted")))
  assert.equal(calls.length,before)
  assert.equal(item("route").editor.Text(),"Home")
  fill({route:"Home",url:urls[1]})
  const fetch = services.Http.FetchAsync
  for (const [error,expected] of [["invalid peer certificate: UnknownIssuer",/does not trust/],["timed out",/timed out/],["Connection refused",/Connection refused/]]) {
    services.Http.FetchAsync = async()=>({status:0,error})
    await click("save")
    assert(flatten(page.render()).some(el=>expected.test(el.text)))
    assert.equal(item("url").editor.Text(),urls[1])
  }
  services.Http.FetchAsync = fetch
  assert.equal(calls.filter(([i,p])=>i===1 && p).length,0)
  pid[1]=7
  await save({})
  assert(flatten(page.render()).some(el=>el.text?.includes("different servers")))
  pid[1]=1
  await save({})
  assert.equal(entries[0].label,"WAN")
  assert([...timers.values()].includes(2000))
  now+=2000;await tick()
  assert.equal(entries[0].label,"Home")
  assert(!item("connect"))
  assert.equal(item("close").variant,"primary")
  await click("rename");await save({name:"Renamed"})
  assert.equal(entries[0].name,"Renamed")
  await click("edit1");await save({route:"LAN"})
  await click("close")
  assert.equal(entries[0].label,"LAN")
  await press("r0");await tick()
  assert([...timers.values()].includes(5000))
  now+=4000;await tick();await tick()
  assert.equal(entries[0].label,"WAN","manual choice survives repeated probes")
  now+=1000;await tick()
  now+=2000;await tick()
  assert.equal(entries[0].label,"LAN","speed comparison resumes after five seconds")
  await press("automatic")
  assert.equal(popup,"routes")
  assert.equal(panelItem("automatic").checked,false)
  await press("r0");await tick()
  assert.equal(popup,null)
  now+=600000;await tick();await tick()
  assert.equal(entries[0].label,"WAN")
  dispose();boot();await drain()
  assert.equal(entries[0].label,"WAN","remember manual route across restart")
  status[0]=503;await tick();await tick()
  assert.equal(entries[0].label,"LAN","fixed mode still fails over")
  status[0]=200;delay[1]=200;now+=600000;await tick();await tick()
  assert.equal(entries[0].label,"LAN")
  await press("automatic");await tick();await tick()
  assert.equal(entries[0].label,"WAN","reenabling compares immediately")
  now+=61000
  for (const [a,b] of [[40,31],[150,130]]) {
    delay[0]=a;delay[1]=b;await tick();await tick()
    assert.equal(entries[0].label,"WAN","both improvement thresholds are required")
  }
  delay[0]=40;delay[1]=2;await tick();await tick()
  assert.equal(entries[0].label,"LAN")
  await press("r0");await tick()
  now+=301000
  await tick();delay[1]=38;await tick()
  assert.equal(entries[0].label,"WAN","one fast sample is not enough")
  delay[1]=4;await tick()
  await press("r1");await tick()
  assert(flatten(menu.render()).some(i=>i.text==="4 ms"))
  assert.equal(entries[0].label,"LAN")
  await press("manage","add")
  await save({name:"Two",route:"Remote",url:urls[2],password:"test-two"})
  assert.equal(entries.length,2)
  const second=entries[1].id
  await click("close");await press(second)
  assert.equal(current,prefix+second)
  assert.equal(trigger().c[1].text,"22")
  dispose();boot();await drain()
  assert.equal(entries[0].id,first)
  assert.equal(entries[0].label,"LAN")
  generating.add(prefix+first)
  status[1]=503;source.reconnect(first);await tick();await tick()
  assert.equal(entries[0].label,"WAN")
  assert.equal(entries[1].label,"Remote")
  status[1]=200;await tick()
  await tick()
  assert.equal(entries[0].label,"WAN","wait for an active answer")
  generating.delete(prefix+first)
  generating.add(prefix+second)
  await tick()
  assert.equal(entries[0].label,"LAN","a newly reachable route wins when this server is idle")
  delay[1]=200;await tick();await tick()
  assert.equal(entries[0].label,"LAN","automatic cooldown")
  now+=61000;await tick();await tick()
  assert.equal(entries[0].label,"WAN")
  await press("manage",first);await click("delete1");await save({})
  assert.equal(JSON.parse(secrets.get(first)).routes.length,1)
  await click("remove");await save({})
  assert.equal(entries.length,1);assert(!secrets.has(first))
  assert(!JSON.stringify([saved,contracts]).includes("test-"))
  for(const [i,p] of calls) {assert(i>=0); if(p)assert.equal(p,i===2?"test-two":"test-one")}
  assert.equal(toasts.length,0)
  dispose();assert.equal(timers.size,0)
  console.log("OK: empty install, consent, mismatch, independent credentials, switch, restart, failover, deletion")
}
main().catch(e=>{console.error(e);process.exitCode=1})
