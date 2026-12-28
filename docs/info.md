# AssistaBot - Complete Feature Summary

## 🤖 Bot Capabilities

### 🎮 Stream Management System
- **Stream Monitoring**: Configurable Twitch, YouTube, TikTok, and Rumble stream notifications for Discord servers
- **Upload Notifications**: YouTube and TikTok upload alerts, with upload-alert cleanup after 24 hours
- **Live Roles**: Optionally assign and remove configured Discord roles when a monitored streamer goes live or offline
- **Presence Alerts**: Role-based Discord presence notifications for Twitch, YouTube, and TikTok; TikTok presence is checked against live status
- **YouTube Integration**: Resolve channel IDs and handles and monitor live streams and uploads using the YouTube API
- **Per-Server Stream Settings**: Add, edit, remove, list, manually check, or resend alerts for monitored accounts; configure alert channels, messages, cooldowns where supported, roles, and cleanup

### 🎁 Giveaway System
- **Giveaway Management**: Start, end early, reroll, and list active giveaways
- **Interactive Entry**: Participants enter through a button
- **Duration and Winners**: Set a duration and select from 1 to 25 winners
- **Custom Details**: Add optional rules/description and an image
- **Automatic Expiration**: A background manager ends giveaways when their duration expires

### 🎫 Ticket System
- **Private Thread Tickets**: Create support tickets as private threads
- **Interactive Panels**: Create a ticket panel with a custom title, description, button label, emoji, and style; users choose a priority and can provide a topic
- **Admin Channel & Bot Replies**: Posts ticket tracking embeds to the configured admin/log channel with a **Reply as bot** button so staff can reply anonymously
- **Inactivity Auto-Cleanup**: Pings the ticket user and configured staff/ping role after 24 hours of inactivity, deletes the thread after 48 hours, updates the admin embed, and clears deleted tickets from `tickets.json`
- **Ticket Controls**: Close tickets and add or remove participants
- **Transcript Generation**: Generate a text transcript and receive it as an attachment
- **Priority Levels**: Low, Medium, High, and Urgent

### 📝 Application System
- **Multiple Application Types**: Create and manage as many named application forms as needed; each type has its own questions, eligibility rules, and decision roles
- **Ephemeral Guild-Wide Setup**: `/application setup` opens a private ephemeral menu to configure `Application Manager Roles`, `Application Reviewer Roles`, `Application Ping Roles`, `Applicant panel channel`, and `Private staff review channel` once for all types
- **In-Discord Forms**: Configure up to five questions per type (**Text input** up to 4,000 characters or **Yes / No** radio selection), edit existing questions, and publish a button panel; applicants answer in a Discord modal
- **Eligibility & Role Actions**: Configure per-type allowed/blocked roles, type-specific reviewers, and roles to add/remove on approval or decline from **Manage**
- **Staff Review & Private Threads**: Submissions create a private thread (linked in the confirmation) and post a review card in the staff review channel; staff can **Approve**, **Decline** (optional reason), **Open/Close/Delete thread**, or **Reply as bot**
- **Inline Transcript & Auto-Cleanup**: Thread messages and bot replies sync into a chronological **Transcript** field on the staff review embed; inactive threads warn at 24h and auto-delete at 48h, and decided submissions are pruned after 24h
- **Excel Export**: Export submissions and decisions from all types together as an `.xlsx` workbook with `/application export`
- **Menus**: Run `/application` to open the persistent main panel, then use its Setup, Manage, and Export buttons. Setup and Manage include a Back button to return to the main panel. The panel must be opened in a private staff text channel where `@everyone` cannot view it. Publish applicant Apply panels to a channel applicants can access.

### 🎂 Birthday Management
- **Birthday Tracking**: Users can add or remove their birthdays; administrators can manage birthdays for others
- **Automatic Announcements**: Periodic checks post configured birthday messages
- **Timezone Support**: Birthday checks use the configured timezone
- **Birthday Lists**: View recorded birthdays
- **Role Assignment**: Optionally assign a configured birthday role

