import {setTimeout as delay} from 'node:timers/promises';

const iso = ms => new Date(ms).toISOString().replace('.000Z','Z');
const scheduled = ms => ({start_time:iso(ms), timezone:'America/New_York', duration:20});
const validId = id => /^\d{9,11}$/.test(id);

async function auth({accountId,clientId,clientSecret},request) {
  const response = await request('https://zoom.us/oauth/token',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
    headers:{Authorization:'Basic '+Buffer.from(clientId+':'+clientSecret).toString('base64')},
    body:new URLSearchParams({grant_type:'account_credentials',account_id:accountId}),
  });
  if (!response.ok) throw Error('Zoom authorization unavailable');
  const {access_token}=await response.json();
  if (!access_token) throw Error('Zoom authorization unavailable');
  return {Authorization:'Bearer '+access_token,'Content-Type':'application/json'};
}

function guestURL(value,id) {
  const url=new URL(value);
  if(url.protocol!=='https:' || url.username || url.password || url.port ||
      !/(^|\.)zoom\.(us|com)$/i.test(url.hostname) || url.pathname!=='/j/'+id ||
      [...url.searchParams.keys()].some(key=>key.toLowerCase()==='zak')) throw Error('Invalid Zoom guest link');
  return url.href;
}

// The Zoom host's start_url never leaves this module. Only a server-issued
// binding from a successful create can authorize later changes.
export function zoomService(config,request=fetch,tokens) {
  return async ({start,test},eventId) => {
    const headers=await auth(config,request);
    const response = await request('https://api.zoom.us/v2/users/'+encodeURIComponent(config.host)+'/meetings',{
      method:'POST', redirect:'error', signal:AbortSignal.timeout(10000), headers,
      body:JSON.stringify({
        topic:(test ? '[TEST ONLY] ' : '') + 'Credify strategy call',
        type:2, ...scheduled(start*1000),
        settings:{use_pmi:false,waiting_room:true,join_before_host:false,auto_recording:'none'},
      }),
    });
    if(!response.ok) throw Error('Zoom meeting creation unavailable');
    const {join_url,id,uuid,host_email}=await response.json();
    if(!tokens) return join_url;
    if(!validId(id) || !uuid || (host_email && host_email.toLowerCase()!==config.host.toLowerCase())) {
      throw Error('Unexpected Zoom meeting identity');
    }
    const binding=await tokens.seal('zoom-meeting',{
      id:String(id),uuid,eventId,host:config.host,
    }, start+365*86400);
    return {url:guestURL(join_url,id),binding};
  };
}

export function zoomManager(config,tokens,request=fetch) {
  return async function connect(event) {
    const p=event.extendedProperties.private;
    const bound=await tokens.open('zoom-meeting',p.credifyZoom);
    if (!validId(bound.id) || !bound.uuid || bound.eventId!==event.id || bound.host!==config.host ||
        p.method!=='zoom' || p.zoomStage!=='complete') throw Error('Unverified Zoom booking');
    guestURL(event.location,bound.id);
    const endpoint='https://api.zoom.us/v2/meetings/'+bound.id;
    const headers=await auth(config,request);
    const call=(method,body)=>request(endpoint,{
      method,headers,redirect:'error',signal:AbortSignal.timeout(7000),
      ...(body ? {body:JSON.stringify(body)} : {}),
    });
    async function read() {
      const r=await call('GET');
      if (r.status===404 && Number((await r.json()).code)===3001) return null;
      if (!r.ok) throw Error('Zoom lookup unavailable');
      const m=await r.json();
      if (String(m.id)!==bound.id || m.uuid!==bound.uuid || m.host_email?.toLowerCase()!==config.host.toLowerCase() ||
          m.type!==2 || m.settings?.use_pmi || m.status==='started' || m.duration!==20) {
        throw Error('Unexpected Zoom meeting');
      }
      return {start:Date.parse(m.start_time),url:guestURL(m.join_url,bound.id)};
    }
    const original=await read();
    return {
      original,
      async apply(from,to) {
        // A previous attempt may have succeeded despite a lost response.
        if (!original && !to) return null;
        if (to && original?.start===to) return original;
        if (!original || original.start!==from) throw Error('Zoom time changed');
        const r=await call(to?'PATCH':'DELETE',to?scheduled(to):null);
        if (!r.ok && !(!to && r.status===404)) throw Error('Zoom change failed');
        for (const wait of [0,500,1500]) {
          if(wait) await delay(wait);
          const saved=await read();
          if(to ? saved?.start===to : !saved) return saved;
        }
        throw Error('Zoom change not verified');
      },
    };
  };
}
