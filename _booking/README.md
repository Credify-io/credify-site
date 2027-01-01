# Credify booking email

GitHub Pages serves the website. The `_booking` directory is excluded from the
site build and deploys separately to the `credify-booking` Vercel project in
the `credify-io` team. The browser submits JSON from `https://getcredify.io` to
`https://credify-booking.vercel.app/api/booking`.

Set `BOOKING_SENDER` and `BOOKING_APP_PASSWORD` as sensitive production variables
in Vercel. The sender must be the primary Workspace mailbox that owns the
`Fund@getcredify.io` alias. The website sends a single message to the alias
and blind copies that same primary mailbox to ensure Inbox visibility.
If the alias moves, update the sender and password together before redeploying.
The applicant is the reply address. The request does not reserve a calendar slot.

From this directory, run `npm ci` and `npm test` with Node.js 20 or later.
Tests use an in-memory mail transport. For a release, verify the linked Vercel
project and run `vercel deploy --prod --scope credify-io` from this directory.
Deploy the service before publishing any dependent changes to the site.

An HTTP success means the mail server accepted the message for the alias.
Check the receiving Inbox and delivery notices when changing mail routing.
Rate limiting and duplicate suppression are local to each running instance.
No request database is used.