### 📺 Twitch Integration
- **Twitch Chat Connection**: A separate TMI.js process connects to configured Twitch channels
- **Chat Timers**: Post configured messages at selected intervals, with optional game, viewer-count, and chat-activity thresholds
- **Automatic Shoutouts**: Manage the shoutout list, clear cooldowns, reset a stream session, and send configured shoutouts with cooldown protection
- **Built-In Chat Commands**: Includes `!ad`, `!clip`, `!song`, `!greetignore`, `!pimpmeout`, `!testvoice`, and `!botcommands`
- **Greetings and Stream Events**: Chat greetings, follow/subscription/cheer/raid handlers, and optional stream voice announcements
- **Subscription Duration Messages**: Subscription thank-you messages can display a viewer's cumulative subscription time with `{months}` or `{monthsDescription}` placeholders
- **Accurate Sub-Gift Counts**: Bulk gift events use Twitch's reported gift count as the authoritative count and avoid double-counting individual or mystery-gift notices
- **60-Second Clips**: Anyone in the primary channel can request a clip from the current stream VOD; requires broadcaster `channel:manage:clips` authorization and an available VOD
- **Current Song Lookup**: `!song` reports the current track when a signed YouTube song update is configured and fresh
- **Overlay and Integrated Chat**: The alert server provides WebSocket donation/speech alerts and a chat overlay. Optional integrated chat can relay Twitch, YouTube live chat, and Kick webhook messages; it is disabled unless `ASSISTABOT_INTEGRATED_CHAT_ENABLED=true`

## 📜 License

- AssistaBot is free for personal and commercial use.
- Users may modify or adapt it for their own projects.
- Redistribution and selling AssistaBot or derivative works are not permitted.
- Copyright, authorship, and project attribution links must be retained.

### 🛡️ Moderation Tools
- **Message Purging**: Interactively select and delete messages (requires the appropriate Discord permissions)
- **Welcome and Goodbye Messages**: The `/bouncer` command configures member join/leave messages; it is not an automated moderation system
- **Invite Tracking**: Track invite usage and show server invite statistics
- **Event Logging**: Configurable logs for message changes/deletions, member joins/leaves, bans/kicks, invites, moderation, tickets, and bot activity; message logs can exclude selected channels, roles, or users
- **Bot-Owner Blocklists**: Block Discord guilds/users and Twitch channels/users from using the bot

### ⚙️ Server Management
- **Setup Command**: Administrator-only interactive configuration for log channels/exclusions, command prefix, embed color, ticket settings, join roles, brain-role settings, and PayPal donation channels
- **Guild Settings**: Store feature configuration separately for each server
- **Welcome and Goodbye System**: Configure messages and channels through `/bouncer`
- **Custom Commands**: Manage global and server-specific commands for Discord and Twitch; responses support user/target placeholders, random values, URL fetching, cooldowns, and access settings
- **Logging System**: Configure destinations for supported Discord event logs
- **Stream Schedules and Self-Roles**: Build weekly schedules with multiple non-overlapping ranges per day, configure or manually post schedule embeds, and manage reaction-based role mappings
- **Join Roles**: Assign configured roles to new members, bots, or flagged accounts after Discord screening
- **Brain Role**: Track daily `!brain` scores and optionally assign a role and post an announcement for the current leader
- **Booster Announcements**: Configure messages and images for new boosts and tracked boost renewals, including personal boost counts
- **Affiliate Link Processing**: Enable Amazon and Walmart product-link processing per server; product details can be shown in embeds, with interactive settings and cache controls
- **PayPal Donation Alerts**: Monitor PayPal transactions while the Twitch bot is running; forward donations to configured Discord channels, and send Twitch chat/overlay alerts when the stream is live

### 📊 Utility Commands
- **Server Info**: Display server statistics and information
- **User Info**: Show information about a user
- **Invite Management**: Track invite usage and statistics
- **Twitch Connection Status**: Bot-owner tools can check whether the Twitch chat process is connected
- **Bot Help and Administration**: `/assistabot` provides bot information, an invite link, an interactive command guide, and an admin message tool; `/botadmin` provides owner-only server and blocklist controls
- **Twitch Chat Management**: Bot-owner commands can list joined channels and manage blocked Discord guilds/users and Twitch channels/users
- **Command Directory**: Browse built-in and global prefix commands at https://leashadav.github.io/AssistaBot/commands/

