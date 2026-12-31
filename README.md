<div align="center">
  <img src="docs/cerberus-tickets-logo.png" width="112" alt="Cerberus Tickets three-headed hound logo">
  <h1>Cerberus Tickets</h1>
  <p><strong>A private support desk for Discord.</strong></p>
  <p>Route requests to the right team, work the queue, and close tickets without putting conversations on the public web.</p>
  <p><a href="#quick-start">Quick start</a> · <a href="#commands">Commands</a> · <a href="#privacy-and-transcripts">Privacy</a> · <a href="docs/support-launch.md">Support launch checklist</a> · <a href="https://cerberus-tickets.pages.dev/">Official website</a></p>
</div>

This README is the public installation and command guide. Visit the [Cerberus Tickets website](https://cerberus-tickets.pages.dev/) for product information; the private admin dashboard is separate and off by default.

## Cerberus Tickets 2.0 beta

Version 2 is an original expansion of the existing multi-server bot. The staff dashboard introduces a searchable queue, named panel editor with live preview, private archive and reopen actions, and staff reporting. Ticket panels support custom topics, buttons or menus, intake questions, role requirements, opening hours (UTC), durable creation cooldowns, desk limits, priority defaults, and saved staff replies.

This release candidate is not a live deployment. The dashboard uses existing Discord administrator pairing rather than a separate password/OAuth account. Payments, automatic inactivity-based deletion, and direct transcript downloads from the web are intentionally not included.

## What it does

- **Route support:** use different ticket panels for support, appeals, or billing, each with its own team, category, and optional logs.
- **Keep work moving:** claim or transfer tickets, set priority, or see your private queue with urgent tickets first.
- **Close with a clear decision:** let the opener accept a staff resolution request or keep the ticket open. Nothing auto-deletes when the request expires.
- **Keep records private:** export a snapshot while a ticket is open, or save a transcript before deleting it. Both go only to the panel’s configured private log channel.
- **Optional admin dashboard:** search ticket metadata, manage named panels, archive or reopen channels, and review retained staff analytics over a verified HTTPS connection. Ticket messages and transcripts are never served by the dashboard.

Cerberus Tickets runs separately from Cerberus Music. No Lavalink, Spotify, or database server is required.

## Upgrading safely

Back up the persistent `TICKET_STATE_FILE` and existing application files before testing the beta. The v1 state schema remains readable; optional v2 metadata is added on demand. Keep the same state path, token and server configuration. Use a separate development application/server first, verify member permissions, and run `npm ci`, `npm run check`, and `npm test`. Do not blindly downgrade a v2 state with archived channels: reconcile Discord channel access and restore a consistent backed-up state. Never run two bot instances against the same JSON file.

No new dependency or separate database is required. The host still needs a private persistent disk, and the dashboard needs verified HTTPS or explicit loopback development.

## Quick start

### 1. Install the Discord application

Use a separate app in the [Discord Developer Portal](https://discord.com/developers/applications). Enable **Message Content Intent** on its **Bot** page (this build requests it for transcripts). In **Installation**, choose **Guild Install** with `bot` and `applications.commands`. Use the installation link and **Add to Server**.

Give the bot **View Channels**, **Send Messages**, **Read Message History**, **Embed Links**, **Attach Files**, **Manage Channels**, and **Manage Roles**. It does not need Administrator. Make sure those permissions still apply in your panel channel, ticket category, and private logs.

### 2. Run the bot

Use Node.js 22.12+ (Node.js 24 LTS recommended).

```sh
git clone https://github.com/Cerberus-Bots/Cerberus-Tickets.git
cd Cerberus-Tickets
npm ci
cp .env.example .env
# Set DISCORD_TOKEN in the private .env, then:
npm start
```

Set `DISCORD_TOKEN` to the **Cerberus Tickets** token, not the music bot’s token. Do not send it in chat or commit it. Set `DISCORD_GUILD_ID` only if you want commands registered for one server; leaving it blank registers them globally. On Wispbyte, use `index.js` as the main file and Node.js 24.

### 3. Post your first panel

Create a staff role, a panel text channel, and, if wanted, a category and a separate private logs channel. In Discord, as a server Administrator, run:

```text
/ticket setup staff:@Support channel:#support category:Tickets logs:#ticket-logs
```

Only `staff` and `channel` are required. Test from a regular member account: open a ticket, confirm an unrelated member cannot see it, then claim and resolve it as staff.

## Panels

The command above creates the default panel. To keep support and appeals separate, post another panel with its own settings:

```text
/ticket setup panel:appeals staff:@Moderators channel:#appeals category:Appeals logs:#appeal-logs
```

Use `/ticket panels` to find active panels. There can be up to 12 named panels plus the default. Use 1–24 lowercase letters, numbers, and hyphens in a panel name; start and end with a letter or number. Reposting the same panel replaces only its old message as the way to open new tickets. Existing ticket channels and their staff assignments are unchanged. Legacy panels retain **one open ticket per server**. Configured panels may allow one to five active tickets per member at their desk, with an overall cap of five per server. Archived tickets do not use an open slot.

## How a ticket works

1. A member picks a topic on a panel and submits a description. The bot makes a private channel; the panel’s limits, role requirements, and working hours are enforced again when the form is submitted.
2. Staff use the private queue to claim, prioritize or transfer tickets. Guests are optional and can see prior messages if added.
3. Staff can archive the channel without deleting it and reopen it later, or request resolution and wait for the opener to decide, or an eligible user can preview and confirm immediate closure. If private logs are configured, archiving must succeed before deletion.
4. Admins can run `/ticket check` for the default panel or `/ticket check panel:appeals` for a named panel. It reports the current setup without changing it or reading ticket conversations.

## Commands

| Command | Who uses it | What it does |
| --- | --- | --- |
| `/help` or `/ticket help` | Anyone in the server | Privately read the workflow and command guide. |
| `/ticket faq topic:…` | Anyone in the server | Read one of six predefined public support answers, if enabled. |
| `/ticket check [panel:appeals]` | Administrator | Privately verify a panel message, support role, category, logs and relevant bot permissions. |
| `/ticket setup`, `/ticket panels` | Administrator | Post a panel and list active panels. |
| `/ticket status` | Opener, staff, invited guests | See the current priority and claim. |
| `/ticket queue` | Support staff, Administrator | Privately list open tickets you can see, urgent first. |
| `/ticket claim`, `/ticket release` | Staff; release by claimant or Administrator | Take or give up an assignment. |
| `/ticket priority level:urgent` | Staff | Set Low, Normal, High, or Urgent. Older tickets default to Normal. |
| `/ticket transfer member:@Staff` | Claimant or Administrator | Hand a claimed ticket to another eligible staff member without changing its opener. |
| `/ticket add member:@Name`, `/ticket remove member:@Name` | Staff | Manage guest access. A new guest can see earlier messages. |
| `/ticket export` | Staff | Save a transcript snapshot to private logs without closing the ticket. |
| `/ticket resolve reason:…` | Staff | Ask the opener to close the ticket or keep it open. |
| `/ticket close` | Opener or staff | Preview immediate, permanent closure. The same person must confirm within two minutes. |
| `/ticket archive reason:…`, `/ticket reopen` | Staff | Hide the ticket from its opener/guests, or restore their access. Administrators retain access. |
| `/ticket html` | Staff | Export an escaped HTML snapshot to the configured private logs. |
| `/ticket tag slot:1` | Staff | Send a saved reply configured for the ticket's panel. |
| `/ticket rename name:account-help` | Staff | Add a descriptive channel name without altering ticket identity. |
| `/ticket rate number:7 stars:4` | Original opener | Rate a recent resolution once, within 7 days. |
| `/ticket staffstats` | Administrator | View retained support activity and feedback. |
| `/ticket dashboard` | Administrator | Get a short-lived one-time link if the optional web dashboard is configured. |

Archive and reopen update channel overwrites in a single Discord request. Unexpected overwrites are refused. If the process stops during a permission update, staff must retry that same action; other ticket mutations are blocked until it succeeds. Reopening respects current ticket limits.

A resolution request remains valid for 24 hours. Only the original opener can choose **Close ticket** or **Keep open**. If they do not answer, it expires without closing anything.

## Privacy and transcripts

- Ticket channels are visible to the opener, panel staff, any added guests, and Discord administrators. Only add guests who need to read the thread.
- For transcripts, explicitly **deny View Channel to @everyone** in the separate logs channel. Only allow the chosen staff role and the bot as explicit overrides. Discord Administrators retain their normal access. The bot rechecks log permissions before uploading a file.
- A transcript can contain up to the newest 500 messages. Attachments are **linked**, not copied. If configured archiving fails, the bot does not delete the ticket. With no logs channel, a confirmed close deletes without a transcript.
- The web dashboard does not read ticket messages or transcripts. Do not enter credentials or payment details into tickets, and set a retention policy for staff logs.

## Optional public FAQ

The FAQ is **off by default**. To enable it, set `VEYRA_SUPPORT_ORIGIN` on the bot host to the verified public HTTPS origin of your [Veyra Public Support API](https://github.com/lowtidecoder/veyra-api) installation, without a path, then restart. The bot calls `POST /v1/lookup` only with a hard-coded public question matching the chosen topic. Discord replies privately; the API never receives Discord IDs, ticket contents, transcripts, or free-form input. It cannot watch or train on conversations. A bad configuration disables only the FAQ; if the API is unavailable, the bot still serves `/ticket help` and all core ticket commands.

The opt-in FAQ integration uses the shared npm client from [Veyra Public Support API](https://github.com/lowtidecoder/veyra-api/tree/main/sdk). The lockfile pins the exact published [npm package](https://www.npmjs.com/package/@lowtidecoder/veyra-support/v/1.0.0) with its integrity hash. All dependencies resolve through the official npm registry, including on hosts that reject remote tarball URLs. No API base URL is configured by default.

## Optional web dashboard

The web dashboard is **off by default**. This public guide is not the dashboard. Once enabled, it has three sections:
- Overview and queue: latest 100 open/archived ticket records, search/status/priority filters, Discord links, and confirmed archive/reopen actions.
- Panel builder: create or load a named panel; preview topics and form questions before publishing. Reposting only replaces the selected panel, not existing ticket channels.
- Staff analytics: assigned tickets, recent resolutions, optional star ratings and time to first claim. The newest 1,000 resolution records per server are retained; pre-v2 closures are not fabricated. Reopened tickets no longer count as resolved. The dashboard stores no transcript bodies and exposes no ticket opener IDs in its metadata response; administrator-only staff attribution is shown.

1. Set `DASHBOARD_ORIGIN` to the exact verified HTTPS origin, without a path. For a private same-machine HTTPS reverse proxy, leave `DASHBOARD_BIND=127.0.0.1` and set `DASHBOARD_PORT` to the internal port. Preserve the browser’s Host and Origin and forward `/dashboard` and its child paths. Do not publicly expose the internal port.
2. For native public TLS, set `DASHBOARD_BIND=0.0.0.0` with both `DASHBOARD_TLS_CERT` and `DASHBOARD_TLS_KEY`. Keep TLS files private. A hosting subdomain alone does not prove that traffic to the application is secure. Do not enable public HTTP or relax the Host/Origin checks.
3. Restart and run `/ticket dashboard` as a Discord server Administrator. Use the link once within three minutes; never share it. Sessions expire after 20 minutes, and current Administrator permission is checked on every protected request. Restarting invalidates sessions and pairing links.

For local-only development, see `.env.example`; the development listener is restricted to loopback.

## Back up and upgrade

Stop the bot before replacing its files if your host does not roll updates atomically. Keep the private `.env` and `data/tickets.json` (or the file named by `TICKET_STATE_FILE`). Back them up securely and never run two instances against the same state file. Existing v1.2 panels and tickets carry forward; no database migration is required.

```sh
npm ci
npm run check
npm test
```

If `/ticket` is missing, check **Server Settings → Integrations** and confirm you installed the app **to the server**. Try a regular server text channel as an admin, not a DM. Check the host console for the logged-in bot name and command registration, but never post your token.

<sub>Workflow inspiration: <a href="https://docs.tickets.bot/dashboard/ticket-panels">Tickets panels</a>, <a href="https://docs.tickets.bot/features/close-requests">Tickets close requests</a>, <a href="https://ticketsbot.org/docs/dashboard/panels">TicketBot panel management</a>, <a href="https://docs.tickettool.xyz/">Ticket Tool’s support workflow</a>, and <a href="https://top.gg/tag/ticket-bot">the broader top.gg ticket-bot category</a>. Cerberus Tickets is independent of these projects.</sub>
