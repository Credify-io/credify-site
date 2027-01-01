// Only the guest link can leave this adapter. Zoom's start_url grants host access.
export function zoomService(config, request = fetch) {
  const {accountId, clientId, clientSecret, host} = config;
  return async ({start, test}) => {
    const auth = await request('https://zoom.us/oauth/token', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(6000),
      headers:{Authorization:'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64')},
      body:new URLSearchParams({grant_type:'account_credentials', account_id:accountId}),
    });
    if (!auth.ok) throw new Error('Zoom authorization unavailable');
    const {access_token} = await auth.json();
    if (!access_token) throw new Error('Zoom authorization unavailable');
    const response = await request('https://api.zoom.us/v2/users/' + encodeURIComponent(host) + '/meetings', {
      method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
      headers:{Authorization:'Bearer ' + access_token,'Content-Type':'application/json'},
      body:JSON.stringify({
        topic:(test ? '[TEST ONLY] ' : '') + 'Credify strategy call',
        type:2, start_time:new Date(start * 1000).toISOString().replace('.000Z','Z'),
        timezone:'America/New_York', duration:20,
        settings:{use_pmi:false, waiting_room:true, join_before_host:false, auto_recording:'none'},
      }),
    });
    if (!response.ok) throw new Error('Zoom meeting creation unavailable');
    const {join_url} = await response.json();
    if (!join_url) throw new Error('No Zoom guest link');
    return join_url;
  };
}
