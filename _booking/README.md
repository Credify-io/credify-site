# Credify booking email

GitHub Pages serves the website. The `_booking` directory is excluded from the
site build and deploys separately to the `credify-booking` Vercel project in
the `credify-io` team. The browser submits JSON from `https://getcredify.io` to
`https://credify-booking.vercel.app/api/booking`.

Set `BOOKING_SENDER` and `BOOKING_APP_PASSWORD` as sensitive production variables
in Vercel. The sender must be the primary Workspace mailbox that owns the
`Fund@getcredify.io` alias. The website sends the full request to the alias
and blind copies that same primary mailbox to ensure Inbox visibility.
If the alias moves, update the sender and password together before redeploying.
The applicant is the reply address on this internal message. The funding
desk receives the full details in HTML and plain text. The two emails share
the layout and clock in `lib/email-layout.js`. Only `lib/funding-request.js`
renders private fields. Escape user text and encode link destinations there.

Once Google accepts the desk email, the handler uses Vercel's `waitUntil` to
send a separate HTML and plain-text receipt to the applicant. Its reply
address is the funding alias. No applicant-supplied text is interpolated into
the receipt. The server matches the picker's weekday and date to the upcoming
calendar window, preserves the requested Eastern wall time, and includes the
year. This acknowledges the request without reserving a calendar slot.

The embedded PNG clock is chosen by minutes after midnight. To regenerate the
16 illustrations, run `node scripts/clocks.js` with `rsvg-convert` installed.
Commit the resulting files in `lib/clocks`. The textual date and time work
independently of the artwork.

From this directory, run `npm ci` and `npm test` with Node.js 22 or later.
Tests use an in-memory mail transport. For a release, verify the linked Vercel
project and run `vercel deploy --prod --scope credify-io` from this directory.
Deploy the service before publishing any dependent changes to the site.

An HTTP success means the mail server accepted the message for the alias.
Check the receiving Inbox and delivery notices when changing mail routing.
Rate limiting and duplicate suppression are local to each running instance.
Requests with the same address and time get one receipt in five minutes.
At most three receipts per mailbox are sent in 15 minutes per instance.
A temporary SMTP rejection gets one retry. Other client delivery failures
are logged without personal information and leave the original request intact.
No request database is used.

## Staff approval

Only the desk email includes the Confirm booking link. It opens a review
page on the production booking origin. The encrypted fragment expires at the
requested time. New browsers must first verify access to the funding inbox.
A secure HTTP-only cookie remembers that browser for 30 days. The code is
valid for 10 minutes and send/attempt limits are per running instance.

Set two additional sensitive variables in production. `BOOKING_APPROVAL_KEY`
is a random 32-byte base64url key. Rotating it invalidates all links and
browser sessions. `BOOKING_CALENDAR_OAUTH` holds a JSON object containing
client_id, client_secret and refresh_token for the primary calendar owner.
Use a separate grant with calendar.events.owned and identity verification
only. Reauthorize if the grant expires or is revoked. Never log links,
credentials, PINs or client payloads.

Only an explicit confirmation POST schedules the requested 20 minutes.
The server checks busy events on the primary calendar and uses a stable
Google event ID per slot to handle duplicate confirmations. Calendar sends
the guest invitation with the generated Meet link, phone arrangement or
Zoom guest link. No funding details or applicant notes are included.
After booking, use Google Calendar to change or cancel an event.

## Zoom scheduling

`BOOKING_ZOOM` is a sensitive production JSON secret with accountId, clientId,
clientSecret and host. The private Zoom Server-to-Server OAuth app requires
`meeting:write:meeting:admin`, `meeting:read:meeting:admin`,
`meeting:update:meeting:admin` and `meeting:delete:meeting:admin`.
The server always uses the configured host.
With no credential configured the staff page asks for an existing Zoom link.

