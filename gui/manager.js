const ui = require("@opencode/ui")
const {prefix,origin,validName,valid,load,probe,same,best} = require("./core.js")

module.exports = function createManager(ctx,{t,all,control,monitor,reading,request}) {
  const index = ctx.GetService("Store").Value("profiles",[])
  const secrets = ctx.GetService("Secrets")
  const http = ctx.GetService("Http")
  const servers = ctx.GetService("Servers")
  const dialog = ctx.GetService("Dialog")
  const name = ctx.CreateEditor("")
  const route = ctx.CreateEditor("")
  const address = ctx.CreateEditor("")
  const password = ctx.CreateEditor("")
  const page = "manager"
  const storage = ()=>t("Check the OS keychain and profile size.","Проверьте доступ к хранилищу ОС и размер профиля.")
  const changed = ()=>t("Profile changed. Reopen it.","Профиль изменён. Откройте его заново.")
  const addTitle = ()=>t("Add server","Добавить сервер")
  const addRoute = ()=>t("Add route","Добавить маршрут")
  const rename = ()=>t("Rename","Переименовать")
  const updatePassword = ()=>t("Update password","Изменить пароль")
  const removeTitle = ()=>t("Remove server","Удалить сервер")
  const deleteRoute = ()=>t("Remove route","Удалить маршрут")
  const titles = {new:addTitle,add:addRoute,rename,password:updatePassword,
    edit:()=>t("Edit route","Изменить маршрут"),remove:removeTitle,delete:deleteRoute}
  let state
  function refresh() { view.Refresh() }
  function clear() {
    state = null
    for (const field of [name,route,address,password]) field.SetText("")
  }
  function close() { clear(); dialog.Close() }
  function show(next) {
    clear()
    state = next
    if (next.p) {
      name.SetText(next.p.name)
      const r = next.p.routes[next.i]
      if (r) { route.SetText(r.name); address.SetText(r.url) }
    }
    if (!dialog.IsOpen(page)) dialog.Open(page)
    refresh()
  }
  function form(mode,i=-1) {
    show({mode,i,p:state.p,id:state.id,version:state.version})
  }
  function back() {
    if (state.p && state.mode!=="card") form("card")
    else close()
  }
  async function open(s) {
    const pending = {mode:"loading"}
    show(pending)
    try {
      const p = await load(secrets,s.id)
      if (state===pending) show({mode:"card",p,id:s.id,version:s.version})
    } catch {
      if (state===pending) {pending.mode="failed";refresh()}
    }
  }
  async function list() {
    const rows = all()
    const id = await dialog.SelectAsync({title:"AutoConnect",options:[
      ...rows.map(s=>({value:s.id,label:s.name,description:s.routes[s.current]?.name || "—"})),
      {value:"add",label:"+ "+addTitle()}
    ]})
    if (id==="add") return show({mode:"new"})
    const s = rows.find(x=>x.id===id)
    if (s) await open(s)
  }
  function check(condition,message) { if (!condition) throw new Error(message) }
  function networkError(reason) {
    const detail = String(reason || "").replace(/https?:\/\/\S+/gi,"[URL]").replace(/[\r\n]+/g," ").slice(0,240)
    let message = t("No HTTPS response. Check the network and certificate.","Нет ответа по HTTPS. Проверьте сеть и сертификат.")
    if (/unknown.?issuer|self.signed|untrusted|unknown ca/i.test(detail))
      message = t("Desktop does not trust the issuer. Check Trusted Root Certification Authorities and fully restart Desktop.",
        "Desktop не доверяет издателю. Проверьте «Доверенные корневые центры сертификации» и полностью перезапустите Desktop.")
    else if (/certificate|certvalid|certnot|tls|ssl/i.test(detail))
      message = t("TLS handshake failed. Check certificate validity, address and system clock.",
        "Ошибка TLS. Проверьте адрес, срок действия сертификата и время на ПК.")
    else if (/timeout|timed out|deadline/i.test(detail))
      message = t("Connection timed out. Check LAN access, VPN and proxy.","Время ожидания истекло. Проверьте доступ из локальной сети, VPN и прокси.")
    else if (/refused|10061/i.test(detail))
      message = t("Connection refused. Check the HTTPS port.","Соединение отклонено. Проверьте порт HTTPS.")
    return detail ? message+"\n"+detail : message
  }
  async function verify(p,i,x) {
    const candidate = p.routes[i]
    let response
    try { response = await http.FetchAsync({url:candidate.url+"/api/info",timeout:4}) }
    catch (e) { throw new Error(networkError(e?.message || e)) }
    if (!response?.status) throw new Error(networkError(response?.error))
    check(response.status===401,t("Expected a password challenge (401). Received HTTP ",
      "Ожидался запрос пароля (401). Сервер ответил HTTP ")+response.status+".")
    if (state!==x) return
    const results = await Promise.all(p.routes.map(r=>probe(http,r,p.password)))
    check(!results[i].auth,t("Password rejected. Check the password and address.","Вход отклонён. Проверьте пароль и адрес."))
    check(results[i].ms!=null,t("Server did not respond.","Сервер не ответил."))
    if (x.mode!=="new") {
      let reference = best(results,i)>=0
      if (!reference && x.mode==="edit") {
        const old = await probe(http,x.p.routes[i],p.password)
        results.push(old)
        reference = old.ms!=null
      }
      check(reference,t("A saved route must be online for verification.","Для сверки нужен доступный сохранённый маршрут."))
    }
    check(same(results),t("The routes reach different servers.","Маршруты ведут к разным серверам."))
  }
  async function submit() {
    const x = state
    if (!x || x.busy) return
    const {mode,i=-1} = x
    const p = x.p ? JSON.parse(JSON.stringify(x.p)) : {routes:[]}
    x.busy = true
    x.error = ""
    refresh()
    try {
      const serverName = name.Text().trim()
      const label = route.Text().trim()
      const url = origin(address.Text())
      if (mode==="new" || mode==="rename") {
        check(validName(serverName) && !all().some(s=>s.id!==x.id && s.name.toLowerCase()===serverName.toLowerCase()),
          t("Choose a unique server name (1–32 characters).","Введите уникальное имя сервера (1–32 символа)."))
        p.name = serverName
      }
      if (mode==="new" || mode==="password") {
        p.password = password.Text()
        check(p.password,t("Enter the server password.","Введите пароль сервера."))
      }
      if (mode==="password") {
        const results = await Promise.all(p.routes.map(r=>probe(http,r,p.password)))
        check(best(results)>=0 && same(results) && !results.some(r=>r.auth),
          t("Check the password and route availability.","Проверьте пароль и доступность маршрутов."))
      }
      if (["new","add","edit"].includes(mode)) {
        check(!/^http:\/\//i.test(address.Text().trim()),
          t("HTTP is not encrypted. AutoConnect requires a working HTTPS endpoint, even on a local network.",
            "HTTP не шифрует пароль и переписку. Даже в локальной сети для AutoConnect нужен адрес с настроенным HTTPS."))
        check(validName(label) && !p.routes.some((r,k)=>k!==i && r.name.toLowerCase()===label.toLowerCase()),
          t("Choose a unique route name (1–32 characters).","Введите уникальное название маршрута (1–32 символа)."))
        check(url,t("Enter an HTTPS address without a path.","Введите HTTPS-адрес без пути, например https://server.example.org."))
        check(!p.routes.some((r,k)=>k!==i && r.url===url),
          t("This address is already in the route list.","Этот адрес уже есть в списке маршрутов."))
        const at = i<0 ? p.routes.length : i
        check(at<8,t("Limit: eight routes per server.","Максимум 8 маршрутов на сервер."))
        const modified = p.routes[at]?.url!==url
        p.routes[at] = {name:label,url}
        if (modified) await verify(p,at,x)
      }
      if (mode==="delete") {
        const live = all().find(s=>s.id===x.id)
        check(p.routes.length>1,t("Keep at least one route.","Оставьте хотя бы один маршрут."))
        check(live && live.current!==i && live.pending<0,t("Switch to another route first.","Сначала переключитесь на другой маршрут."))
        p.routes.splice(i,1)
      }
      if (state!==x) return
      check(!x.id || index.Get().some(r=>r.id===x.id && r.version===x.version),changed())
      const id = x.id || "s"+Date.now().toString(36)+Math.random().toString(36).slice(2,10)
      const version = (x.version || 0)+1
      if (mode==="remove") {
        check(await secrets.DeleteAsync(id),storage())
        index.Set(index.Get().filter(r=>r.id!==id))
      } else {
        check(valid(p) && await secrets.SetAsync(id,JSON.stringify(p)),storage())
        const rows = index.Get()
        index.Set(x.id ? rows.map(r=>{
          if (r.id!==id) return r
          const fixed = r.fixed ?? -1
          return {...r,version,fixed:mode==="delete" && fixed>i ? fixed-1 : fixed}
        }) : [...rows,{id,version}])
      }
      control.Get()?.sync()
      if (state!==x) return
      if (mode==="remove") close()
      else show({mode:"card",id,version,p})
    } catch (e) {
      if (state===x) {x.error = e.message || storage(); x.busy=false; refresh()}
    }
  }
  const title = text=>ui.text(text,{size:16,weight:"semibold",color:"text-strong",truncate:true})
  const hint = text=>ui.text(text,{size:12,lineHeight:17,color:"text-muted",wrap:true})
  const action = (key,icon,label,onPress)=>ui.iconButton({key,icon,label,help:label,size:"small",onPress})
  function field(key,label,editor,placeholder,secure=false) {
    return ui.col({w:"full",gap:5},[
      ui.text(label,{size:13,weight:"medium"}),
      ui.field({key,label,editor,placeholder,secure,w:"full",readOnly:!!state.busy,onSubmit:submit})
    ])
  }
  function card() {
    const {p,id,version} = state
    const here = servers.Current()===prefix+id
    const s = all().find(r=>r.id===id && r.version===version)
    const rows = p.routes.map((r,i)=>{
      const active = s?.current===i
      const latency = s?.routes[i]
      return ui.row({key:"row"+i,w:"full",align:"center",gap:6,pad:8,radius:6,fill:active?"surface-selected":"surface-2"},[
        ui.col({grow:1,shrink:true,minW:0,gap:3,role:"button",focusable:true,help:r.url,
          cursor:"pointer",onPress:()=>{if(s && !active)request(s,i)}},[
          ui.text((active?"✓  ":"")+r.name,{size:13,weight:"medium",truncate:true}),
          ui.text(r.url,{size:11,color:"text-muted",truncate:true,dir:"ltr"})
        ]),
        ui.text(latency ? reading(latency) : "…",{size:12,color:active?"status-success":"text-muted"}),
        action("edit"+i,"edit",t("Edit name and address","Изменить название и адрес"),()=>form("edit",i)),
        action("delete"+i,"trash",deleteRoute(),()=>form("delete",i))
      ])
    })
    return [
      ui.row({w:"full",gap:8,align:"center"},[ui.icon("server",{size:17}),title(p.name),
        action("rename","edit",rename(),()=>form("rename")),ui.spacer(),
        ui.button({key:"password",icon:"lock",text:t("Password","Пароль"),size:"small",onPress:()=>form("password")})]),
      ui.row({w:"full",align:"center"},[ui.text(t("Routes","Маршруты")+" · "+rows.length,{size:13,weight:"medium"}),
        ui.spacer(),action("add","plus",addRoute(),()=>form("add"))]),
      ui.col({w:"full",gap:5,maxH:276,scrollY:true},rows),
      hint(t("Click a route to switch. A check mark shows the active route.","Нажмите на маршрут для переключения. Текущий отмечен галочкой.")),
      ui.divider({w:"full"}),
      ui.row({w:"full",align:"center",gap:6,wrap:true},[
        ui.button({key:"remove",text:removeTitle(),variant:"ghost",icon:"trash",size:"small",onPress:()=>form("remove")}),
        ui.spacer(),
        ui.button({key:"close",text:t("Done","Готово"),variant:here?"primary":"neutral",onPress:close}),
        ...here ? [] : [ui.button({key:"connect",text:t("Go to server","Перейти к серверу"),variant:"primary",
          help:t("Show this server on Home","Показать этот сервер на главной странице"),disabled:!s || s.current<0,
          onPress:()=>{close();servers.Connect(prefix+id)}})]
      ])
    ]
  }
  function content() {
    const {mode,p,i,busy,error} = state
    if (mode==="loading") return [hint(t("Loading…","Загрузка…"))]
    if (mode==="failed") return [hint(storage()),ui.button({text:t("Close","Закрыть"),onPress:close})]
    if (mode==="card") return card()
    const out = [title(titles[mode]())]
    const destructive = mode==="delete" || mode==="remove"
    if (p) out.push(hint(p.name))
    if (mode==="new" || mode==="rename") out.push(field("name",t("Server name","Имя сервера"),name,t("Work","Работа")))
    if (["new","add","edit"].includes(mode)) {
      out.push(field("route",t("Route name","Название маршрута"),route,t("Home or Internet","Дом или Интернет")),
        field("url",t("HTTPS address","HTTPS-адрес"),address,"https://server.example.org"))
    }
    if (mode==="password") out.push(hint(p.routes.map(r=>r.url).join("\n")))
    if (mode==="new" || mode==="password") out.push(field("password",t("Server password","Пароль сервера"),password,"••••••••",true))
    if (mode==="remove") out.push(hint(t("Remove all saved routes and the password? Chats stay on the server.",
      "Удалить все сохранённые маршруты и пароль? Чаты останутся на сервере.")))
    if (mode==="delete") out.push(hint(p.routes[i].name+" · "+p.routes[i].url))
    if (["new","add","edit"].includes(mode)) out.push(hint(t("Use only a trusted address. It will receive the server password during verification.",
      "Указывайте только доверенный адрес. При проверке на него будет отправлен пароль сервера.")))
    if (error) out.push(ui.text(error,{size:12,color:"status-danger",wrap:true,role:"status"}))
    out.push(ui.row({w:"full",gap:8,justify:"end"},[
      ui.button({key:"cancel",text:t("Cancel","Отмена"),disabled:!!busy,onPress:back}),
      ui.button({key:"save",variant:destructive?"danger":"primary",disabled:!!busy,loading:!!busy,
        text:destructive?t("Remove","Удалить"):mode==="rename"?t("Save","Сохранить"):t("Check and save","Проверить и сохранить"),onPress:submit})
    ]))
    return out
  }
  const view = ctx.AddDialog({id:page,title:"AutoConnect",onDismiss:clear,
    render:()=>state ? ui.col({w:"full",pad:18,gap:13},content()) : null})
  monitor.Changed.Connect(()=>{if(state?.mode==="card")refresh()})
  servers.Changed.Connect(()=>{if(state?.mode==="card")refresh()})
  return {list,add:()=>show({mode:"new"})}
}
