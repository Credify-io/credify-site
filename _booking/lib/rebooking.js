import { button, renderEmail, escapeHTML } from './email-layout.js';

const book = 'https://getcredify.io/apply/';
export const series = [
  {
    day:1, subject:'Would another time work better?', headline:['Plans','change.'],
    paragraphs:[
      'Some days, the calendar is the first thing to go. Thanks for letting us know you couldn’t make your call.',
      'If you’d still like to talk through funding for your business, pick a time that gives you a little breathing room. We’ll keep it to 20 minutes.',
    ], cta:'Find a better time',
  },
  {
    day:3, subject:'What would you do with the funding first?', headline:['Start with','one goal.'],
    paragraphs:[
      'Maybe you’d buy inventory before a busy stretch. Maybe you’d hire someone so you could finally step away from the day-to-day work.',
      'What would you do first? Bring that answer to your call and we’ll work backward from there, starting with how much you might need and when.',
    ], cta:'Talk through my plans',
  },
  {
    day:6, subject:'One question is plenty for a first call', headline:['Bring one','question.'],
    paragraphs:[
      '“What will a lender want to see?” is a perfectly good place to start.',
      'If you’ve been waiting until you have every document ready, you can put the paperwork aside for this conversation. We can talk through what’s worth gathering next.',
    ], cta:'Choose a time to talk',
  },
  {
    day:10, subject:'If a bank said no, what did they tell you?', headline:['A second','look.'],
    paragraphs:[
      'A short decline letter can leave a long list of questions. If you’ve had one, what part of the decision was hardest to make sense of?',
      'We can spend your call unpacking the feedback and discussing what you might want to address before applying again.',
    ], cta:'Get a second perspective',
  },
  {
    day:15, subject:'How would a payment fit in a slower month?', headline:['Think past','the offer.'],
    paragraphs:[
      'Picture a month when a big customer pays late. What payment would still feel manageable alongside payroll, rent and inventory?',
      'That’s a useful question to ask before comparing funding options. Let’s talk through the timing of money coming in and going out of your business.',
    ], cta:'Talk about cash flow',
  },
  {
    day:22, subject:'Is it the timing, or is there a question we can answer?', headline:['Let’s make','it easier.'],
    paragraphs:[
      'If the available times don’t fit your workday, reply with a couple of windows and your time zone. We’ll see what we can do.',
      'And if you’re still deciding whether a call would help, feel free to reply with one question first. Please leave out account numbers and private documents.',
    ], cta:'See available times',
  },
  {
    day:30, subject:'One last note about your Credify call', headline:['Whenever','you’re ready.'],
    paragraphs:[
      'We’ll leave the next step with you. This is our last follow-up about the call you cancelled.',
      'If funding is still on your mind, we’d be glad to hear what’s changed since you first reached out. If your plans have shifted, there’s nothing you need to do. You can always come back to this email.',
    ], cta:'Book another appointment',
  },
];

export async function rebookingEmail({email,index,address,unsubscribe,noShow=false}) {
  const {subject,headline,cta}=series[index];
  const paragraphs=[...series[index].paragraphs];
  if(noShow && index===0) paragraphs[0]='We missed you on our call. We know how quickly a workday can change, and we’d be happy to find another time.';
  if(noShow && index===6) paragraphs[0]='This is our last note about finding another time to talk. We’ll leave the next step with you.';
  if (!address?.trim() || !unsubscribe) throw Error('Missing campaign footer');
  const intro = 'Hi there,';
  const signoff = 'The Credify team';
  const footer = 'Promotional email from Credify · '+address;
  const design=await renderEmail({
    subject,headline,preview:paragraphs[0],
    content:[intro,...paragraphs].map(p=>`<p style="margin:0 0 18px">${escapeHTML(p)}</p>`).join('')+
      button(book,cta)+`<p style="margin:24px 0 0">${signoff}</p>`,
    footer:`${escapeHTML(footer)}<br><a class="link" style="color:#0066cc" href="${escapeHTML(unsubscribe)}">Unsubscribe from rebooking emails</a>`,
  });
  return {
    to:{address:email},replyTo:'Fund@getcredify.io',subject,...design,
    text:[intro,...paragraphs,cta+'\n'+book,signoff,footer,'Unsubscribe from rebooking emails\n'+unsubscribe].join('\n\n'),
    headers:{'List-Unsubscribe':'<'+unsubscribe+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'},
    disableFileAccess:true,disableUrlAccess:true,
  };
}
