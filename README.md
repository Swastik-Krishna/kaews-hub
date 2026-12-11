# KAEWS Chronicle

A student-society volunteer and event hub with a newspaper-style front page. The local demo uses fictional events, accounts, stories, and generated editorial photographs.

![KAEWS Chronicle desktop front page](docs/front-page.jpg)

[Mobile front page](docs/mobile-front-page.jpg)

## Run locally

Requires Node.js 24 or later. From this directory, run:

```sh
node server.mjs
```

Open [localhost:4173](http://127.0.0.1:4173). In **Volunteer login**, select **Volunteer**, **Vice President**, or **President** to try the seeded accounts, or create a new volunteer account. The app saves the local demo in `data/demo.sqlite`. Use `DATABASE_PATH=:memory: node server.mjs` for a fresh demo on every start.

## Events and permissions

The President and Vice President need the Admin role to schedule or edit an event, check in existing tickets, or change its status. Events start as Upcoming. Use **Update status** to mark an event Completed or Cancelled. **Event History** starts collapsed and lists only completed events. The public gallery accepts JPEG, PNG, WebP, and GIF files up to 8 MB and MP4 or WebM files up to 24 MB, with up to 20 files per event. Uploads open after the event is marked Completed.

Society members have read-only event access and can see their existing tickets. The event calendar and editor use India Standard Time.

## Head, Rescue Log, and Dashboard

**Head** lists the President, Vice President, and each domain’s lead and points of contact. Attendance comes from recorded event check-ins. Admins can create domains, move members, assign leadership and domain roles, and review directory change history. Leads can rename and manage their own domain. Use the phone and email visibility switches to publish those fields to signed-in members. Switches start off. Change history records the fields affected by contact edits and omits the private values.

**Rescue Log** records when and where the rescue happened, the description, the reporter’s contribution, and up to four photos. Reports keep their original domain. Reporters can review their own submissions, leads can review and update reports in their domain, and Admins can review and update all reports. The former task and drive records are retained in SQLite.

**Dashboard** counts events marked Completed, member accounts, rescue reports, and membership per domain. A non-Admin lead sees their own domain’s metrics and can enter reported totals or clear them to use counts calculated from records. Reported totals appear only in the domain view. Society totals still come from the records. Saved social links appear in both the footer and dashboard.

## Forms, notices, and donations

Admins can add and edit a Google Forms link, type, opening and closing times, and audience in **Forms**. KAEWS reveals the link to eligible visitors during the open period. Set the corresponding sharing permissions in Google Forms to enforce access at the external URL. A recruitment form with a matching audience drives the countdown banner.

When publishing a notice, choose its target audience and optionally add a Google Meet link. Restricted notices and their meeting links are returned only to eligible accounts. The email for a restricted notice prompts the recipient to sign in to read it.

Admins can configure a UPI ID and payee under **Rescue Log → Donation settings**. A configured ID enables a payment QR with a case-specific note for each rescue report. Payments are not verified automatically. Leave the UPI ID blank to hide the donation option. [UPI intent parameters](https://developers.google.com/pay/india/api/android/in-app-payments)

## Stack and API

The browser uses HTML, CSS and JavaScript. The responsive interface uses skeleton screens during loading and short transitions between sections. [Lenis](https://github.com/darkroomengineering/lenis) handles smooth scrolling, with native touch scrolling and support for reduced motion.

A single Node.js service serves the UI and REST API, stores data and uploaded photos in SQLite, and authenticates requests with revocable JWT sessions in HTTP-only cookies. QR generation runs on the server. Camera decoding uses the bundled [jsQR](https://github.com/cozmo/jsQR) library.

The running app includes a [REST API guide](http://127.0.0.1:4173/api/docs) and an [OpenAPI specification](public/openapi.json). The baseline database schema is in [schema.sql](schema.sql). The server applies pending [SQLite migrations](migrations) at startup.

## Hosted setup

The included [Render Blueprint](render.yaml) configures a single Node service with a persistent disk. Connect a repository containing this project to Render and create a Blueprint from it. The service uses a paid Starter instance and a 1 GB disk. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` during setup. The admin password must have at least 12 characters. Render generates the session signing secret. Use the service’s HTTPS URL after deployment. [Render Blueprint reference](https://render.com/docs/blueprint-spec) · [Persistent disk documentation](https://render.com/docs/disks)

For another host, run `node server.mjs` with `NODE_ENV=production`, a random `JWT_SECRET` of at least 32 characters, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`. Set `DATABASE_PATH` to a writable persistent volume. Production listens on `PORT` and uses secure cookies. The public noticeboard starts empty.

To enable announcements by email, add `RESEND_API_KEY` and `MAIL_FROM` using a verified sender, for example `KAEWS Chronicle <notices@example.org>`. The server processes its SQLite outbox about once a minute. The local demo saves subscription preferences and suppresses outbound mail. [Resend send-email API](https://resend.com/docs/api-reference/emails/send-email)

## Image credits

The [image assets and generation prompts](docs/image-credits.md) are included with the source.