After verification and explicit confirmation the service creates a private
Calendar hold without guests. Only its creator schedules Zoom. The server
uses the guest join URL to update the hold and invite the applicant. It
does not send business details to Zoom or store the host start URL.
If scheduling is interrupted, check the Zoom meeting list before retrying.
Use the original approval page to paste the guest link to finish the hold,
or choose another call type. Only generated meetings with a private binding
from the create response can be changed on Zoom. The encrypted binding is
specific to the Google event, meeting number, Zoom UUID and configured host.
Never store or log the host start URL.

## Final client email

After a new event is saved, the approval function sends a separate branded
email in addition to Google's invitation. It uses the event start and end in
Eastern time, the guest Zoom URL or Google Meet link, or the phone number the
advisor approved. Replies go to the funding inbox. The initial request receipt
is unchanged. Calendar replays, conflicts and incomplete Zoom holds never
send another message. If a Meet link is still pending after polling or SMTP
acceptance cannot be verified, the staff page prompts manual follow-up.
The event remains booked. Later edits in Google Calendar do not trigger
another branded confirmation.

## Automatic reminders

Vercel runs `GET /api/reminders` every minute in production. Set a random
`CRON_SECRET` as a sensitive production environment variable before deploying.
Requests without the scheduler's matching bearer token are rejected. The job
uses the same Calendar grant and mail sender as the approval service.

Only final events created by this booking service with the private
`credifyReminders=v1` marker are eligible. No separate client database or
scheduled copy of the meeting link is used. The job checks the current
calendar event, its organizer, the original guest and their RSVP. It
excludes cancelled, declined and recurring calls, removed guests, incomplete
Zoom holds, stale requests and non-Credify events. Keep the phone instruction
in the event description, or the Zoom guest link in the location field.
Meet uses the current Calendar conference link. Preserve the event when
rescheduling. A replacement event created by hand is not enrolled.

The offsets are 24 hours, 6 hours, 3 hours, 1 hour, 30 minutes and 5 minutes
before the current start. Elapsed-time calculations use the event instant.
Email times use America/New_York. The scheduler skips deadlines before
approval and allows up to two additional minute ticks for a delayed trigger.
There is no bulk catch-up after an outage.

A conditional Calendar update claims each interval for that start time using
the event version before sending. The private claim prevents parallel sends.
It records the attempt, not proof of inbox delivery. Explicit temporary SMTP
rejections retry once. An ambiguous failure is not automatically replayed.
Check Vercel logs for 5xx responses on /api/reminders and the sender's inbox
for delivery notices. Logs contain aggregate counts, not contact details.

## Client schedule changes

The confirmed call email and every reminder include action-specific encrypted
links. They expire at the appointment start. Treat these links as private.
Anyone with a forwarded link can review and confirm the corresponding action.
The standalone page reads the fragment and sends it only to the same-origin
management API. A page view cannot change or cancel a call.

Clients choose from open, 20-minute slots on the same half-hour grid as the
booking form, from tomorrow through day 14 in America/New_York. The service
checks availability again before writing. Google event version checks reject
stale changes. A move updates the original Google Calendar event in place,
preserves its call details, resets the reminder timeline, and issues a new
confirmation with fresh links. Older links no longer apply. A cancellation
removes the event and ends reminders. Google Calendar sends guest updates.
For automatically created Zoom calls, check the host, meeting identity and
current time before accepting a change. A move reserves the new time on
Calendar and updates the same Zoom meeting. A cancellation marks the
event pending, deletes the Zoom meeting, verifies its absence, then removes
the Calendar event. Reminders pause during sync. A private marker lets the
minute job retry incomplete changes after a 90-second lease. Only the winner
of a conditional calendar update sends the reschedule confirmation.
If repeated failures appear in the scheduler logs, check the Zoom grant and
both schedules. Pasted links, legacy calls without a binding and edits made
directly in the provider dashboards require separate manual management.

### Internal change notifications

After a client reschedules or cancels through the booking links, send one
branded update to Fund@getcredify.io with the verified guest as Reply-To.
For managed Zoom meetings, wait for both schedules to agree, including on
recovery. New approvals store an encrypted name and business on the private
organizer copy for identification. Older events fall back to the guest email.
The service retries an explicit temporary SMTP rejection once. Check logs
for "Funding desk change notification failed" if delivery fails. A mail
failure leaves the calendar change intact. Direct calendar edits do not
trigger these messages.

