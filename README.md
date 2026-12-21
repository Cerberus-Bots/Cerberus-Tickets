# Cerberus Tickets · v1.0.0

A separate Discord support bot. It does not use Lavalink, Spotify, the Cerberus Music bot token, or a database server. It supports private tickets, assignment, guests, two-step closure and optional staff-only transcripts.

## Set up

1. In the [Discord Developer Portal](https://discord.com/developers/applications), make a **new** application named Cerberus Tickets. In **Bot**, enable **Message Content Intent** for full transcripts. Never use the current Cerberus Music token.
2. Install the new application into the support server with **bot** and **applications.commands** scopes. Give it View Channels, Send Messages, Read Message History, Embed Links, Attach Files, Manage Channels and Manage Roles. **Administrator is not required for the bot.** Ensure these permissions remain available for the bot in the panel, ticket category, and private transcript channel.
3. On Node.js **22.12+** (a maintained LTS version is recommended), upload the project files, run `npm ci`, and create a private `.env` from `.env.example`. Enter the separate token into the host’s private environment or private .env file, never GitHub, chat or Discord. Optionally set `DISCORD_GUILD_ID` to register commands in one server quickly. Enable Discord Developer Mode to copy its ID. Without it, the command is registered globally.
4. Run `npm start`. On Wispbyte, use `index.js` as the main file (or `npm start` if the startup UI takes a command); the project needs its npm dependencies installed before startup. Keep the `data/` folder across updates. Do not run two instances against the same state file or start it with your music bot’s token.
5. As a Discord administrator, run `/ticket setup staff:@Support channel:#support category:Tickets logs:#ticket-logs`. The last two options are optional. Create the role and channels beforehand. Just one panel is active per server; rerunning setup replaces the active panel for future tickets only.

### Ticket flow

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
