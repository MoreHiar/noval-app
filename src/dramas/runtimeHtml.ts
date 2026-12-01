import goRuntime from './vendor/wasmRuntime';

// This WebView only executes the portable SDK. HTTP and persistence stay in React Native.
export const runtimeHtml = `<!doctype html><meta name="viewport" content="width=device-width"><script>${goRuntime.replace(/<\/script/gi, '<\\/script')}
const pending = new Map(); let seq=0, client;
const post = value => window.ReactNativeWebView.postMessage(JSON.stringify(value));
const rpc = (type, value) => new Promise((resolve,reject)=> { const id=++seq; pending.set(id,{resolve,reject}); post({type,id,...value}); });
const encode = bytes => {let s='';for(let p=0;p<bytes.length;p+=32768)s+=String.fromCharCode(...bytes.subarray(p,p+32768));return btoa(s);};
const decode = value => Uint8Array.from(atob(value),c=>c.charCodeAt(0));
window.novalReceive=async message=> {
  if(message.type==='reply'){const p=pending.get(message.id);if(!p)return;pending.delete(message.id);message.error?p.reject(new Error(message.error)):p.resolve(message.value);return;}
  if(message.type==='call'){try{
    let raw;
    if(message.method==='resolvePlayback'){
      const identity=await rpc('identity',{});
      if(identity.deviceId){
        try {
          const request=__novalPlaybackRequest(JSON.stringify({...identity,episodeId:message.args[0],profile:await rpc('profileLoad',{})||'',legacy:true}));
          if(typeof request==='string'){
            const response=await rpc('http',{request:JSON.parse(request)});
            const parsed=__novalParsePlayback(new TextDecoder().decode(decode(response.body)),message.args[0]);
            if(typeof parsed==='string')raw=parsed;
          }
        } catch { /* A stale optional override must not disable this device's own playback. */ }
      }
      if(!raw)raw=await client.call(message.method,JSON.stringify(message.args));
    }else raw=await client.call(message.method,JSON.stringify(message.args));
    post({type:'result',id:message.id,value:raw==null?null:JSON.parse(raw)});
  }catch(e){post({type:'result',id:message.id,error:e.message||'短剧请求失败',code:e.code});}}
};
window.novalBoot=async base64=>{try{
  const go=new Go();const {instance}=await WebAssembly.instantiate(decode(base64),go.importObject);go.run(instance);
  const result=__openhongguo.newClient({
    options:JSON.stringify({retryAttempts:1,deviceResets:1}),
    transport:async req=>{const res=await rpc('http',{request:{...req,body:encode(req.body)}});return {...res,body:decode(res.body)};},
    profile:{load:()=>rpc('profileLoad',{}),save:json=>rpc('profileSave',{json}),reset:()=>rpc('profileReset',{})}
  });
  if(result.error)throw new Error(result.error.message);client=result;post({type:'ready'});
}catch(e){post({type:'fatal',error:e.message||'短剧组件启动失败'});}};
post({type:'boot'});
</script>`;
