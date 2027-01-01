'use strict';
const $ = id => document.getElementById(id);
const token = location.hash.slice(1);
const checking=token.startsWith('attendance.');
let version,revision,marked=false;
const labels={completed:'Call completed',application:'Application started',converted:'Client converted',blocked:'Sales emails stopped'};
const intent=token.split('.')[0];
if(Object.hasOwn(labels,intent)){
  document.title=labels[intent]+' · Credify';
  $('title').textContent=labels[intent];
}
if(checking) {
  document.title='Call attendance · Credify';
  $('title').textContent='Call attendance';
}
const booking = $('booking');
const names = {meet:'Google Meet', phone:'Phone call', zoom:'Zoom'};
const values = {zoom:'', phone:''};
let pending = false;
let autoZoom = false;

function choose() {
  const method = booking.elements.method.value;
  const input = $('detail');
  $('detailLabel').textContent = method === 'phone' ? 'Client phone number' : 'Zoom meeting link';
  input.hidden = $('detailLabel').hidden = method === 'meet' || (method === 'zoom' && autoZoom);
  input.required = !input.hidden;
  input.type = method === 'phone' ? 'tel' : 'url';
  input.value = input.hidden ? '' : values[method] || '';
  $('hint').textContent = {
    meet:'Google Calendar will generate a Meet link and send the client an invitation.',
    phone:'Your invitation will tell the client you’ll call this number at the scheduled time.',
    zoom:autoZoom ? 'Zoom will create a new meeting when you confirm. Google Calendar will send the client the join link.' : 'Paste an existing Zoom meeting link. Google Calendar will include it in the invitation.',
  }[method];
  $('error').textContent = '';
}

function show(status, form) {
  $('status').textContent = status;
  for (const id of ['auth','send','booking','attendance','progress']) $(id).hidden = id !== form;
}

