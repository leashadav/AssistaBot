const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('game')
    .setDescription('Show what game is currently being played on Twitch')
    .setDefaultMemberPermissions(PermissionFlagsBits.ViewChannel),

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: '❌ This command can only be used in a server.', flags: MessageFlags.Ephemeral });
    }

    try {
      const twitchBot = interaction.client.twitchBot;
      if (!twitchBot || !twitchBot.api) {
        return interaction.reply({ content: '❌ Twitch integration is not initialized. Please try again later.', flags: MessageFlags.Ephemeral });
      }

      const configuredChannel = twitchBot.config.twitch_channel?.[0] || twitchBot.config.channels?.[0];
      const channelName = configuredChannel ? configuredChannel.replace('#', '') : null;

      let message;
      if (channelName) {
        // Try to get stream info for the configured channel
        const user = await twitchBot.api.users.getUserByName(channelName);
        if (user) {
          const streamResponse = await twitchBot.api.streams.getStreamByUserId(user.id);
          if (streamResponse && streamResponse.data && streamResponse.data.data && streamResponse.data.data.length > 0) {
            const stream = streamResponse.data.data[0];
            const gameName = stream.game_name || 'Unknown';
            const title = stream.title || '';
            message = `🎮 **Currently playing:** ${gameName}`;
            if (title) {
              message += ` - ${title}`;
            }
          } else {
            message = '⚫ **Offline** - No one is currently live on Twitch.';
          }
        } else {
          message = '❌ Could not find the configured Twitch channel.';
        }
      } else {
        // If no specific channel, check if the bot is live
        if (twitchBot.isLive) {
          message = `🎮 **Currently playing:** Checking stream status...`;
        } else {
          message = '⚫ **Offline** - No one is currently live on Twitch.';
        }
      }

      try {
        await interaction.reply({ content: message, ephemeral: false });
      } catch (error) {
        console.error('[Game Command] Failed to reply:', error.message);
        await interaction.followUp({ content: message, ephemeral: true });
      }
    } catch (error) {
      console.error('[Game Command] Error:', error.message);
      await interaction.reply({ content: '❌ An error occurred while checking the game status.', flags: MessageFlags.Ephemeral });
    }
  },
};