import {app,BrowserWindow,WebContentsView,session,ipcMain,dialog,Menu} from 'electron'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join,dirname} from 'node:path'
import {readFile,writeFile,rename} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {site,address,proxy,publicConfig,rules,canAuthenticate,canRun,isCheckout} from './rules.mjs'
import {steamStep} from './steam.mjs'
import {checkReview} from './review.mjs'

const root=dirname(fileURLToPath(import.meta.url))
const ui=pathToFileURL(join(root,'panel.html')).href
const selftest=process.argv.includes('--self-test')
app.setName('Steam Gift Browser')
if(selftest)app.setPath('userData',join(app.getPath('temp'),'sgb-'+randomUUID()))
if(!app.requestSingleInstanceLock()){app.quit();process.exit(0)}
let win,web,active,side='gifts',serial=0,net={mode:'system'},ready=false,changing=false
let consent=null,scriptRunning=false
const pages=new Map()
const settings=join(app.getPath('userData'),'network.json')
const prefs={sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,webviewTag:false,allowRunningInsecureContent:false}
const current=()=>pages.get(active)
const safeSend=(k,v)=>{if(win&&!win.isDestroyed()&&!win.webContents.isDestroyed())win.webContents.send(k,v)}
const showError=text=>safeSend('key',{error:text})
function describe(t) {
  const wc=t.view?.webContents
  const url=wc&&!wc.isDestroyed()?wc.getURL()||t.url:''
  return {id:t.id,title:t.title,url,broken:t.broken,status:wc?.isLoading()?'loading':'complete',
    back:wc?.navigationHistory.canGoBack()||false,forward:wc?.navigationHistory.canGoForward()||false}
}
function snapshot(){
  return {active:current()?describe(current()):null,tabs:[...pages.values()].map(describe),side,net:publicConfig(net),ready}
}
function notify(){if(current())safeSend('state',snapshot())}
function position(){
  if(!win||win.isDestroyed())return
  const [width,height]=win.getContentSize()
  for(const t of pages.values()){
    if(!t.view)continue
    t.view.setVisible(t.id===active && !t.broken)
    if(t.id===active)t.view.setBounds({x:0,y:92,width:Math.max(1,width-(side?370:0)),height:Math.max(1,height-92)})
  }
}
function refresh(){position();notify()}
function focusTab(id){
  if(!pages.has(id))return
  if(active!==id)consent=null
  active=id
  refresh()
  if(current().view&&!current().broken)current().view.webContents.focus()
  else win.webContents.focus()
}
function newTab(url){
  if(pages.size>=32)throw Error('Закрой одну из 32 вкладок.')
  if(url && (!site(url)||!ready||changing))throw Error('Проверь адрес и настройки сети.')
  const t={id:++serial,title:'Новая вкладка',url:'',view:null,broken:''}
  pages.set(t.id,t)
  focusTab(t.id)
  if(url)visit(t,url)
  return describe(t)
}
function dispose(t){
  if(!t.view)return
  const view=t.view
  t.view=null
  if(win&&!win.isDestroyed())win.contentView.removeChildView(view)
  if(!view.webContents.isDestroyed())view.webContents.close({waitForBeforeUnload:false})
}
function closeTab(id){
  const t=pages.get(id)
  if(!t)return
  const n=Array.from(pages.keys()).indexOf(id)
  pages.delete(id)
  dispose(t)
  if(!pages.size)newTab()
  else if(active===id)focusTab([...pages.keys()][Math.min(n,pages.size-1)])
  else refresh()
}
function keypress(e,i){
  if(i.type!=='keyDown'||i.alt)return
  const key=i.key.toLowerCase(),mod=i.control||i.meta
  const shortcut=mod?({t:'new',l:'address',w:'close',r:'reload',tab:'cycle','+':'in','=':'in','-':'out','0':'reset'})[key]:key==='f5'?'reload':''
  if(!shortcut)return
  e.preventDefault()
  const t=current(),wc=t?.view?.webContents
  if(shortcut==='new')newTabIfPossible()
  if(shortcut==='close')closeTab(active)
  if(shortcut==='reload')nav('reload')
  if(shortcut==='cycle'){
    const ids=Array.from(pages.keys())
    focusTab(ids[(ids.indexOf(active)+(i.shift?-1:1)+ids.length)%ids.length])
  }
  if(shortcut==='address'){win.webContents.focus();safeSend('key','address')}
  if(wc&&['in','out','reset'].includes(shortcut))wc.setZoomFactor(shortcut==='reset'?1:Math.max(.5,Math.min(2,wc.getZoomFactor()+(shortcut==='in'?.1:-.1))))
}
function newTabIfPossible(url){
  try{newTab(url)}catch(e){showError(e.message)}
}
function mount(t){
  t.view=new WebContentsView({webPreferences:{...prefs,session:web,disableDialogs:true}})
  const wc=t.view.webContents
  const valid=()=>t.view?.webContents===wc&&!wc.isDestroyed()
  win.contentView.addChildView(t.view)
  wc.setWindowOpenHandler(({url,disposition})=>{
    if(site(url)&&disposition!=='save-to-disk')setImmediate(()=>{if(valid())newTabIfPossible(url)})
    return {action:'deny'}
  })
  for(const evt of ['will-navigate','will-redirect'])wc.on(evt,(event,url)=>{
    const dest=typeof url==='string'?url:event.url
    if(!site(dest)||!ready||changing)event.preventDefault()
  })
  wc.on('before-input-event',keypress)
  wc.on('did-start-navigation',()=>{
    if(!valid())return
    t.epoch=randomUUID()
    if(t.id===active)consent=null
    notify()
  })
  wc.on('did-navigate',(_e,url)=>{
    if(!valid())return
    t.url=url;t.broken='';t.epoch=randomUUID()
    t.title=site(url)?new URL(url).hostname:'Страница'
    refresh()
  })
  wc.on('page-title-updated',(e,title)=>{
    e.preventDefault()
    if(valid()){t.title=title.slice(0,120);notify()}
  })
  wc.on('did-fail-load',(_e,code,desc,url,main)=>{
    if(!valid()||!main||code===-3)return
    if(site(url))t.url=url
    t.broken=String(desc||code);t.title='Ошибка загрузки'
    refresh()
  })
  wc.on('render-process-gone',()=>{
    if(valid()){t.broken='Загрузка прервалась';refresh()}
  })
  for(const evt of ['did-start-loading','did-stop-loading','did-navigate-in-page'])
    wc.on(evt,()=>{if(valid())notify()})
}
function visit(t,url){
  const target=site(url)
  if(!t||!target)throw Error('Разрешены только HTTP и HTTPS.')
  if(!ready||changing)throw Error('Сначала настрой подключение.')
  if(!t.view)mount(t)
  t.url=target;t.broken='';t.title=new URL(target).hostname
  t.epoch=randomUUID()
  consent=null
  const wc=t.view.webContents
  wc.loadURL(target).catch(()=>{}) // did-fail-load / render-process-gone
  refresh()
  return describe(t)
}
function nav(act){
  const t=current(),wc=t?.view?.webContents
  if(act==='home'){
    dispose(t);t.title='Новая вкладка';t.url='';t.broken='';consent=null;refresh();return
  }
  if(!wc)return
  if(act==='back'&&wc.navigationHistory.canGoBack())wc.navigationHistory.goBack()
  if(act==='forward'&&wc.navigationHistory.canGoForward())wc.navigationHistory.goForward()
  if(act==='reload'){
    if(t.broken)visit(t,t.url)
    else if(wc.isLoading())wc.stop()
    else wc.reload()
  }
}
async function setNetwork(input,save=true){
  if(changing || scriptRunning)throw Error('Дождись завершения текущего действия.')
  const p=proxy(input)
  if(save&&[...pages.values()].some(t=>t.view)) {
    const {response}=await dialog.showMessageBox(win,{type:'question',title:'Сеть',message:'Закрыть открытые сайты и сменить подключение?',detail:'Заказ останется в панели. Несохранённые формы на сайтах будут потеряны.',buttons:['Отмена','Сменить сеть'],cancelId:0,defaultId:0})
    if(response!==1)return false
  }
  if(changing||scriptRunning)throw Error('Подожди завершения команды.')
  changing=true;ready=false;consent=null
  try{
    if(save) {
      for(const t of pages.values())dispose(t)
      pages.clear();newTab()
    }
    await web.closeAllConnections()
    await web.clearAuthCache()
    await web.setProxy(rules(p))
    await web.closeAllConnections()
    if(save){
      await writeFile(settings+'.tmp',JSON.stringify(publicConfig(p)),{mode:0o600})
      await rename(settings+'.tmp',settings)
    }
    net=p;ready=true
    return true
  }finally{changing=false;refresh()}
}
async function testNetwork(){
  if(!ready||changing)throw Error('Сначала примени сетевые настройки.')
  const url='https://store.steampowered.com/'
  const route=await web.resolveProxy(url)
  if(net.host && (!route || route.includes('DIRECT')))throw Error('Проверка прервана. Прокси не назначен.')
  const res=await web.fetch(url,{method:'HEAD',credentials:'omit',cache:'no-store',redirect:'manual',signal:AbortSignal.timeout(12000)})
  return {status:res.status,route:net.host?net.mode.toUpperCase():net.mode==='direct'?'DIRECT':'Системный'}
}
async function runStep({id,documentId,cmd,item}){
  const tab=current(),wc=tab?.view?.webContents
  if(scriptRunning||changing||!ready||!wc||tab.broken||tab.id!==id||!canRun(cmd,item,wc.getURL()))
    throw Error('Страница или вкладка изменилась.')
  const final=['verify','send'].includes(cmd)
  const epoch=tab.epoch
  const json=JSON.stringify(item)
  if(!json||json.length>4000)throw Error('Проверь данные заказа.')
  if(final) {
    if(!consent||consent.id!==id||consent.epoch!==epoch||Date.now()>=consent.until)throw Error('Доступ к оплате истёк.')
    if(cmd==='send'){
      const pass=consent
      consent=null
      if(documentId!==epoch||pass.checked!==json)throw Error('Проверь итог повторно.')
    }
  }
  scriptRunning=true
  try{
    const code='('+String(final?checkReview:steamStep)+')('+JSON.stringify(cmd)+','+json+')'
    const result=await wc.executeJavaScriptInIsolatedWorld(991,[{code}])
    if(cmd==='verify'&&result?.checked&&consent&&current()===tab&&epoch===tab.epoch)consent.checked=json
    return {result,documentId:epoch}
  }finally{scriptRunning=false}
}
async function handle(event,action,data={}){
  if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||event.senderFrame.url!==ui)
    throw Error('Доступ закрыт.')
  const t=current()
  switch(action){
    case 'snapshot':return snapshot()
    case 'new':return newTab(data.url)
    case 'visit':
      if(data.id!==active)throw Error('Вкладка изменилась.')
      return visit(t,address(data.url))
    case 'tab':return focusTab(data.id)
    case 'close':return closeTab(data.id)
    case 'nav':return nav(data.cmd)
    case 'side':
      if(['gifts','net',''].includes(data.value)){side=data.value;refresh()}
      return
    case 'network':return setNetwork(data)
    case 'test':return testNetwork()
    case 'step':return runStep(data)
    case 'access':{
      consent=null
      if(!t?.view||!isCheckout(t.view.webContents.getURL()))throw Error('Открой итоговую страницу покупки в Steam.')
      const epoch=t.epoch
      const {response}=await dialog.showMessageBox(win,{type:'question',message:'Разрешить сверку итогов этой покупки?',detail:'Только текущая вкладка checkout.steampowered.com, на одну минуту. Списание потребует отдельного подтверждения.',buttons:['Отмена','Разрешить сверку'],defaultId:0,cancelId:0})
      if(response===1&&current()===t&&epoch===t.epoch)consent={id:active,epoch,until:Date.now()+60000}
      return !!consent
    }
    case 'accessState':return !!consent
    case 'revoke':consent=null;return true
    default:throw Error('Неизвестная команда.')
  }
}
app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus()}})
app.on('window-all-closed',()=>app.quit())
app.on('login',(event,contents,details,auth,callback)=>{
  event.preventDefault()
  if(ready&&(!contents||contents.session===web)&&canAuthenticate(net,auth,details.firstAuthAttempt))
    callback(net.user,net.password)
  else callback()
})
async function proxySmoke(tab){
  // Disposable loopback server with a random password, no forwarding. This is
  // used only in the blank self-test profile during Windows packaging.
  const {createServer}=await import('node:http')
  const target='http://sgb-test.invalid/check'
  const user='smoke'
  const password=randomUUID()
  const token='Basic '+Buffer.from(user+':'+password).toString('base64')
  let challenged=false,verified=false
  const server=createServer((req,res)=>{
    if(req.url!==target){res.writeHead(404);res.end();return}
    if(req.headers['proxy-authorization']!==token){
      challenged=true
      res.writeHead(407,{'Proxy-Authenticate':'Basic realm="SGB test"','Content-Length':'0'})
      res.end()
      return
    }
    verified=true
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'})
    res.end('<!doctype html><title>Proxy test</title><p>local-proxy-ok</p>')
  })
  server.on('connect',(_req,socket)=>socket.destroy())
  await new Promise((resolve,reject)=>{
    server.once('error',reject)
    server.listen(0,'127.0.0.1',resolve)
  })
  try{
    await setNetwork({mode:'http',host:'127.0.0.1',port:server.address().port,user,password},false)
    const resolved=await web.resolveProxy(target)
    if(!resolved.includes('127.0.0.1:'+server.address().port))throw Error('Missing local proxy route')
    const wc=tab.view.webContents
    await wc.loadURL(target)
    const isolated=await wc.executeJavaScript("document.body.innerText.trim()==='local-proxy-ok' && typeof window.desk==='undefined' && typeof require==='undefined'")
    if(!challenged||!verified||!isolated)throw Error('Proxy test failed: '+[challenged,verified,isolated].join(' '))
    console.log('PASS: authenticated HTTP proxy, real browser tab and isolated renderer')
  }finally{
    server.closeAllConnections()
    server.close()
  }
}

