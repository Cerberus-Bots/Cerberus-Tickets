# Bot support and listing launch

## One support server: LowTide Bot Support

Use one Community server with separate channels for Cerberus Tickets, Cerberus Music, and Veyra Echo. Use a public, permanent invite to #start-here and keep private support out of public channels.

| Category | Channels | Who can post |
| --- | --- | --- |
| Start here | #start-here, #rules, #announcements, #bot-status | Staff |
| Bot help | #tickets-help, #music-help, #veyra-echo-help, #feature-requests | Members; no private details |
| Private support | #open-a-ticket, ticket category | Members open via the panel; each ticket is private |
| Staff only | #staff-chat, #ticket-logs | Staff; logs additionally require the bot override |

Roles: Admin, Support, and optional opt-in announcement roles for each bot. Do not give Support or any bot Administrator by default. Keep #ticket-logs hidden from @everyone and check the permissions with a non-staff test account before sharing the invite.

**Welcome message:** “Welcome to LowTide Bot Support. Pick the channel for your bot and tell us what command you ran, what you expected, and what happened. For account-specific or sensitive issues, open a private ticket. Never post tokens, passwords, or payment details.”

## Top.gg listing drafts

### Cerberus Tickets
- **Short:** Private Discord tickets with staff queues, multiple panels, priorities, and optional transcripts.
- **Long:** Cerberus Tickets gives your Discord server a private support desk. Create separate panels for support, billing, and appeals. Staff can claim, prioritize, and transfer cases; members can approve resolution without losing their ticket unexpectedly. Optional transcripts go to a private channel you control. Start with `/help` or `/ticket help`, then post a panel with `/ticket setup` as a server admin. Dashboard access is not yet publicly available.
- **Reviewer notes:** Use `/help` or `/ticket help` to inspect the bot, then `/ticket setup` with a staff role and text channel. Opening tickets needs Manage Channels and Manage Roles, plus normal text and file permissions. The bot never needs Administrator.
- **Public command guide:** https://github.com/Cerberus-Bots/Cerberus-Tickets#commands (canonical repository command guide).
- **Public website:** https://cerberus-tickets.pages.dev/ (separate from the private admin dashboard).

### Cerberus Music
- **Short:** A Discord music bot with playback controls, queue tools, and saved playlists.
- **Demo:** `/help` → join a voice channel → `/play` → `/queue`. Confirm stable live playback before review.

### Veyra Echo
- **Short:** A Discord assistant for quick answers and brainstorming.
- **Demo:** Verify its public invite, live slash command and provider quota before submitting; do not advertise the planned support integration as live.

## Submission checklist

1. Verify which applications are online and identify their Application IDs in the Developer Portal. Use distinct, working Guild Install URLs with minimum permissions.
2. Publish and link each app’s Privacy Policy and Terms, with its actual data handling and deletion contact. Do not promise a retention window or moderation process you have not set up.
3. Test each app in a separate test server as both a normal member and staff.
4. For [Top.gg](https://support.top.gg/hc/en-us/articles/23135162935708-How-to-Add-Your-Bot), use the permanent support invite, accurate descriptions, command prefix `/`, and private reviewer notes where special permissions are needed. Keep the bot online during review.
5. For [Discord App Directory](https://support-dev.discord.com/hc/en-us/articles/6378525413143-App-Directory-App-profile-pages), confirm verification eligibility, support Community server, public policies and discovery profile requirements in the Developer Portal before enabling Discovery.

These are drafts. No support server, public invite, or directory submission is implied.
