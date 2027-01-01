'use strict';
const $ = id => document.getElementById(id);
const token = location.hash.slice(1);
const format = options => new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',...options});
const day = format({weekday:'long',month:'long',day:'numeric',year:'numeric'});
const shortDay = format({weekday:'short',month:'short',day:'numeric'});
const time = format({hour:'numeric',minute:'2-digit',hour12:true});
const when = ms => day.format(ms) + ' at ' + time.format(ms) + ' ET';
let intent, selected, pending = false;
const choices = new Map();

function finish(title, text, retry=false) {
  $('title').textContent=title;
  $('status').textContent=text;
  $('controls').hidden=$('move').hidden=true;
  $('retry').hidden=!retry;
}
function times() {
  selected=null;
  $('submit').disabled=true;
  $('selection').textContent='';
  $('times').replaceChildren();
  for (const value of choices.get($('day').value)) {
    const button=document.createElement('button');
    button.textContent=time.format(value);
    button.setAttribute('aria-pressed','false');
    button.onclick=()=>{
      if(pending) return;
      for(const other of $('times').children) other.setAttribute('aria-pressed',String(button===other));
      selected=value;
      $('selection').textContent='New time · '+shortDay.format(value)+' at '+time.format(value)+' ET';
      $('submit').disabled=false;
      $('error').textContent='';
    };
    $('times').append(button);
  }
}
function options(slots) {
  if (!slots.length) {
    finish('No open times','Your current call is still booked. Reply to your email to arrange another time.');
    return;
  }
  choices.clear();
  for (const start of slots) {
    const key=day.format(start);
    if (!choices.has(key)) choices.set(key,[]);
    choices.get(key).push(start);
  }
  $('day').replaceChildren(...Array.from(choices.keys(), d=>new Option(d,d)));
  $('move').hidden=false;
  times();
}
async function run(action) {
  if(pending) return;
  pending=true;
  $('error').textContent='';
  $('retry').hidden=true;
  $('controls').hidden=true;
  $('move').hidden=true;
  $('status').textContent=action==='review'?'Checking your appointment…':'Updating your appointment…';
  try {
    const response=await fetch('/api/manage',{
      method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({token,action,start:selected}),
    });
    const result=await response.json();
    switch (result.status) {
      case 'ready':
        intent=result.intent;
        $('when').textContent=when(result.current);
        $('controls').hidden=false;
        if (intent==='cancel') {
          $('title').textContent='Cancel your call?';
          $('status').textContent='Cancelling will remove this appointment from the calendar and stop your reminders.';
          $('submit').textContent='Cancel appointment';
          $('submit').className='danger';
          $('submit').disabled=false;
        } else {
          $('title').textContent='Reschedule your call';
          $('status').textContent='';
          options(result.slots);
        }
        break;
      case 'busy':
        $('status').textContent='';
        $('controls').hidden=false;
        options(result.slots);
        $('error').textContent='That time is no longer available. Your original call is still booked.';
        break;
      case 'rescheduled':
        $('when').textContent=when(result.current);
        finish('Call rescheduled.',result.emailSent?'Your calendar invitation has been updated. Check your inbox for the new confirmation.':'Your new time is saved. Check your calendar invitation for the call details.');
        break;
      case 'cancelled':
        $('when').textContent='';
        finish('Call cancelled.','Your appointment has been removed. You won’t receive any more reminders for this call.');
        break;
      case 'gone':
        $('when').textContent='';
        finish('No active call','This appointment was cancelled or removed.');
        break;
      case 'expired':
      case 'stale':
      case 'invalid':
      case 'denied':
        $('when').textContent='';
        finish('Link no longer valid','Open your most recent confirmation or reminder to manage your call.');
        break;
      case 'sync_pending':
        $('when').textContent='';
        finish('Updating your call','We’re syncing Zoom and Google Calendar. Please check again in a few minutes. If the change is still pending, contact Credify.',true);
        break;
      case 'contact':
        finish('Contact Credify','Please reply to your confirmation email for help changing this call.');
        break;
      case 'changed':
        finish('Calendar changed','Review the latest appointment details before making a change.',true);
        break;
      default: throw Error();
    }
  } catch {
    $('when').textContent='';
    finish('Please check again','We couldn’t verify your appointment. Check its status or reply to your email for help.',true);
  } finally {pending=false;}
}
$('submit').onclick=()=>run(intent);
$('keep').onclick=()=>{ $('error').textContent=''; finish('Call unchanged.','You’re still booked for the original time. You can close this page.'); };
$('day').onchange=times;
$('retry').onclick=()=>run('review');
if(token) run('review');
else finish('Manage your call','Open the private link in your confirmation or reminder email.');
