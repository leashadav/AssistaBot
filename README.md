# AssistaBot
## An attempt at a bot by Shadav

lol if my head wasn't already hurting it sure is now...trying to wrap my brain around way too much info but hey we're getting there

essentially for v1 i'm just gonna work on how to get custom commands and yeet nightbot out of the server
then to figure out how to get it to work in twitch so i can yeet nightbot out of there as well

Please remember if you for some random reason decide to use this bot for yourself, I do not entirely know what I am doing, I know just enough to get myself in to trouble, I spent a lot of time looking up tutorials and examples and honestly a lot of help from ai. So things may or may not work, but so far everything seems to be working except for the timed messages in twitch chat.

### TO DO
- fix rumble enable/disable - it still runs checks even though it stays there are 0 streams to check
- Update alerts
    - add on for other donations to the paypal donation
    - add when someone purchases merch
- get listed as a chat bot in the user list - can't do this atm because need to use a specific port and https for twitch to have access and the free server the bot is hosted on doesn't do this
- Sub role integrations
    - kick
    - youtube
    - rumble
    - tiktok
    - facebook ?
    - twitter/x ?
    - instagram ?
- Add integrations for things that only allow one discord server
    - fourthwall
    - ko-fi
    - patreon
    - throne

### IMPROVE ON
- attempted an integrated chat, it didn't work, left the code in place but disabled it to work on it some time later
To re-enable chat later, set ASSISTABOT_INTEGRATED_CHAT_ENABLED=true and restart the bot. 
- Streaming notifications
    - Rumble my free hosting servers are all ip banned
    - Tiktok is hit and miss if it posts vods
    - Instagram currently broken
    - Facebook currently broken
    - Twitter/X stupid paid api, looking for a work around
     - Discord (one of the voice channels in the server) currently broken

### DOCUMENTS
- [ChannelLog](https://github.com/leashadav/AssistaBot/blob/main/docs/ChannelLog.md)
- [Info](https://github.com/leashadav/AssistaBot/blob/main/docs/info.md)
- [Instructions](https://github.com/leashadav/AssistaBot/blob/main/docs/Instructions.md)
- [List of Bot Prefix Commands](https://leashadav.github.io/AssistaBot/commands/)
