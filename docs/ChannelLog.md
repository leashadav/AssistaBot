# Dec 28, 2026

### Application System (`commands/application.js`)
- **Ephemeral Control Panels:** `/application` (`panel`, `setup`, `manage`) now replies ephemerally so menus are only accessible to the user who ran the command and can be used in any channel without posting settings publicly.
- **Discord Max Limits:** Enforced Discord maximum character limits across modals, embeds, select menus, thread names (100), and audit reasons (512).
- **Question Types & Editing:** Questions support **Text input** (up to 4,000 characters) and **Yes / No** radio selection (`RadioGroupBuilder`), with an **Edit a question** option in **Manage**.
- **Guild-Wide Setup vs. Per-Application Manage:** **Setup** configures guild-wide `Application Manager Roles`, `Application Reviewer Roles`, `Application Ping Roles`, `Applicant panel channel`, and `Private staff review channel`; **Manage** configures per-application roles (`Configure application roles`) and **Repost pending applications**.
- **Staff Review & Private Threads:** Added **Reply as bot** on staff review cards, chronological **Transcript** timeline (with `(via bot)` tags) embedded directly in the staff review card, optional decision reasons, applicant-only thread embeds (hiding reviewer identity and internal replies), 24h inactivity warning + 48h auto-deletion, and 24h auto-pruning of decided submissions.

### Ticket System (`commands/ticket.js`)
- Added **Reply as bot** button and modal on the ticket admin channel embed.
- Added 24-hour inactivity warning (pings ticket user + configured ping/staff role) and 48-hour auto-deletion of inactive ticket threads, updating the admin embed and clearing deleted tickets from `data/tickets.json`.

### Data & Cleanup (`modules/giveawayManager.js`, `commands/poll.js`)
- Automatically prune ended giveaways and ended polls older than 7 days from `data/giveaways.json` and `data/polls.json`.

# Dec 27, 2026

### Twitch subscription and gift handling
- Subscription thank-you messages now report how long a viewer has been subscribed.
- Subscription duration supports `{months}` and `{monthsDescription}` template placeholders.
- Bulk sub-gift events now use Twitch's gift count as the authoritative count instead of
  counting individual gift notices as additional gifts.
- Added protection against anonymous and named mystery-gift notices being counted twice.

### Project licensing
- Replaced the mixed GPL placeholder and GPL text with the AssistaBot custom license.
- Updated package and lockfile license metadata to `LicenseRef-AssistaBot`.

### Project-wide feature review
- Verified the documentation against the current project, including Discord giveaways,
  tickets, birthdays, moderation, welcome/goodbye messages, invite tracking,
  affiliate-link processing, polls, stream schedules, self-roles, and booster alerts.
- Confirmed the current Twitch integration includes chat timers, shoutouts, greetings,
  follow/subscription/cheer/raid alerts, ad and clip commands, song lookup, PayPal
  donation notifications, and optional overlay/integrated chat support.
- Confirmed stream monitoring and alert support for Twitch, YouTube, TikTok, Rumble,
  presence-based notifications, and Discord role assignment.

# Dec 5, 2026

### Twitch clip command
- Added `!clip` for anyone in the primary Twitch channel to request a 60-second clip from
  the current stream VOD.
- The command requires broadcaster `channel:manage:clips` authorization and **Store past
  broadcasts** to be enabled; Twitch must make the active VOD available.
- Twitch's review link is posted to chat, with a 30-second channel-wide cooldown.

=== SHHHH WE'RE NOT TALKING ABOUT IT ===

# Oct 31, 2025
Lots of updates, ok it doesn't seem like a lot but it really was a lot

### Current functions of the bot
- Birthday Module
  - users can add or delete their own
  - admins can add or delete anyones
   - ~~paginated embed of upcoming list~~ currently broken (OOPS)
  - birth year is optional
  - gives birthday person the birthday role (or it's supposed to)
  - posts a happy birthday message (or it's supposed to)
- Ticket Module
  - opens a thread in the support channel, tags user in it and pushes it to the ticket log channel
  - closes thread and pushes it to the ticket log channel
- Invite Tracking
  - keeps track of invite codes and how many times it's been used
  - can use command to see who has an invite code and how many times it's been used
- Custom Slash Commands (/)
  - Assistabot info, info about the bot
  - Assistabot invite, link to invite bot to your own server
  - Assistabot say, admins can make the bot say things
  - Server, posts info about the server
  - User, posts info about a user/bot
  - ~~Stopbot, a command only I can use to kill the bot, works half of the time~~ removed it wasn't working anyways
  - Setup logchannel, set up what channels or threads you would like each log to go in to; Message Delete, Member Join, Member Leave, Ticket Created, Ticket Closed, General Log, Invite Log; it's supposed to be server specific but it seems I broke that and it's back to only posting in to the support server
- Logging System
  - Logs deleted messages but supposed to ignore bot messages
  - Logs when a member joins or leaves
  - Logs when a ticket is created and when a ticket is closed with a link to the thread for easier deleteing, still need to add a number system
  - General Logging mostly just logs when the bot goes online
- Custom Commands (!)
  - Global Commands that are available in every guild and in twitch chat
  - Server Specific commands, you can create a command with the same name as a global command to overwrite the command for your personal needs (should be available in twitch chat)
  - Cane use math, url fetch, random, user, touser, if no user provided default to everyone; user and touser does not tag the members so no annoying pings in discord
- Twitch Chat Bot
   - Can use the Custom Commands in chat
- New file start.js to run both the index.js and twitch.js at the same time
- a deploy-commands.js and a delete-commands.js to run to delete all slash commands and then deploy all slash commands, so when i keep moving things around can clean up any lingering mistakes
- a !reloadcom command to reload the custom commands without having to restart the bot

=====

# Sept 20, 2025
Rewrote bot and everything seems to be working without errors
Birthday module needs work, it did not post a happy birthday message

### Current functions of the bot
- Birthday Module
  - users can add or delete their own
  - admins can add or delete anyones
  - paginated embed of upcoming list
  - birth year is optional
  - gives birthday person the birthday role, or it's supposed to
  - posts a happy birthday message, or it's supposed to
- Ticket Module
  - opens a thread in the support channel, tags user in it and pushes it to the ticket log channel
  - closes thread and pushes it to the ticket log channel
- Invite Tracking
  - keeps track of invite codes and how many times it's been used
  - can use command to see who has an invite code and how many times it's been used
- Custom Slash Commands
  - Assistabot info, info about the bot
  - Assistabot invite, link to invite bot to your own server
  - Assistabot say, admins can make the bot say things
  - Server, posts info about the server
  - User, posts info about a user/bot
  - Stopbot, a command only I can use to kill the bot, works half of the time
- Logging System
  - Logs deleted messages but supposed to ignore bot messages
  - Logs when a member joins
  - Logs when a ticket is created and when a ticket is closed with a link to the thread for easier deleteing, still need to add a number system
  - General Logging mostly just logs when the bot goes online
