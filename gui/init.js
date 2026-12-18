const plugin = require("@opencode/plugin")
const ui = require("@opencode/ui")
const {prefix} = require("./core.js")
const createManager = require("./manager.js")

module.exports = plugin.defineWindow(ctx=>{
  const servers = ctx.GetService("Servers")
  const popover = ctx.GetService("Popover")
  const toast = ctx.GetService("Toast")
  const i18n = ctx.GetService("I18n")
  const contracts = ctx.GetService("Contracts")
  const monitor = contracts.Use("opencode-autoconnect.state")
  const control = contracts.Use("opencode-autoconnect")
  const t = (en,ru)=>i18n.Locale().id === "ru" ? ru : en
  const all = ()=>monitor.Get()?.servers || []
  const current = ()=>all().find(s=>prefix+s.id === servers.Current())
  const fail = text=>toast.Error("AutoConnect",text)
  const addServer = ()=>t("Add server…","Добавить сервер…")
  const manage = ()=>t("Manage servers…","Управление серверами…")
  const offline = ()=>t("No response","Нет ответа")
  const reading = r=>r.ms != null ? r.ms+t(" ms"," мс") : r.auth ? t("Access denied","Нет доступа") : offline()
  const anchor = "autoconnect-picker"
  function request(s,target) {
    if (target>=0 && target===s.current) return
    if (!control.Get()?.request(s.id,s.version,target)) fail(t("Reopen the menu and retry.","Откройте меню заново."))
  }
  const manager = createManager(ctx,{t,all,control,monitor,reading,request})
  function pick() {
    if (!all().length) return manager.add()
    popover.Toggle({id:"routes",anchorKey:anchor,triggerKey:anchor,align:"end",side:"bottom",gap:5})
  }
  function item(key,title,detail,icon,onPress) {
    return ui.row({key,w:"full",h:30,px:8,gap:8,align:"center",radius:5,role:"button",
      label:title,focusable:true,cursor:"pointer",hover:"surface-hover",press:"surface-press",
      onPress:()=>{popover.Close();return onPress()}},[
      icon ? ui.icon(icon,{size:14}) : ui.row({w:14},[]),
      ui.text(title,{size:13,grow:1,shrink:true,minW:0,truncate:true}),
      ui.text(detail,{size:12,color:"text-muted",truncate:true,maxW:105})
    ])
  }
  const panel = ctx.AddPopover({id:"routes",width:280,render(){
    const s = current()
    const items = []
    if (s) {
      const refresh = t("Refresh latency","Обновить задержку")
      const label = t("Switch to fastest route","Переходить на самый быстрый")
      items.push(ui.row({w:"full",align:"center",pl:8,pr:3,h:30},[
        ui.text(s.name,{size:13,weight:"semibold",grow:1,shrink:true,truncate:true}),
        ui.iconButton({key:"measure",icon:"refresh",label:refresh,help:refresh,size:"small",onPress:()=>request(s,-1)})
      ]))
      s.routes.forEach((r,i)=>items.push(item("r"+i,r.name,reading(r),i===s.current?"check":null,()=>request(s,i))))
      items.push(ui.divider({w:"full",my:4}),ui.row({w:"full",px:8,h:34,align:"center",gap:8},[
        ui.text(label,{size:13,grow:1,shrink:true,wrap:true}),
        ui.switch({key:"automatic",label,checked:s.automatic,disabled:s.current<0,onChange:event=>{
          if (!control.Get()?.automatic(s.id,s.version,event.checked))
            fail(t("Reopen the menu and retry.","Откройте меню заново."))
        }})
      ]))
    }
    const others = all().filter(x=>x.id!==s?.id)
    if (others.length) items.push(ui.text(t("Servers","Серверы"),{size:12,color:"text-muted",px:8,py:6}))
    for (const x of others) items.push(item(x.id,x.name,x.routes[x.current]?.name || offline(),"server",()=>servers.Connect(prefix+x.id)))
    items.push(ui.divider({w:"full",my:4}),item("manage",manage(),"","server",manager.list))
    return ui.col({w:280,minW:280,maxH:430,scrollY:true,pad:5,
      fill:"bg-base",border:"border-base",radius:9,shadow:"floating"},items)
  }})
  function redraw() {
    slot.Refresh()
    if (popover.IsOpen("routes")) panel.Refresh()
  }
  const slot = ctx.AddSlot({id:"indicator",at:"titlebar.end",render(){
    const s = current()
    const r = s?.routes[s.current]
    const ms = r?.ms
    const color = ms == null ? "text-muted" : ms<100 ? "status-success" : ms<250 ? "status-warning" : "status-danger"
    const help = s ? s.name+" · "+(r ? r.name+" · "+reading(r) : offline()) :
      "AutoConnect · "+(all().length ? manage() : addServer())
    const trigger = ui.row({key:anchor,role:"button",focusable:true,menuTrigger:true,cursor:"pointer",
      center:true,gap:5,w:s?56:32,h:26,radius:6,hover:"surface-hover",press:"surface-press",label:help,help,
      onPress:async()=>{try {await pick()} catch {fail(manage())}}},s ? [
        ui.row({w:7,h:7,radius:4,fill:color},[]),
        ui.text(ms==null?"—":String(ms),{size:12,weight:"medium",color})
      ]:[ui.icon("globe",{size:16})])
    return ui.row({key:"autoconnect-title",center:true},[trigger])
  }})
  ctx.AddSettingsPage({id:"profiles",page:"servers",title:"AutoConnect",render:()=>ui.col({gap:10,w:"full"},[
    ui.row({gap:7,align:"center"},[ui.icon("globe",{size:15}),ui.text(t("AutoConnect plugin","Плагин AutoConnect"),{size:14,weight:"semibold"})]),
    ui.row({gap:8,wrap:true},[
      ui.button({text:addServer(),onPress:manager.add}),
      ui.button({text:manage(),onPress:manager.list})
    ])
  ])})
  ctx.AddCommand({id:"manage",title:"AutoConnect · "+manage(),requiresSession:false,run:manager.list})
  let previous = all()
  monitor.Changed.Connect(()=>{
    const next = all()
    for (const s of next) {
      const old = previous.find(x=>x.id===s.id)
      if (s.error==="mismatch" && old?.error!==s.error) fail(t("Routes reach different servers.","Маршруты ведут к разным серверам."))
      if (s.error==="unavailable" && old?.error!==s.error) fail(offline())
      if (s.error==="storage" && old?.error!==s.error) fail(t("Keychain unavailable","Хранилище паролей недоступно"))
    }
    previous = next
    redraw()
  })
  servers.Changed.Connect(redraw)
})
