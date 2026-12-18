const plugin = require("@opencode/plugin")
const {prefix,load,probe,same,best} = require("./core.js")

module.exports = plugin.defineApp(ctx => {
  const index = ctx.GetService("Store").Value("profiles",[])
  const secrets = ctx.GetService("Secrets")
  const http = ctx.GetService("Http")
  const contracts = ctx.GetService("Contracts")
  const sessions = ctx.GetService("Sessions")
  const profiles = new Map()
  let closed = false
  let revision = ""
  let watcher
  const source = ctx.AddServerSource({
    id:"servers",title:"AutoConnect",
    reconnect(id) {
      const s = profiles.get(id)
      if (!s || s.current < 0) return
      const now = Date.now()
      s.drops = now - s.lastDrop < 60000 ? s.drops + 1 : 1
      s.lastDrop = now
      schedule(s,0)
    },
    remove() { throw Error("Remove this server in AutoConnect") }
  })
  const alive = s => !closed && profiles.get(s.id) === s
  function entries() {
    source.SetEntries(Array.from(profiles.values()).map(s => {
      const row = {id:s.id,name:s.config ? s.config.name : "AutoConnect",managed:true,listed:true}
      const r = s.config?.routes[s.current]
      return r ? {...row,state:"ready",label:r.name,http:{url:r.url,password:s.config.password}} :
        {...row,state:s.error ? "failed" : "starting"}
    }),true)
  }
  function publish() {
    // The UI only needs labels and measurements. Never export credentials or host metadata.
    contracts.Provide("opencode-autoconnect.state",{
      servers:Array.from(profiles.values()).map(s=>({
        id:s.id,version:s.version,name:s.config?.name || "AutoConnect",current:s.current,
        pending:s.target,error:s.error,automatic:s.fixed<0,
        routes:(s.config?.routes || []).map((r,i)=>({
          name:r.name,ms:s.results[i]?.ms ?? null,auth:!!s.results[i]?.auth
        }))
      }))
    })
  }
  function schedule(s,ms) {
    if (!alive(s)) return
    if (s.busy) { s.again = true; return }
    if (s.timer != null) clearTimeout(s.timer)
    s.timer = setTimeout(()=>task.spawn(()=>check(s)),ms)
  }
  function idle(s) {
    try {
      return !sessions.List({server:prefix+s.id}).some(chat=>chat.busy)
    } catch {
      // Unknown session state must not interrupt an otherwise healthy connection.
      return false
    }
  }
  function faster(s,previous,now) {
    if (s.fixed>=0) return -1
    const winner = best(s.results)
    const active = s.results[s.current].ms
    if (winner < 0 || winner === s.current || active == null) return -1
    const gain = active - s.results[winner].ms
    if (gain < 15 || gain < active * 0.25) return -1
    // A newly reachable route (e.g. returning home) gets a fresh comparison
    // even during the hold after a manual selection or a previous switch.
    if (previous[winner]?.ms == null && !s.manual) s.holdUntil = 0
    return now >= s.holdUntil ? winner : -1
  }
  async function check(s) {
    if (!alive(s) || s.busy) return
    s.busy = true
    const target = s.target
    let delay = 20000
    try {
      if (target>=0) publish()
      if (!s.config) {
        const config = await load(secrets,s.id)
        if (!alive(s)) return
        s.config = config
        s.current = config.routes.findIndex(r=>r.url === s.previous)
        entries()
        publish()
      }
      const p = s.config
      const results = await Promise.all(p.routes.map(r=>probe(http,r,p.password)))
      if (!alive(s)) return
      const previous = s.results
      s.results = results
      const candidate = s.candidate
      s.candidate = -1
      s.error = ""
      if (!same(results)) {
        s.error = "mismatch"
        s.failed = s.drops = 0
        return
      }
      if (target < 0 && s.target >= 0) return
      let next = -1
      if (target >= 0) {
        if (results[target]?.ms != null) next = target
        else { s.error = "unavailable"; delay = 2000 }
      } else if (s.current < 0) {
        next = results[s.fixed]?.ms != null ? s.fixed : best(results)
        if (next < 0) { s.error = "offline"; delay = results.some(r=>r.auth) ? 60000 : 8000 }
      } else {
        s.failed = results[s.current].ms == null ? s.failed+1 : 0
        const now = Date.now()
        if (now-s.lastDrop >= 60000) s.drops = 0
        if (s.failed >= 2 || (s.drops >= 2 && now-s.selectedAt >= 15000)) {
          next = best(results,s.current)
          if (next < 0) { s.drops = 0; delay = results.some(r=>r.auth) ? 60000 : 8000 }
        } else if (s.failed) delay = 2000
        else {
          const winner = faster(s,previous,now)
          if (winner >= 0) {
            if (candidate === winner && idle(s)) next = winner
            else {
              s.candidate = winner
              delay = candidate === winner ? 5000 : 2000
            }
          }
        }
      }
      if (next >= 0) {
        const startup = s.current < 0
        s.current = next
        s.selectedAt = Date.now()
        s.manual = target >= 0
        s.holdUntil = startup ? 0 : s.selectedAt + (s.manual ? 5000 : 60000)
        if (s.fixed>=0 && next!==s.fixed) remember(s,next)
        if (s.manual && s.fixed<0) delay = 5000
        s.failed = s.drops = 0
        entries()
      }
    } catch {
      if (alive(s)) { s.error = "storage"; s.results = []; s.candidate = -1 }
    } finally {
      if (alive(s)) {
        if (target >= 0) s.target = -1
        s.busy = false
        if (s.current < 0) entries()
        publish()
        schedule(s,s.again ? 0 : delay)
        s.again = false
      }
    }
  }
  function remember(s,fixed) {
    const rows = index.Get()
    if (!rows.some(r=>r.id===s.id && r.version===s.version)) return false
    index.Set(rows.map(r=>r.id===s.id ? {...r,fixed} : r))
    sync()
    return true
  }
  function sync() {
    if (closed) return
    const rows = index.Get()
    const key = JSON.stringify(rows)
    if (key === revision) return
    revision = key
    for (const [id,s] of profiles) {
      if (!rows.some(r=>r.id===id)) {
        if (s.timer != null) clearTimeout(s.timer)
        profiles.delete(id)
      }
    }
    for (const {id,version,fixed=-1} of rows) {
      if (!/^s[a-z0-9]+$/.test(id)) continue
      const old = profiles.get(id)
      if (old && old.version === version) {
        if (old.fixed!==fixed) {
          old.fixed = fixed
          old.candidate = -1
          old.holdUntil = 0
          if (fixed<0) schedule(old,0)
        }
        continue
      }
      if (old?.timer != null) clearTimeout(old.timer)
      const previous = old?.config?.routes[old.current]?.url
      const s = {id,version,fixed,previous,current:-1,target:-1,candidate:-1,holdUntil:0,
        results:[],failed:0,drops:0,lastDrop:0,selectedAt:0,error:""}
      profiles.set(id,s)
      task.spawn(()=>check(s))
    }
    if (!rows.length || Array.from(profiles.values()).every(s=>s.config || s.error)) entries()
    publish()
  }
  contracts.Provide("opencode-autoconnect",{
    // Read our own store after the window's write has committed. No credentials
    // or caller-provided endpoints travel through the public contract.
    sync() { setTimeout(sync,0) },
    automatic(id,version,enabled) {
      const s = profiles.get(id)
      if (!s || s.version!==version || s.current<0 || typeof enabled!=="boolean") return false
      return remember(s,enabled ? -1 : s.current)
    },
    request(id,version,target) {
      const s = profiles.get(id)
      if (!s || s.version !== version || s.target >= 0 || !Number.isInteger(target) ||
          (target !== -1 && (!s.config?.routes[target] || target === s.current))) return false
      s.target = target
      schedule(s,0)
      return true
    }
  })
  index.Changed.Connect(sync)
  watcher = setInterval(sync,2000)
  ctx.Disposing.Connect(()=>{
    closed = true
    clearInterval(watcher)
    for (const s of profiles.values()) if (s.timer != null) clearTimeout(s.timer)
    profiles.clear()
  })
  sync()
})
