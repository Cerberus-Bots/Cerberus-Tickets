# Cerberus Tickets · v1.2.0

A separate Discord support bot. It does not use Lavalink, Spotify, the Cerberus Music bot token, or a database server. It supports private tickets, assignment, guests, two-step closure and optional staff-only transcripts.

## Set up

1. In the [Discord Developer Portal](https://discord.com/developers/applications), make a **new** application named Cerberus Tickets. In **Bot**, enable **Message Content Intent** for full transcripts. Never use the current Cerberus Music token.
2. Install the new application into the support server with **bot** and **applications.commands** scopes. Give it View Channels, Send Messages, Read Message History, Embed Links, Attach Files, Manage Channels and Manage Roles. **Administrator is not required for the bot.** Ensure these permissions remain available for the bot in the panel, ticket category, and private transcript channel.
3. On Node.js **22.12+** (a maintained LTS version is recommended), upload the project files, run `npm ci`, and create a private `.env` from `.env.example`. Enter the separate token into the host’s private environment or private .env file, never GitHub, chat or Discord. Optionally set `DISCORD_GUILD_ID` to register commands in one server quickly. Enable Discord Developer Mode to copy its ID. Without it, the command is registered globally.
4. Run `npm start`. On Wispbyte, use `index.js` as the main file (or `npm start` if the startup UI takes a command); the project needs its npm dependencies installed before startup. Keep the `data/` folder across updates. Do not run two instances against the same state file or start it with your music bot’s token.
5. As a Discord administrator, run `/ticket setup staff:@Support channel:#support category:Tickets logs:#ticket-logs`. The last two options are optional. Create the role and channels beforehand. Just one panel is active per server; rerunning setup replaces the active panel for future tickets only.

### Ticket flow

- Use `/ticket queue` as support staff or an administrator in a server text channel. It replies privately with how many tickets you can see are open, unclaimed, or urgent, and shows the highest-priority ten. Inaccessible and deleted channels are excluded.

- Members select a topic (general support, report an issue, moderation appeal, or billing/account support), then fill in a short private form. Each member can open one ticket at a time per Discord server, with a brief cooldown after opening. Discord administrators can see normal private channels.
- Use **Claim**, **Release** and **Close request** buttons or `/ticket claim|release|close`. Use `/ticket status` for current ownership. Only staff can claim; the claimant or an administrator can release.
- `/ticket add member:@Name` and `/ticket remove member:@Name` are staff-only. Adding a guest exposes prior ticket history. A removed guest with independent staff/admin permissions may still have access.
- Only the opener or staff can close, and the same person must confirm within two minutes. With logging on, archive success is required before deletion; if an archive cannot be sent the channel is left intact. Without logs, closing deletes the ticket without archiving it. Discord administrator actions outside the bot are not intercepted.

### Transcript privacy

Let @everyone explicitly **deny View Channel** in the logs channel; only the chosen staff role and the bot member may have explicit View Channel allows. Make sure the log channel is not your public panel. Administrators inherently retain read access. The bot checks log permissions again before uploading. Transcripts are plain text with up to the 500 newest retrievable messages; they can contain personal details and links. Attachments are linked, not copied. Set an appropriate staff retention practice and remove transcripts you no longer need. Never share secrets in tickets.

### Persistence and tests

`data/tickets.json` stores setup, open ticket IDs, claims and guests. Back up this file privately, and keep it outside any web root. The optional `TICKET_STATE_FILE` points to a different persistent location. If the file is corrupt, fix or restore it rather than silently losing the records. If you remove a ticket channel manually, the bot removes its record when online or checks it on the opener's next request.

```bash
npm ci
npm run check
npm test
npm start
```

## Optional staff web dashboard

The web listener is **off by default**; ticket commands continue working without it. The dashboard can show open/claimed counts and the latest 100 open ticket records (number, topic, opening time and claim status), and publish a support panel with a staff role, panel channel, optional category and optional private transcript channel. Publishing uses the same checks and saved settings as `/ticket setup`. This is a one-panel release, not a public dashboard, analytics product, or browser ticket inbox.

1. Choose a verified HTTPS origin that you control. Do not set one on an HTTP-only public hosting plan.
2. For a same-machine reverse proxy, set `DASHBOARD_ORIGIN=https://tickets.example.com`, `DASHBOARD_PORT=8080` and leave the listener on `127.0.0.1`. Terminate HTTPS at the proxy, forward only the `/dashboard` path and its child paths, preserve the original **Host** and **Origin** headers and serve no shared caches. Do not expose port 8080 publicly. The service does not trust forwarding headers.
3. To serve native HTTPS directly on a mapped port, set `DASHBOARD_BIND=0.0.0.0` and provide both `DASHBOARD_TLS_CERT` (PEM full chain) and `DASHBOARD_TLS_KEY` (PEM private key). Set `DASHBOARD_ORIGIN` to the exact public browser origin, including its port if not 443. Store TLS files outside a served directory and protect their file permissions. Ensure the mapping supports TLS to the app and produces the exact configured Host; do not use public HTTP between the browser and app. On Wispbyte, set `DASHBOARD_PORT=15299` for the current Cerberus Tickets allocation **only if** the browser-to-app path is verified as HTTPS or there is a verified trusted local HTTPS reverse proxy, with headers preserved. Provider subdomain availability does not by itself verify TLS.
4. Restart the dedicated bot. As a server Administrator, run `/ticket dashboard` and open the ephemeral pairing link. Click **Open dashboard**. Do not share the link: it is a one-time bearer credential to this server, valid for three minutes. The Discord user’s live Administrator permission is checked when the code is exchanged and on each protected read/write. Closing the bot also invalidates all pairings and 20-minute browser sessions.
5. Test against a nonproduction Discord server first. Post a panel, open a ticket as a non-staff member and refresh the dashboard. Verify an unrelated server cannot be selected, and removing Administrator rights denies dashboard access. The web UI never serves ticket message bodies or transcripts. Transcripts remain in Discord’s private logs.

For **localhost development only**, set `DASHBOARD_LOCAL_DEV=true`, `DASHBOARD_ORIGIN=http://127.0.0.1:8080` and `DASHBOARD_PORT=8080`. The special development cookie is deliberately not marked Secure because this mode is hard restricted to loopback. Do not port-forward this mode; it is only for a browser on the same computer.

### Ticket priority and handoff

- Support staff can set `/ticket priority level:low|normal|high|urgent`. New tickets and older tickets without a priority show **Normal**.
- The current claimant or a server administrator can use `/ticket transfer member:@Name` on a claimed ticket. The new claimant must be a human in the same server with the ticket's support role or Administrator access. Handoffs change the assigned staff member, not the member who opened the ticket.
- `/ticket status` shows the ticket priority and the current claim.
