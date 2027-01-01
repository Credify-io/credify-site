import {button,renderEmail,escapeHTML} from './email-layout.js';

const desk='Fund@getcredify.io';
const completed=[
  ['Thanks for talking with us. Ready for the next step?', ['After','our call.'],
    'Thanks for making time for us. We know it takes some juggling to step away from a business you’re running.',
    'If you’d like to explore funding together, reply “Let’s start.” We’ll send you the next step for your application and explain what to expect.',
    'Help me get started','I’d like to start my application. What’s the next step?'],
  ['What would you like to know before you apply?', ['One','question.'],
    'We invited you to get started in our last note. You may have a question you’d like answered first.',
    'Maybe it’s “What will I need to provide?” or “How long could this take?” Send us the one question that matters most. We’ll start there.',
    'Ask a question','Before I apply, I’d like to know '],
  ['Want to see what you’ll need first?', ['A shorter','list.'],
    'One question worth answering early is how much time to set aside for the application. That’s easier to judge when you know what to have handy.',
    'Reply “Checklist” and we’ll help you sort out what to gather first and what can wait. You can keep your files right where they are for now.',
    'Request my checklist','Could you send me a checklist for starting my application?'],
  ['What if you’re still deciding how much to request?', ['Room to','decide.'],
    'A checklist can help with the paperwork. It can’t tell you what amount feels right for your business.',
    'If that’s the part holding you up, tell us what you’d like the funding to cover. A few words like “inventory for a new order” are enough to get the conversation moving again.',
    'Talk through my goal','I’d like to talk through the amount before applying. My goal is '],
  ['Would a short recap help you decide?', ['On the','same page.'],
    'By now you may be weighing the next step with a partner or someone on your team. It’s hard to pass along a whole conversation from memory.',
    'We can send you a short recap of the application process to share with them. Just reply “Recap” and we’ll put it in writing for you.',
    'Send me a recap','Please send me a short recap of the application process.'],
  ['Should we start now or give you some time?', ['Your','timing.'],
    'We’ve covered a few ways to get ready. There’s still the question of when this makes sense for you.',
    'If you’re ready, reply “Start” and we’ll help you begin. If you’re still weighing the timing, tell us when you’d like to get started and we’ll help you plan around it.',
    'Tell us what works','Here’s what works for me right now: '],
  ['One last note after our call', ['Over','to you.'],
    'Thanks again for taking the call. We’ll close out this series here so you have space to decide.',
    'If you’d like to move forward, even a few weeks from now, reply to this email. You won’t have to track down our first conversation to ask us how to begin.',
    'Start my application','I’m ready to take the next step after our call. Please help me begin.'],
];
const application=[
  ['How’s the application going?', ['You’ve','started.'],
    'Thanks for taking the next step after our conversation. Now that you’ve started your application, we’d like to make it easy to pick up where you left off.',
    'If you have a few minutes today, try finishing the next section. Need a hand getting back in? Reply here and we’ll help you find your way back.',
    'Help me continue','I’d like help getting back to my application.'],
  ['Is there one field you’re unsure about?', ['One field','at a time.'],
    'Last time we suggested picking up at the next section. Sometimes one unclear question is enough to stop you there.',
    'Send us the name of the field and we’ll explain what it’s asking for. Just the label is enough. Keep the answer itself in your application.',
    'Ask about a field','Could you explain what this field means? The label is '],
  ['Waiting on a document?', ['One less','loose end.'],
    'Once the questions make sense, finding the right file can take longer than filling out the form.',
    'If you’re missing something, reply with the type of document. We can help clarify what’s needed and how to provide it securely. Please leave attachments out of your reply.',
    'Ask about a document','I have a question about a document request. The document type is '],
  ['Want help checking what’s left?', ['A quick','check.'],
    'We’ve talked about tricky fields and missing files. If you’re unsure what’s still open, let’s narrow it down.',
    'Reply “Check” and we’ll help you work out what’s left before you submit. If you think you’ve already finished, tell us and we’ll check that too.',
    'Check what’s left','Could you help me confirm what’s left on my application?'],
  ['Would it be easier to finish together?', ['Let’s walk','through it.'],
    'If a written checklist still leaves you guessing, it might be quicker to talk.',
    'Reply with a couple of times and your time zone. We’ll find a time to walk through the remaining steps with you, so you can finish without going back and forth over email.',
    'Arrange a walkthrough','I’d like a walkthrough. My availability and time zone are '],
  ['Did you reach the final confirmation?', ['One last','check.'],
    'There’s a small detail that’s easy to miss on a busy day. Filling in the last field and submitting an application can be separate steps.',
    'If you’ve already submitted and didn’t see a confirmation, check with us before sending anything twice. A quick reply is enough for us to look into it.',
    'Check my status','Could you check whether my application was submitted?'],
  ['Keeping the door open for your application', ['Still here','for you.'],
    'This is our last application reminder. We know how easily a week of running a business can turn into a month.',
    'If you’d still like to finish, reply “Continue” and we’ll help you find the right next step. If you’ve already wrapped things up, thank you. There’s nothing else to do here.',
    'Help me finish','I’d like to finish my application. Can you help me with the next step?'],
];

export const sequences={completed,application};
export async function salesEmail({stage,index,email,address,unsubscribe}) {
  if(!address?.trim() || !unsubscribe) throw Error('Missing campaign footer');
  const [subject,headline,opening,ask,label,reply]=sequences[stage][index];
  const href='mailto:'+desk+'?subject='+encodeURIComponent('Re: '+subject)+'&body='+encodeURIComponent(reply);
  const safety='Please keep personal records, account numbers and attachments out of email.';
  const footer='Promotional email from Credify · '+address;
  const optOut='Unsubscribe from follow-up emails';
  const design=await renderEmail({
    subject,headline,preview:opening,context:stage==='completed'?'After your call':'Your application',
    content:['Hi there,',opening,ask].map(line=>`<p style="margin:0 0 18px">${escapeHTML(line)}</p>`).join('')+
      button(href,label)+`<p style="margin:24px 0 18px">The Credify team</p>
      <p class="muted" style="margin:0;font-size:14px;line-height:20px;color:#6e6e73">${safety}</p>`,
    footer:`${escapeHTML(footer)}<br><a class="link" style="color:#0066cc" href="${escapeHTML(unsubscribe)}">${optOut}</a>`,
  });
  return {to:{address:email},replyTo:desk,subject,...design,
    text:['Hi there,',opening,ask,label+' · Reply to '+desk,'The Credify team',safety,footer,optOut+'\n'+unsubscribe].join('\n\n'),
    headers:{'List-Unsubscribe':'<'+unsubscribe+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'},
    disableFileAccess:true,disableUrlAccess:true};
}
