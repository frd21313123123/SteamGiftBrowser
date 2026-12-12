// Controller integration tests. Browser boundaries are in-memory fakes.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import test from 'node:test'
const html=readFileSync(new URL('../app/panel.html',import.meta.url),'utf8')
class Field{
  constructor(){
    this.events={};this.hidden=false;this.checked=false;this.value=''
    this.children=[];this.dataset={};this.selectedIndex=0;this.classList={add(){},remove(){},toggle(){}}
  }
  append(...els){this.children.push(...els)}
  add(option){if(!this.children.length)this.value=option.value;this.append(option)}
  addEventListener(type,fn){this.events[type]=fn}
  setAttribute(){}
  removeAttribute(){}
  replaceChildren(){this.children=[]}
  send(event='click',trusted=true){return this.events[event]({isTrusted:trusted})}
}
const fields=Object.fromEntries([...html.matchAll(/\sid="([\w-]+)"/g)].map(m=>[m[1],new Field()]))
for(let i=0;i<4;i++)fields.progress.append(new Field())
const $=k=>fields[k]
globalThis.document={body:new Field(),getElementById:$,createElement:()=>new Field()}
globalThis.Option=class{ constructor(title,value){this.title=title;this.value=value} }
let values={},tab={},access=false,allowed=true,answer=true,fail=false,attempts=0,commands=[]
globalThis.confirm=()=>answer
const quote={title:'Factorio',price:'1200 ₽',sub:'88199'}
globalThis.localStorage={
  getItem:()=>JSON.stringify(values.gifts)||null,
  setItem:(_key,data)=>{values.gifts=JSON.parse(data)}
}
globalThis.window={desk:{invoke:async(key,data)=>{
  if(key==='new'){tab={...data,id:75,status:'complete'};return tab}
  if(key==='snapshot')return {active:tab}
  if(key==='visit'){tab={...tab,...data};return tab}
  if(key==='access')return access=allowed
  if(key==='accessState')return access
  if(key==='revoke'){access=false;return true}
  assert.equal(key,'step')
  const cmd=data.cmd
  commands.push(cmd)
  if(cmd==='offers')return {result:{ok:true,offers:[quote]}}
  if(cmd==='add')return {result:{ok:true,confirmed:true}}
  if(cmd==='verify')return {result:{ok:true,checked:true},documentId:'A'}
  if(cmd==='send'){
    assert(access)
    assert(values.gifts.job.attemptAt)
    assert.equal(data.documentId,'A')
    attempts++
    if(fail)throw Error('Document unloaded')
    return {result:{ok:true,attempted:true}}
  }
  return {result:{ok:true,message:'ok'}}
}}}
await import('../app/panel.mjs')
const click=id=>$(id).send()
const setChecked=async id=>{$(id).checked=true;await $(id).send('change')}
const checkout='https://checkout.steampowered.com/checkout/?accountcart=1'
test('wiring, one checkout command per approval, lost response prevents silent replay',async()=>{
  for(const [,id] of html.split('<aside id="gifts">')[1].matchAll(/<button id="(\w+)"/g))assert.equal(typeof $(id).events.click,'function',id)
  $('key').value='ABC123'
  $('nick').value='Test'
  $('who').value='76561198000000004'
  await click('start')
  assert.equal(values.gifts.job.stage,'store')
  await click('read')
  assert.equal($('quoteWrap').hidden,false)
  const original=tab.id;tab.id=128
  await click('prepare')
  assert.equal(values.gifts.job.stage,'store')
  assert.deepEqual(commands,['offers'])
  tab.id=original
  await Promise.all([click('prepare'),click('prepare')])
  assert.equal(values.gifts.job.stage,'friend', $('status').textContent)
  assert.deepEqual(commands,['offers','add','gift','options','search'])
  await click('verified')
  assert.equal(values.gifts.job.stage,'review')
  tab.url=checkout
  allowed=false
  await click('review')
  assert.equal(access,false)
  assert(!commands.includes('verify'))
  allowed=true
  await click('review')
  assert.equal(access,true)
  assert.equal($('send').disabled,true)
  await click('send')
  assert.equal(attempts,0)
  await setChecked('authorization')
  await $('send').send('click',false)
  assert.equal(attempts,0)
  answer=false
  await click('send')
  assert.equal(attempts,0)
  assert.equal(access,false)
  answer=true
  await click('review')
  await setChecked('authorization')
  tab.id++
  await click('send')
  assert.equal(attempts,0)
  assert.equal(access,false)
  await click('review')
  await setChecked('authorization')
  fail=true
  await Promise.all([click('send'),click('send')])
  assert.equal(attempts,1,$('status').textContent)
  assert.equal(access,false)
  assert.equal($('attempt').hidden,false)
  assert.equal($('dispatch').hidden,true)
  assert(values.gifts.job.attemptAt)
  await click('review')
  await click('send')
  assert.equal(attempts,1)
  await setChecked('success')
  await click('done')
  assert.equal(values.gifts.job,null)
  assert.equal(values.gifts.history.length,1)
  assert(!JSON.stringify(values).includes('76561198000000004'))
  $('key').value='abc123'
  await click('start')
  assert.equal(values.gifts.job,null)
  assert.match($('status').textContent,/уже/)
})
