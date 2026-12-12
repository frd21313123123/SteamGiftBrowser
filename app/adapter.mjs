import {steamStep} from './steam.mjs'
import {checkReview} from './review.mjs'
// Only fixed commands cross IPC. No submitted script or caller-provided function
// is ever evaluated in the web view.
export function desktop(api,storage){
  const invoke=(name,data)=>api.invoke(name,data)
  const local={
    get:async()=>({gifts:JSON.parse(storage.getItem('gift.orders')||'null')}),
    set:async data=>storage.setItem('gift.orders',JSON.stringify(data.gifts))
  }
  return {
    storage:{local},
    tabs:{
      create:({url})=>invoke('new',{url}),
      query:async()=>[(await invoke('snapshot')).active],
      update:(id,{url})=>invoke('visit',{id,url})
    },
    permissions:{
      request:()=>invoke('access'),
      remove:()=>invoke('revoke'),
      contains:()=>invoke('accessState')
    },
    scripting:{executeScript:async({target,func,args})=>{
      const [cmd,item]=args
      if(![steamStep,checkReview].includes(func) || (func===checkReview)!==['verify','send'].includes(cmd))
        throw Error('Недопустимая команда')
      return [await invoke('step',{id:target.tabId,documentId:target.documentIds?.[0],cmd,item})]
    }}
  }
}
