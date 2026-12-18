const prefix = "opencode-autoconnect:"
function origin(input) {
  if (typeof input !== "string") return null
  const m = /^https:\/\/([a-z0-9.-]{1,253})(?::([1-9][0-9]{0,4}))?\/?$/.exec(input.trim().toLowerCase())
  if (!m || Number(m[2]) > 65535) return null
  const labels = m[1].split(".")
  if (labels.some(s => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s))) return null
  if (!/^[a-z][a-z0-9-]*$/.test(labels[labels.length-1]) &&
      !(labels.length === 4 && labels.every(s => /^(0|[1-9][0-9]{0,2})$/.test(s) && Number(s) <= 255))) return null
  return "https://" + m[1] + (m[2] && m[2] !== "443" ? ":" + m[2] : "")
}
function validName(s) {
  return typeof s === "string" && s.length > 0 && s.length <= 32 &&
    s.trim() === s && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s)
}
function valid(p) {
  return p && validName(p.name) && typeof p.password === "string" && !!p.password &&
    Array.isArray(p.routes) && p.routes.length > 0 && p.routes.length <= 8 &&
    p.routes.every(r => r && validName(r.name) && !!r.url && origin(r.url) === r.url)
}
async function load(secrets,id) {
  const p = JSON.parse(await secrets.GetAsync(id) || "null")
  if (!valid(p)) throw Error("Profile unavailable")
  return p
}
async function probe(http,route,password) {
  const start = Date.now()
  try {
    const r = await http.FetchAsync({url:route.url+"/api/info",timeout:4,basicAuth:{user:"opencode",password}})
    const d = r.json
    if (r.status === 200 && d && typeof d.version === "string" && Number.isInteger(d.pid) &&
        d.pid > 0 && typeof d.hostname === "string" && d.hostname)
      return {ms:Math.max(0,Date.now()-start),pid:d.pid,host:d.hostname}
    return {auth:r.status === 401 || r.status === 403}
  } catch { return {} }
}
function same(results) {
  const ok = results.filter(r => r.ms != null)
  return ok.every(r => r.pid === ok[0].pid && r.host === ok[0].host)
}
function best(results,skip = -1) {
  let winner = -1
  results.forEach((r,i) => {
    if (i !== skip && r.ms != null && (winner < 0 || r.ms < results[winner].ms)) winner = i
  })
  return winner
}
module.exports = {prefix,origin,validName,valid,load,probe,same,best}
