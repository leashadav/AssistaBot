const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const axios = require('axios');
const configLoader = require('../modules/configLoader');
const { sendPayPalDonationNotifications } = require('../modules/paypalDonationNotifications');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('paypal')
    .setDescription('Manage PayPal donation notifications')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand(subcommand =>
      subcommand
        .setName('test')
        .setDescription("Send a labeled test to this server's PayPal donation channel")
    )
    .addSubcommand(subcommand =>
      subcommand
        .setName('check')
        .setDescription('Check PayPal for new donations now (bot owner only)')
    ),

  async execute(interaction, client) {
    if (!interaction.inGuild()) {
      return interaction.reply({
        content: 'This command can only be used in a server.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return interaction.reply({
        content: 'You need the Manage Server permission to use this command.',
        flags: MessageFlags.Ephemeral
      });
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (interaction.options.getSubcommand() === 'check') {
      const ownerIds = Array.isArray(configLoader.config?.ownerIDS) ? configLoader.config.ownerIDS : [];
      if (!ownerIds.includes(interaction.user.id)) {
        return interaction.editReply('Only the bot owner can manually check PayPal.');
      }

      const port = process.env.TWITCH_BOT_PORT === undefined
        ? 3003
        : Number(process.env.TWITCH_BOT_PORT);
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        return interaction.editReply('The Twitch bot check service has an invalid port configuration.');
      }

      try {
        const response = await axios.post(`http://127.0.0.1:${port}/paypal-check`, {}, { timeout: 60_000 });
        const result = response.data;
        if (!result?.success) {
          return interaction.editReply(`PayPal check failed: ${result?.error || 'Unknown error.'}`);
        }

        const summary = result.donationsFound === 0
          ? 'No new donations found.'
          : `Found ${result.donationsFound} new donation(s).`;
        const deliveryStatus = result.notificationsPending
          ? ' At least one Discord notification is still pending and will be retried.'
          : '';
        return interaction.editReply(`Manual PayPal check completed. ${summary}${deliveryStatus}`);
      } catch (error) {
        console.error('[PayPal] Manual check failed:', error.response?.data?.error || error.message);
        return interaction.editReply(`Could not check PayPal. ${error.response?.data?.error || error.message}`);
      }
    }

    const result = await sendPayPalDonationNotifications(client, {
      test: true,
      guildIds: [interaction.guildId]
    });

    if (result.success) {
      const channelMentions = result.notifiedChannelIds.map(channelId => `<#${channelId}>`).join(', ');
      return interaction.editReply(
        `Test notification sent to ${channelMentions}. No donation was made.`
      );
    }

    if (result.configuredGuilds === 0) {
      return interaction.editReply(
        'No PayPal donation channel is configured for this server. Set one with /setup, then try again.'
      );
    }

    const failure = result.failures[0]?.message || 'Unknown delivery error.';
    console.error(`[PayPal] Failed to send test notification for guild ${interaction.guildId}:`, failure);
    return interaction.editReply(`Could not send the test notification. ${failure}`);
  }
};