## 🔐 Required Discord Permissions

Permissions depend on which features are enabled. These are common examples, not a
requirement to grant every permission to every installation.

### Essential Permissions (Commonly Needed)
- **Send Messages** - Send responses and notifications
- **View Channels** - Access configured channels
- **Use Application Commands** - Use Discord slash commands
- **Embed Links** - Send rich embed messages
- **Read Message History** - Needed by features that inspect channel history
- **Attach Files** - Send ticket transcripts and other files

### Moderation Permissions
- **Manage Messages** - Required for message purging and some management commands
- **Create/Manage Threads** - Create and manage private ticket threads
- **Manage Roles** - Assign configured stream, birthday, or self-assignable roles; keep the bot's role above managed roles
- **Manage Server** - Configure application access roles and per-type review settings; Application Manager Roles can manage application types and Application Reviewer Roles can review applications

### Advanced Permissions
- **Administrator** - Required to use `/setup` and for some administrative configuration commands
- **Manage Server** - Required by some server configuration and stream-management commands
- **View Audit Log** - Helps attribute certain moderation events in logs
- **Manage Webhooks** - Needed to create ticket panels

### Voice Permissions (Optional)
- **Discord Voice Permissions** - The bot does not join Discord voice channels; stream voice announcements use the configured alert/overlay service

## 🔧 Configuration Requirements

- **Node.js**: Version 24 or newer
- **Credentials**: Set required secrets and API credentials in `.env`
- **Feature Settings**: Configure the relevant files under `config/` and use `/setup` for server-specific settings
- **Integration Requirements**: Twitch clips, YouTube monitoring/song updates, Kick chat webhooks, affiliate links, and PayPal alerts each require their respective credentials, scopes, tags, or service configuration; see `docs/Instructions.md`

## 📁 Data Storage

### JSON Files Used
- `data/guildSettings.json` - Per-server settings
- `data/twitch_streamers.json`, `data/youtube_streamers.json`, `data/tiktok_streamers.json`, `data/rumble_streamers.json` - Monitored stream accounts
- `data/giveaways.json` - Active giveaway data
- `data/birthdays.json` - User birthday information
- `data/timers.json` - Twitch chat timer configurations
- `data/tickets.json` - Ticket records
- `data/customCommands.json`, `data/globalCommands.json` - Custom command data
- `data/inviteTracker.json` - Invite tracking data
- `data/streamSchedules.json`, `data/selfAssignableRoles.json` - Schedules and self-role mappings
- `data/brainScores.json`, `data/shoutouts.json`, `data/twitch_greetings.json` - Brain scores, shoutout state, and Twitch greeting settings
- `data/presence_streaming_status.json`, `data/current_youtube_song.json` - Presence notification state and the latest verified song update
- `data/active_birthday_roles.json`, `data/birthday_last_check.json` - Birthday role tracking and check state

## 🚀 Setup Instructions

1. **Install Dependencies**: Install Node.js 24 or newer, then run `npm install`
2. **Configure Credentials**: Copy `examples/example.env` to `.env` and fill in the credentials for the features you use
3. **Configure Settings**: Set up applicable files under `config/` and follow `docs/Instructions.md`
4. **Deploy Commands**: Run `node deploy-commands.js` to register slash commands
5. **Start Services**: Run `npm run start:all` for Discord, Twitch, and the alert server; `npm start` starts Discord only and `npm run start:twitch` starts Twitch only
6. **Configure Servers**: Use `/setup` and the feature-specific commands in Discord

## 🔄 Maintenance

### Regular Tasks
- Keep API credentials and Twitch OAuth grants current
- Review logs for API rate limits, connectivity issues, or failed notifications
- Update monitored channels, alert destinations, and roles as needed
- Back up `data/`, `.env`, and local configuration files securely

### Troubleshooting
- Check the relevant Discord or Twitch process logs
- Verify API credentials, OAuth scopes, and service configuration
- Confirm the bot and command user have the Discord permissions required for the selected feature
- Confirm local files under `data/` and `config/` are readable and writable
- Check network connectivity and platform API availability