async function submit(action, data={}) {
  if (pending) return;
  pending = true;
  $('error').textContent = '';
  const controls = document.querySelectorAll('input,button');
  controls.forEach(el=>el.disabled=true);
  const active = document.querySelector('form:not([hidden]) button') || $('send');
  const label = active.textContent;
  active.textContent = action === 'confirm' ? 'Checking calendar…' : 'Please wait…';
  try {
    const res = await fetch('/api/confirm',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action,token,...data}),redirect:'error',cache:'no-store',
    });
    const result = await res.json();
    switch (result.status) {
      case 'verify':
        show('Verify this browser with a code sent to Fund@getcredify.io. This browser will be remembered for 30 days.', 'send');
        break;
      case 'sent':
        show('Enter the eight-digit code sent to Fund@getcredify.io. It expires in 10 minutes.', 'auth');
        $('pin').value='';
        break;
      case 'before_call': show('You can mark the call completed after its scheduled end.');break;
      case 'missed_call': show('This appointment was marked as a no-show. Undo that from the no-show link first.');break;
      case 'test_only': show('This is a test booking. No sales emails will be scheduled.');break;
      case 'stage': {
        version=result.version;
        revision=result.revision;
        const {current,stage}=result;
        $('recipient').textContent=result.email;
        $('when').textContent=new Intl.DateTimeFormat('en-US',{dateStyle:'full',timeStyle:'short',timeZone:'America/New_York'}).format(result.start*1000)+' ET';
        const resume=result.paused && current===stage;
        const locked=current==='converted'||(current==='blocked'&&stage!=='converted')||
          (current===stage && !resume)||(current==='application'&&stage==='completed');
        $('title').textContent=labels[locked?current:stage];
        $('advance').hidden=locked;
        $('advance').textContent=stage==='converted'?'Confirm conversion':resume?'Resume follow-ups':'Start follow-ups';
        $('suppress').hidden=!result.active && !result.paused;
        const saved=result.active?'Follow-ups are scheduled. They’ll pause when the client replies and stop if they unsubscribe or you mark them converted.':'No more sales emails are scheduled. Appointment updates are unchanged.';
        $('explain').textContent=locked?saved:{
          completed:'Send up to seven emails over 30 days inviting this client to start an application. The first goes out tomorrow.',
          application:'Replace any earlier series with up to seven emails over 30 days helping this client finish their application. The first goes out tomorrow.',
          converted:'Stop all sales follow-ups for this email address. Appointment confirmations and reminders will continue.',
        }[stage];
        if(result.paused){
          const hint=resume?'Resume only if you’re ready for the next email to go out tomorrow.':
            locked?'':stage==='converted'?'Confirm conversion to end sales follow-ups.':'Confirm only if you want to start this new series.';
          $('explain').textContent='A client reply paused sales emails. Your team can take over in Gmail. '+hint;
        }
        show('','progress');
        break;
      }
      case 'too_early':
      case 'too_late':
      case 'attendance':
      case 'marked':
        version=result.version;
        marked=result.status==='marked';
        $('when').textContent=new Intl.DateTimeFormat('en-US',{dateStyle:'full',timeStyle:'short',timeZone:'America/New_York'}).format(result.start*1000)+' ET';
        $('guest').textContent=result.email;
        $('title').textContent=marked?'Marked as no-show':'Call attendance';
        if(result.status==='too_early') {show('You can mark a no-show after the scheduled call ends.');break;}
        if(result.status==='too_late') {show('The seven-day window to mark this call has closed.');break;}
        $('attendanceHint').textContent=marked
          ? 'Saved privately. Undo this if the client attended.'
          : 'Did this client miss the call? Marking them starts rebooking emails if they haven’t rebooked or unsubscribed.';
        if(result.test) $('attendanceHint').textContent+=' Test bookings never receive follow-ups.';
        $('record').textContent=marked?'Undo no-show':'Mark as no-show';
        show('','attendance');
        break;
      case 'changed': show('The appointment changed. Reopen the link to review it again.'); break;
      case 'not_booked': show('No matching confirmed appointment was found. Check whether the request was approved or cancelled.'); break;
      case 'ready':
        $('person').textContent = result.name;
        $('business').textContent = result.business;
        $('email').textContent = result.email;
        $('when').textContent = new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'America/New_York'}).format(result.start*1000) + ' ET';
        values.phone = result.phone;
        autoZoom = result.autoZoom === true;
        show('','booking');
        choose();
        break;
      case 'confirmed':
      case 'existing':
      case 'check_meet':
        $('title').textContent = result.status === 'existing' ? 'Already booked.' : 'Booking saved.';
        if (result.status === 'check_meet') {
          show('The event is saved. Check the Meet link in Google Calendar and email the client directly. No separate confirmation was sent.');
        } else if (result.status === 'existing') {
          show(names[result.method] + ' · This event already exists. No duplicate invitation or email was sent.');
        } else {
          show(names[result.method] + ' · Google Calendar saved the appointment.' +
            (result.emailSent ? ' We sent the confirmation to ' + $('email').textContent + '.' : ''));
          if (!result.emailSent) $('error').textContent = 'We couldn’t verify the separate confirmation email. Please follow up with the client directly.';
        }
        if (/^https:\/\/(calendar|www)\.google\.com\//.test(result.calendar)) {
          $('calendar').href=result.calendar;
          $('calendar').hidden=false;
        }
        break;
      case 'zoom_pending':
      case 'zoom_unavailable':
        autoZoom = false;
        choose();
        $('error').textContent = 'An automatic Zoom link could not be confirmed. Check Zoom for an existing meeting, then paste its join link here or choose a different call type.';
        break;
      case 'conflict':
        $('error').textContent='This time is busy on your calendar. No invitation was sent. Email the applicant to arrange another time.';
        break;
      case 'wrong': $('error').textContent='The code is incorrect or expired. Try again.'; break;
      case 'limited': $('error').textContent='Please wait 10 minutes and try again.'; break;
      case 'invalid_call': $('error').textContent='Check the phone number or Zoom meeting link.'; break;
      case 'cancelled': show('This event was cancelled. Check your calendar before rescheduling.'); break;
      case 'expired':
      case 'invalid': show('This link is invalid or the requested time has passed. Check the original request.'); break;
      default: throw Error();
    }
  } catch {
    $('error').textContent = action === 'confirm' ? 'We couldn’t verify the booking. Check Google Calendar before trying again.' : 'Unable to connect. Reopen the booking email and try again.';
  } finally {
    if (active.id==='record') active.textContent=marked?'Undo no-show':'Mark as no-show';
    else if(active.id!=='advance' || active.textContent==='Please wait…') active.textContent=label;
    controls.forEach(el=>el.disabled=false);
    pending=false;
    if (!$('auth').hidden) $('pin').focus();
  }
}
$('send').onclick = $('resend').onclick = () => submit('code');
$('auth').onsubmit = e => {e.preventDefault();submit('verify',{code:$('pin').value.trim()});};
$('progress').onsubmit=e=>{
  e.preventDefault();
  if(!$('advance').hidden) submit('advance',{version,revision});
};
$('suppress').onclick=()=>{
  if(window.confirm('Stop all sales follow-ups for this email address?')) submit('suppress',{version,revision});
};
$('attendance').onsubmit=e=>{
  e.preventDefault();
  submit(marked?'undo':'mark',{version});
};
booking.onchange = e => { if (e.target.name === 'method') choose(); };
$('detail').oninput = e => {values[booking.elements.method.value]=e.target.value;};
booking.onsubmit = e => {
  e.preventDefault();
  submit('confirm',{method:booking.elements.method.value,detail:$('detail').value.trim()});
};
if (token) submit('review');
else show('Open the Confirm booking link in your Credify email to review a request.');