After a client cancellation, the same completion handler independently
sends a receipt to the verified guest. It links to the public booking form
and contains no previous meeting or management links. Check logs for
"Client cancellation receipt failed" if the client reports a missing email.

## Client rescheduling and rebooking

A successful move sends one updated confirmation with the previous and new
Eastern time ranges, current phone or joining details and fresh controls.
The normal reminders follow the new time.

Rebooking emails are disabled by default. Activation requires a dedicated
private Blob store linked through BLOB_READ_WRITE_TOKEN, a verified business
mailing address in REBOOKING_ADDRESS and REBOOKING_ENABLED=yes. Keep the
storage connection and approval key stable for unsubscribe requests even
when sending is paused. The ledger stores encrypted addresses while active
and keyed digests for permanent opt-outs. Preserve these on key rotations.
The schedule checks every 15 minutes between 10 am and 5 pm Eastern.
Days 1, 3, 6, 10, 15, 22 and 30 follow a new client cancellation. No backfill
for old cancellations, skipped steps or test bookings. A new accepted form
request, confirmation or move with the same email ends the sequence.
Only changes through Credify trigger these actions. For manual bookings
and opt-out replies, stop the campaign for that address separately.
Concurrent sends use a conditional claim before SMTP. An ambiguous failure
can skip an email. Check logs for rebooking delivery and list update errors.

For a missed call, within seven days after the appointment ends, create a
separate event named "Credify no-show" on the organizer’s primary calendar.
Use the original start date and time, no guests, no recurrence and private
visibility. Leave the original Credify event in place. The marker is checked
against a single verified booking. Removing it stops subsequent follow-ups.
No-shows receive a different opening and closing. A later booking suppresses
the earlier series. The build checks private storage and read access to
the calendar when production sends are enabled.

## Marking attendance from Fund

New request emails include a separate attendance link. Sign in with the
same Fund verification flow used for approvals. Review the actual confirmed
time, then mark a missed call after it ends and within seven days of its
start. Reopen the link to undo. A unique private event reference follows
the appointment through reschedules. Only the organizer copy is patched,
without guest updates or a second event. The existing attendance scan
checks the flag before follow-ups. Keep using the separate marker for
legacy requests that predate this button.

## Sales follow-ups

In a new Fund request, open a status button and confirm the verified guest
and appointment. Call completed starts the post-call series after the call.
Application started replaces it with the application series. Mark Client
converted to suppress sales mail across bookings for that address. The
separate Stop sales follow-ups control handles requested opt-outs.
Both suppression actions persist. Scheduled appointment messages continue.

The series use the rebooking cadence of days 1, 3, 6, 10, 15, 22 and 30.
A mailbox has one sales sequence at a time. Each email invites a reply to
Fund@getcredify.io. Staff handle replies and update status manually. The service
does not infer application progress from replies or a CRM. Test bookings
do not enroll. Links require desk verification and a matching Calendar
event. Reading the link leaves campaign state unchanged.

## Reply handoff

Every five minutes, including before a sales batch, the scheduler checks
Gmail All Mail in read-only mode via IMAP using the existing booking sender.
It searches for active clients, reads envelopes and selected headers, and
does not download message bodies or mark messages read. Keep All Mail
available to IMAP. A mailbox check error defers sales delivery.

Messages must come from the enrolled address and go to Fund or the booking
sender. Match a tracked message ID in the thread or the expected reply
subject, including the prefilled subject on sales buttons. Ignore recognized
automatic responses. Replies from different addresses, messages in spam or
trash, and new messages with unrelated subjects may not match.

A reply removes the encrypted delivery address from the active roster and
pauses automated sales outreach across bookings for that address. There is
no timer to restart it. For post-call or application follow-ups, reopen the
same Fund status link and confirm Resume follow-ups to continue with the
next unsent step the next day. Rebooking threads stay with staff until a
new sales stage is explicitly started. Conversion and unsubscribe remain
permanent. Receipt, Calendar and appointment reminder paths are independent.
