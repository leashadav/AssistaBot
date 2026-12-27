const guildSettings = require('./guildSettings');

const DONATION_MESSAGE = '🎉 Thank you for the {amount} {currency} donation via PayPal!';
const TEST_MESSAGE = '[TEST] PayPal donation notification. No donation was made.';

async function sendPayPalDonationNotifications(client, { test = false, guildIds, donationData } = {}) {
  const targetGuildIds = guildIds || [...client.guilds.cache.keys()];
  let configuredGuilds = 0;
  let guildsNotified = 0;
  const notifiedChannelIds = [];
  const failures = [];

  for (const guildId of targetGuildIds) {
    try {
      const settings = guildSettings.getSettings(guildId);
      const channelId = settings.paypalDonationChannelId;
      if (!channelId) continue;

      configuredGuilds++;
      const channel = await client.channels.fetch(channelId);
      if (!channel?.send) {
        throw new Error('Configured channel is unavailable or cannot send messages.');
      }

      // Format donation message with name, amount, and currency
      const formattedMessage = test ? TEST_MESSAGE :
        DONATION_MESSAGE
          .replace(/{name}/g, 'Anonymous')
          .replace(/{amount}/g, donationData?.amount || '0.00')
          .replace(/{currency}/g, donationData?.currency || 'USD');

      await channel.send(formattedMessage);
      guildsNotified++;
      notifiedChannelIds.push(channelId);
    } catch (error) {
      failures.push({
        guildId,
        message: error?.message || String(error)
      });
    }
  }

  return {
    success: guildsNotified > 0,
    configuredGuilds,
    guildsNotified,
    notifiedChannelIds,
    failures
  };
}

module.exports = { sendPayPalDonationNotifications };