async function start(){
  await app.whenReady()
  Menu.setApplicationMenu(null)
  web=session.fromPartition('persist:browser')
  web.setPermissionRequestHandler((_w,_key,cb)=>cb(false))
  web.setPermissionCheckHandler(()=>false)
  web.on('will-download',(e,item)=>{
    if(!site(item.getURL())){e.preventDefault();return}
    item.setSaveDialogOptions({title:'Сохранить файл',defaultPath:join(app.getPath('downloads'),item.getFilename().replace(/[\\/:*?"<>|]/g,'_'))})
  })
  let note=''
  try{
    let cfg={mode:'system'}
    try{cfg=JSON.parse(await readFile(settings,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
    if(cfg.auth){
      net={...proxy(cfg),user:'required'}
      side='net'
      note='Повторно введи логин и пароль прокси для этой сессии.'
    }else await setNetwork(cfg,false)
  }catch{side='net';note='Проверь параметры подключения. Сеть выключена до применения.'}
  win=new BrowserWindow({title:'Steam Gift Browser',width:1440,height:940,minWidth:1000,minHeight:660,
    backgroundColor:'#0e151e',show:false,webPreferences:{...prefs,preload:join(root,'preload.cjs')}})
  const shell=win.webContents
  shell.setWindowOpenHandler(()=>({action:'deny'}))
  shell.on('will-navigate',e=>e.preventDefault())
  shell.on('before-input-event',keypress)
  shell.on('page-title-updated',e=>e.preventDefault())
  win.on('resize',position)
  win.on('closed',()=>{
    for(const t of pages.values())dispose(t)
    pages.clear()
    win=null
  })
  ipcMain.handle('desktop',handle)
  newTab()
  const failures=[]
  if(selftest)shell.on('console-message',(_event,info)=>{if(info?.level==='error')failures.push(info.message)})
  await win.loadURL(ui)
  notify()
  if(note)showError(note)
  if(selftest){
    await new Promise(resolve=>setTimeout(resolve,750))
    const healthy=await shell.executeJavaScript("document.getElementById('game').options.length===12 && !!document.querySelector('#tabList .tab') && typeof navigator.locks?.request==='function'")
    const p=current()
    mount(p)
    await p.view.webContents.loadURL("about:blank")
    const sandbox=await p.view.webContents.executeJavaScriptInIsolatedWorld(991,[{code:"typeof require==='undefined'&&typeof window.desk==='undefined'"}])
    if(!healthy||!sandbox||failures.length)throw Error('UI smoke test failed: '+[healthy,sandbox,...failures].join(' '))
    await proxySmoke(p)
    const nonce=process.env.SGB_TEST_NONCE
    if(/^[a-f0-9]{32}$/.test(nonce||''))
      await writeFile(join(app.getPath('temp'),'sgb-test-'+nonce+'.ok'),nonce,{flag:'wx'})
    app.exit(0)
    return
  }
  win.show()
}
start().catch(e=>{console.error(e.message);app.exit(1)})
