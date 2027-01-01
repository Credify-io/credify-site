import { button, renderEmail, escapeHTML } from './email-layout.js';

const book = 'https://getcredify.io/apply/';
export const series = [
  {
    day:1, subject:'Can we find a better time for your call?', headline:['Let’s try','again.'],
    paragraphs:[
      'Thanks for letting us know you couldn’t make your strategy call. We’d still love to talk.',
      'You set aside time to talk about funding for a reason. If that’s still on your mind, would you like to put another 20 minutes on the calendar?',
      'Pick a time that works better for you and we’ll follow up to confirm it.',
    ], cta:'Reschedule my call',
  },
  {
    day:3, subject:'What we can cover in those 20 minutes', headline:['Worth the','time?'],
    paragraphs:[
      'When we asked about finding another time, we left out something important. What would you actually get out of the call?',
      'We’ll start with what prompted you to reach out. If you’re weighing a few options, we can talk through what to compare. If a lender turned you down, we can look at what they told you and what might be worth trying next.',
      'Would it help to talk that through this week?',
    ], cta:'Check available times',
  },
  {
    day:6, subject:'You can reschedule before the paperwork is ready', headline:['Just bring','yourself.'],
    paragraphs:[
      'If our last note had you wondering what you’d need to prepare, you can leave the statements and spreadsheets for later.',
      'It’s fine to start with “I’m still figuring out how much I need.” That’s a conversation we’re happy to have.',
      'If getting ready was the part slowing you down, go ahead and choose a new time. We’ll take it from there.',
    ], cta:'Choose a new time',
  },
  {
    day:10, subject:'Would a phone call fit your day better?', headline:['Skip the','camera.'],
    paragraphs:[
      'We’ve talked about keeping the call short and skipping the prep. We can make the setup easier, too.',
      'If getting back to your desk for a video call is the hard part, we can call you instead. Pick a new time and mention “phone call” in the notes, or reply here to let us know.',
      'Would that make it easier to reconnect?',
    ], cta:'Request a new call time',
  },
  {
    day:15, subject:'Want us to help find a time?', headline:['Let us','help.'],
    paragraphs:[
      'Even a short phone call can be hard to fit between customers, deliveries and everything else on your plate.',
      'If the times on our booking page haven’t worked, just reply with two windows and your time zone. Something like “Tuesday before lunch or Thursday after 2, Eastern” is plenty.',
      'We’ll check our calendar and get back to you. If you’d rather pick a time yourself, here’s the link again.',
    ], cta:'See available times',
  },
  {
    day:22, subject:'Is there anything holding you back from rebooking?', headline:['Still on','your mind?'],
    paragraphs:[
      'We’ve offered a few ways to find a time. Maybe the calendar isn’t the part you’re unsure about.',
      'If there’s one question you’d like answered before you reschedule, reply and ask us. A sentence is enough. Please keep account numbers and private documents out of email.',
      'If you’d rather talk it over, we’ll start the call with that question.',
    ], cta:'Reschedule and talk it over',
  },
  {
    day:30, subject:'One last invitation to reschedule your call', headline:['The door','is open.'],
    paragraphs:[
      'This is our last note about the call you cancelled. Thanks for giving us the chance to reconnect.',
      'If you still want to talk about funding, we’d love to hear what’s changed since you first reached out. Pick a new time below, or reply with a day that works and we’ll help you find a spot.',
      'If now isn’t the right time, we’ll leave it here. You can come back to this email whenever you’re ready.',
    ], cta:'Reschedule my call',
  },
];

export async function rebookingEmail({email,index,address,unsubscribe,noShow=false}) {
  const {subject,headline,cta}=series[index];
  const paragraphs=[...series[index].paragraphs];
  if(noShow && index===0) paragraphs[0]='We missed you on our call. We know how quickly a workday can change, and we’d still love to talk.';
  if(noShow && index===6) paragraphs[0]='This is our last note about finding another time to talk. We’ll leave the next step with you.';
  if (!address?.trim() || !unsubscribe) throw Error('Missing campaign footer');
  const intro = 'Hi there,';
  const signoff = 'The Credify team';
  const footer = 'Promotional email from Credify · '+address;
  const design=await renderEmail({
    subject,headline,preview:paragraphs[0],
    content:[intro,...paragraphs].map(p=>`<p style="margin:0 0 18px">${escapeHTML(p)}</p>`).join('')+
      button(book,cta)+`<p style="margin:24px 0 0">${signoff}</p>`,
    footer:`${escapeHTML(footer)}<br><a class="link" style="color:#0066cc" href="${escapeHTML(unsubscribe)}">Unsubscribe from sales follow-ups</a>`,
  });
  return {
    to:{address:email},replyTo:'Fund@getcredify.io',subject,...design,
    text:[intro,...paragraphs,cta+'\n'+book,signoff,footer,'Unsubscribe from sales follow-ups\n'+unsubscribe].join('\n\n'),
    headers:{'List-Unsubscribe':'<'+unsubscribe+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'},
    disableFileAccess:true,disableUrlAccess:true,
  };
}
