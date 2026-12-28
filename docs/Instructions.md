# AssistaBot

This guide covers a fresh installation and the configuration needed for the bot's
main features. Integrations are optional: configure only the services you intend to
use. Feature availability and required Discord permissions are summarized in
[`info.md`](./info.md).

## Requirements

- Node.js 24 or newer and npm.
- A Discord application and bot account. In the Discord Developer Portal, enable
  **Server Members Intent**, **Message Content Intent**, and **Presence Intent**.
  The bot uses these for member roles/events, prefix commands and message logging,
  and presence-based streaming alerts.
- For each optional integration, the applicable developer account and API access
  described below.

Invite the Discord bot with the `bot` and `applications.commands` OAuth scopes.
Grant only the permissions needed for enabled features; common requirements include
View Channels, Send Messages, Embed Links, Read Message History, Manage Messages,
Manage Roles, Manage Channels/Threads, Manage Webhooks, and View Audit Log. See
[`info.md`](./info.md#required-discord-permissions) for details. Keep the bot's
highest role above any roles it must assign.

## License

AssistaBot is free for personal and commercial use and may be modified or adapted
for your own projects. Redistribution and selling AssistaBot or derivative works
are not permitted. Keep the copyright notice, `Developed by: Shadav` attribution,
and project authorship links intact. The complete terms are in [`LICENSE.txt`](../LICENSE.txt).

## Install and start

For a fresh clone, run these commands from the parent directory where you want
the repository created:

```powershell
git clone https://github.com/leashadav/AssistaBot.git
Set-Location AssistaBot
npm install
if (!(Test-Path .env)) { Copy-Item examples\example.env .env }
```

If you already have a checkout, run the commands from its root and do not clone
it again. The copy command leaves an existing `.env` untouched. Fill in `.env`;
at minimum, set `DISCORD_TOKEN` to the bot token and `DISCORD_CLIENT_ID` to the
Discord application's Application ID.

The files under `examples\` are templates; the bot does not load them directly.
Copy each template into its runtime folder and remove the `example.` prefix from
its filename. Create the folders and copy the config templates that do not
already exist:

```powershell
New-Item -ItemType Directory -Force config | Out-Null
New-Item -ItemType Directory -Force data | Out-Null

if (!(Test-Path config\config.json)) { Copy-Item examples\config\example.config.json config\config.json }
if (!(Test-Path config\twitch.json)) { Copy-Item examples\config\example.twitch.json config\twitch.json }
if (!(Test-Path config\paypal.json)) { Copy-Item examples\config\example.paypal.json config\paypal.json }
if (!(Test-Path config\branding.json)) { Copy-Item examples\config\example.branding.json config\branding.json }
if (!(Test-Path config\amazon.js)) { Copy-Item examples\config\example.amazon.js config\amazon.js }
if (!(Test-Path config\walmart.js)) { Copy-Item examples\config\example.walmart.js config\walmart.js }
```

These are the runtime names the bot expects: `config.json`, `twitch.json`,
`paypal.json`, `branding.json`, `amazon.js`, and `walmart.js`. Do not overwrite
existing config files; they may contain your settings. `example.webhooks.json`
is an optional template and is not required for the standard bot startup.

The example data files are starter state, not credential files. Copy them into
`data\` with `example.` removed from each name if they do not already exist:

```powershell
Get-ChildItem examples\data\example.*.json | ForEach-Object {
  $targetName = $_.Name -replace '^example\.', ''
  $targetPath = Join-Path 'data' $targetName
  if (!(Test-Path $targetPath)) { Copy-Item $_.FullName $targetPath }
}
```

Keep API credentials, API keys, OAuth tokens, webhook secrets, and passwords in
`.env`. The config loader maps those environment variables into runtime settings;
you do not need to add credential fields to config JSON files or create
`config\youtube.json` / `config\kick.json`. Use
[`examples\example.env`](../examples/example.env) as the list of supported
environment variables and fill in only the ones required by the features you use.
Do not commit `.env` or share its contents.

Non-secret settings still belong in the relevant config file. For example, set
`ownerIDS` to an array of owner Discord IDs in `config\config.json`; optionally
set `guildId`/`guildIds` there for guild command deployment.

Optional runtime settings include `ASSISTABOT_TIMEZONE` (IANA name, default
`UTC`), `ASSISTABOT_DEBUG=true` for extra diagnostics, and
`DISCORD_STATUS_WEBHOOK_URL` for process start/exit notifications from
`npm run start:all`. Keep secrets in `.env`, not in example files or Git.

Register slash commands after setting the Discord credentials:

```powershell
node deploy-commands.js
```

This deploys commands globally, which may take time to appear. For faster testing
in a server, deploy there directly:

```powershell
node deploy-commands.js --guild YOUR_SERVER_ID
```

Start the services:

```powershell
npm start
```

`npm start` runs Discord only. `npm run start:twitch` runs the separate Twitch chat
process. `npm run start:all` runs Discord, Twitch, and the alert server under the
process manager; use it for the complete feature set. Twitch startup requires the
Twitch account settings and chat token described below. Keep the process running
for scheduled checks, alerts, and timers.

## Set up each Discord server

After inviting the bot and deploying commands:

1. Run `/setup` as a server administrator. Configure log channels and exclusions,
   command prefix, embed color, ticket channel/staff role, join roles, brain-role
   settings, and the PayPal donation-notification channel as needed.
2. To test PayPal Discord delivery without making a payment, run `/paypal test`
   in the server. It sends a clearly labeled test message only to that server's
   configured PayPal donation channel; Manage Server permission is required.
3. Use the platform-specific commands below to add monitored accounts and choose
   notification channels.
4. Check role hierarchy and channel permissions if notifications or role changes
   fail.

Guild settings and runtime state are saved under `data/` and are generated as the
bot runs. Back up `data/` separately; it is not tracked by Git.

## Twitch

### Twitch chat and API credentials

Create a Twitch application. Set `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET` in
`.env`. The default OAuth redirect URL in the Twitch example config is
`http://localhost:43127/twitch/callback`; add this exact URL to the application's
OAuth Redirect URLs. If you change it, also set `twitch_oauth_redirect_uri` in
`config/twitch.json`.

In `config/twitch.json`, set:

- `twitch_username`: login name of the Twitch account the bot connects as.
- `twitch_bot_id`: numeric user ID of that account.
- `twitch_channel`: array of channel login names to join; the first channel is
  the primary channel for channel-specific features.
- `twitch_channel_id`: numeric user ID of the primary broadcaster.
- `autoResponse.subscription`: thank-you message sent for new subscriptions and
  resubscriptions. It supports `{username}`, `{user}`, `{months}`, and
  `{monthsDescription}` placeholders.
- `autoResponse.subgift`: thank-you message sent for direct and bulk gift-sub
  events. It supports `{username}`, `{user}`, `{count}`, and
  `{countDescription}` placeholders.

Subscription duration values come from Twitch's cumulative subscription tags or
resubscription month count. If Twitch does not provide a positive duration, the
bot defaults to one month. Bulk gift-sub notices use Twitch's reported gift count;
individual notices associated with the same mystery gift are ignored to prevent
double counting.

If the bot and broadcaster are the same account, use that account's login and ID
for both. The Twitch IRC connection also needs `TWITCH_OAUTH_TOKEN` in `.env`: use
a user access token for the bot account with `chat:read` and `chat:edit` and store
it in the form `oauth:YOUR_ACCESS_TOKEN`. See
[Twitch's OAuth token guide](https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/).
The app authorization below does **not** create or replace this IRC token.

Authorize the broadcaster account so the bot can use broadcaster API features:

```powershell
npm run twitch:authorize -- broadcaster
```

Sign in as the account whose ID is `twitch_channel_id`. The script requests
`channel:edit:commercial`, `channel:read:subscriptions`, `channel:bot`,
`channel:manage:clips`, `moderator:manage:shoutouts`, and
`moderator:read:followers`, then saves access and refresh tokens to the matching
`.env` entries.

If using a separate Twitch bot account, authorize that account too:

```powershell
npm run twitch:authorize -- bot
```

This grants the app `user:write:chat` and `user:bot`; it does not change
`TWITCH_OAUTH_TOKEN`. The authorization listener runs on localhost and closes
after completion or ten minutes. Do not share authorization URLs or tokens.

### Twitch features

- Add Discord live alerts with `/twitch streamer add`; manage entries with the
  `edit`, `remove`, `list`, `check`, and `resend` subcommands.
- Configure role-based presence alerts with `/twitch presence setup`. Discord
  Presence Intent must be enabled.
- Configure chat timers with `/timer` and automatic shoutouts with `/shoutout`.
  Twitch chat commands and their permissions are listed in the published
  [command directory](https://leashadav.github.io/AssistaBot/commands/).
- The broadcaster or a moderator can manage greeting exclusions with
  `!greetignore add <username>`, `!greetignore remove <username>`, and
  `!greetignore list`. Usernames are case-insensitive; `@` is optional.
- Anyone in the primary channel can use `!clip`. It requests a 60-second clip
  ending at the latest point available in the current VOD. Enable **Store past
  broadcasts** on Twitch; the broadcaster must have authorized
  `channel:manage:clips`, and Twitch must have made the VOD available. There is a
  30-second channel-wide cooldown.
- `!song` reports the latest song update only when a song-reporting integration
  has been configured with `YOUTUBE_SONG_SECRET`.

## YouTube, TikTok, and Rumble alerts

### YouTube

Create a Google Cloud API key and enable the **YouTube Data API v3** for its
project. Set `YOUTUBE_API_KEY` in `.env`. Add accounts with
`/youtube channel add` using a channel ID, handle, or URL. Configure live-alert
and upload channels, optional alert text, role assignment, and cleanup in the
command. YouTube monitoring and upload checks require the API key and available
API quota.

Use `/youtube presence setup` for role-based presence alerts; Discord Presence
Intent must be enabled. For optional integrated YouTube chat, provide the live
video/chat IDs with `YOUTUBE_VIDEO_ID` and `YOUTUBE_LIVE_CHAT_ID` when automatic
discovery is not suitable.

### TikTok

- Add TikTok live/upload monitoring with `/tiktok channel add`; use
  `/tiktok presence setup` for role-based presence alerts.

TikTok upload alerts use the Scraptik API on RapidAPI to resolve each public
profile's latest video ID and thumbnail when TikTok's profile page does not
provide it. The bot skips repeat Scraptik lookups while a profile's public
video count is unchanged. Set `TIKTOK_RAPIDAPI_KEY` in `.env`;
`TIKTOK_RAPIDAPI_HOST` is optional and defaults to `scraptik.p.rapidapi.com`.
If RapidAPI reports that the monthly request quota is exhausted, the bot stops
making Scraptik requests for that process. If TikTok's profile page shows a
new video count but not a video ID, the bot sends an upload alert linking to
the creator's profile instead. Restart the bot after the quota renews to
resume Scraptik lookups. Creators do not need to authorize the bot. RapidAPI
plan limits and provider availability apply.
https://rapidapi.com/scraptik-api-scraptik-api-default/api/scraptik

### Rumble

- Add Rumble live monitoring with `/rumble add`.

TikTok live and Rumble monitoring depend on public platform data and can be
affected by platform changes, access limits, or hosting-network restrictions.
Use each command's `check`/`resend` options to diagnose or manually repeat an
alert where available.

## Alert server, overlays, and optional integrated chat

The alert server is started by `npm run start:all`. Its defaults in
`examples\example.env` are `ASSISTABOT_ALERT_PORT=20145` and
`ASSISTABOT_LOCALHOST_ALERT_URL=http://127.0.0.1:20145`. Keep the local URL's port
in sync if you change the alert port. Set `ASSISTABOT_ALERT_PUBLIC_URL` to the
externally reachable HTTPS URL when an external browser, callback, or overlay
needs to reach the service. Configure TLS/reverse proxy and firewall access
yourself; do not expose local-only endpoints directly to the internet.

The donation overlay is served from the alert server's root URL. The optional
chat overlay is at `/chat`, but integrated chat is disabled by default and is
experimental. Only enable it with `ASSISTABOT_INTEGRATED_CHAT_ENABLED=true` if
you are testing it. Twitch chat uses the Twitch configuration above. YouTube
chat needs the YouTube API key and live chat information. Kick chat additionally
needs `KICK_CLIENT_ID`, `KICK_CLIENT_SECRET`, and `KICK_BROADCASTER_USER_ID`,
plus a publicly reachable callback at `/api/kick/webhook` registered for the
Kick application. Check `/api/chat/status` for connection/subscription status.

For optional YouTube song reporting, set `YOUTUBE_SONG_SECRET` and configure the
song-reporting client to send signed updates to
`/api/youtube/current-song`. The `!song` Twitch chat command reads the latest
verified update.

Optional stream voice announcements use the alert/overlay service, not Discord
voice channels. Enable `streamVoice.enabled` in `config/twitch.json`; set
`FISH_API_KEY` and `FISH_AUDIO_VOICE_ID` in `.env`, and set the service's public
URL if remote overlay clients need to receive speech.

## PayPal donation alerts

Create a PayPal REST application and set `PAYPAL_CLIENT_ID`, `PAYPAL_SECRET`,
and `PAYPAL_WEBHOOK_ID` in `.env`. In `config/paypal.json`, set `sandbox` to
`true` for sandbox testing or `false` for live transactions, and customize the
optional Twitch-chat `message` if desired. Set the Discord notification
channel for each server in `/setup`.

For near-real-time alerts, create a webhook in the matching PayPal app and point
it to `https://<public-alert-server>/api/paypal/webhook`. Subscribe to the
completed-payment event used by your checkout flow, such as
`PAYMENT.CAPTURE.COMPLETED` (or `PAYMENT.SALE.COMPLETED` for legacy payments).
The alert server must be reachable by PayPal over HTTPS. The bot verifies
webhook signatures with PayPal before forwarding events to the existing
overlay, Twitch-chat, and Discord notification paths.

Transaction-report polling runs every five minutes while Twitch is live and
every 24 hours while it is offline. A check also runs at startup and when
Twitch changes state; each report check looks back six hours. PayPal may take
up to three hours to expose transactions through that API. Discord notifications
are sent when a transaction appears in the report. Twitch-chat, overlay, and
local-sound alerts are sent only if Twitch is live when the transaction is
reported. Optional local donation audio is configured with `donationSound` in
`config/branding.json`; the path must resolve to an existing audio file.
Keeping it under `sounds/` is recommended.

The bot owner can run `/paypal check` in a server where they have Manage Server
permission to check immediately. `/paypal test` only sends a labeled test
notification; it does not make a payment. Register slash-command changes with
`node deploy-commands.js`.

For diagnostics while Twitch is running, open
`http://localhost:3003/status` (or the configured `TWITCH_BOT_PORT`) and inspect
the `paypal` object. `lastSuccessfulCheckAt` confirms a successful PayPal API
check; `lastCheckError` reports the latest safe error. Open `/test` on the alert
server's local port to test alert delivery. Zero WebSocket clients means no
overlay page is currently connected.

## Other server features

These features are configured in Discord after deploying the slash commands:

- `/bouncer`: welcome and goodbye messages, channels, templates, and placeholders.
- `/ticket`: configure support channel/staff role in `/setup`, create a panel,
  manage ticket participants, close tickets, and generate transcripts. Ticket
  panels require Manage Webhooks; private tickets require thread permissions.
- `/giveaway`, `/birthday`, `/booster`, `/selfrole`, `/schedule`, and `/invites`:
  use the command's interactive setup and options. Set `ASSISTABOT_TIMEZONE` to
  the appropriate IANA time zone for scheduled/birthday features.
- `/timer` and `/shoutout` configure Twitch chat behavior. On Discord, use
  the server's configured prefix (default `!`) with `!addcom <name> <response>`
  to create a server command, `!setcom <name> <cooldown|perm|roles> <value>` to
  configure its cooldown/access, and `!delcom <name>` to remove it. These
  commands require Manage Server permission; `!coms` lists available commands.
- `/assistabot` provides bot information and the interactive command guide.
  `/botadmin` is owner-only; add authorized Discord user IDs to `ownerIDS` in
  `config/config.json`. `/server`, `/user`, `/purge`, and `/invites` provide
  server/user information, message cleanup, and invite statistics.
- `/amazon` and `/walmart`: set `AMAZON_AFFILIATE_TAG` and
  `WALMART_AFFILIATE_TAG` in `.env` to enable your affiliate tags. Product-link
  processing can be enabled or disabled per server with the corresponding
  commands.
- `/setup`: configure event logs, message-log exclusions, join roles, brain
  leaderboard settings, tickets, prefix, and embed color.

See the [feature summary](./info.md) and [command directory](https://leashadav.github.io/AssistaBot/commands/)
for the complete feature list and command options.

## Publish the command directory (optional)

GitHub Actions publishes the built-in command directory from `docs/` when changes
are pushed to `main` or `master`. In the repository settings, enable GitHub Pages
with **GitHub Actions** as the source. Server-specific custom commands are not
included in the static directory.

## Troubleshooting and maintenance

- **Bot does not log in:** verify `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, and that
  the token belongs to the invited bot application.
- **Slash commands are missing:** run `node deploy-commands.js` again; for
  development, deploy directly to the test server with `--guild YOUR_SERVER_ID`.
- **Twitch process exits:** check `config/twitch.json` has a Twitch username and
  channel, and `.env` has a valid `TWITCH_OAUTH_TOKEN` with chat scopes.
- **Twitch clips fail:** verify past broadcasts are enabled, the active VOD is
  available, and the broadcaster token was authorized with
  `channel:manage:clips`.
- **Twitch gift-sub count looks incorrect:** keep the bot process running while
  Twitch sends the notice and allow the short message queue window to finish.
  Bulk gift notices are treated as authoritative; individual notices for the
  same mystery gift are ignored to prevent double counting.
- **YouTube checks fail:** verify the API key, YouTube Data API v3 access, and
  quota.
- **Port already in use:** choose unused values for `ASSISTABOT_ALERT_PORT`,
  `TWITCH_BOT_PORT`, and `DISCORD_BOT_PORT`, and update the local alert URL to
  match.
- Keep credentials and personal configuration out of Git. `.gitignore` does not
  untrack files already committed. Rotate credentials if they were ever exposed
  in a public commit.
- Back up `data/`, `.env`, and personalized files under `config/` securely.

## Applications and Tickets

### Application Module (`/application`)
- Run `/application` (or `/application setup` / `/application manage`) in any channel; the control panel is ephemeral and only visible to you.
- **Setup (`/application setup`):** Configure guild-wide `Application Manager Roles`, `Application Reviewer Roles`, `Application Ping Roles` (pinged in both the staff review channel and private thread), `Applicant panel channel`, and `Private staff review channel`.
- **Manage (`/application manage`):** Create/rename/delete application types, add/edit/remove up to 5 questions (**Text input** up to 4,000 chars or **Yes / No** radio), configure per-type roles, publish the applicant panel, or repost pending applications.
- **Reviewing:** Staff review cards support **Approve**, **Decline** (optional reason), **Open/Close/Delete thread**, and **Reply as bot** (logged in the staff embed's **Transcript**). Open threads warn at 24h of inactivity and auto-delete at 48h; decided submissions are pruned after 24h.

### Ticket Module (`/ticket`)
- Staff can reply to open tickets from the admin channel embed using **Reply as bot**.
- Inactive ticket threads warn at 24h and auto-delete at 48h, updating the admin embed and clearing deleted tickets from `data/tickets.json`.
