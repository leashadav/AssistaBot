const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags, EmbedBuilder } = require('discord.js');

/**
 * Helper function to resolve a user from various input formats
 * - User ID (snowflake string)
 * - User mention (<@userId> or <@!userId>)
 * - Username (searches cached users and tries guild fetch for non-cached)
 * @param {string} input - The user input from the option
 * @param {import('discord.js').Client} client - The Discord client
 * @returns {Promise<import('discord.js').User | null>} Resolved user or null
 */
async function resolveUser(input, client) {
  if (!input) return null;
  
  // Try to parse as a user mention (<@userId> or <@!userId>)
  const mentionMatch = input.match(/^<@!?(\\d+)>$/);
  if (mentionMatch) {
    const userId = mentionMatch[1];
    try { return await client.users.fetch(userId); }
    catch (e) { console.error('Failed to fetch user by mention ID ' + userId + ':' + e.message); return null; }
  }

  // Try to parse as a pure user ID (snowflake - 17-19 digits)
  if (/^\\d{17,19}$/.test(input)) {
    const userId = input;
    try { return await client.users.fetch(userId); }
    catch (e) { console.error('Failed to fetch user by ID ' + userId + ':' + e.message); return null; }
  }

  // First try to find in cache
  let user = client.users.cache.get(input);
  if (user) return user;

  // Try case-insensitive search in cache by username or display name
  try {
    const lowerInput = input.toLowerCase();
    for (const cachedUser of client.users.cache.values()) {
      // Check username
      if (cachedUser.username.toLowerCase() === lowerInput) return cachedUser;
      // Check display name
      if (cachedUser.displayName && cachedUser.displayName.toLowerCase() === lowerInput) return cachedUser;
    }
  } catch (e) { console.error('Error searching cache by name:' + e.message); }

  // If not in cache, try to fetch from guilds the bot is in
  // This works for users who are in any server the bot can access
  try {
    // Search through all guilds the bot is in
    for (const guild of client.guilds.cache.values()) {
      try {
        // Try to fetch the member/user from this guild
        const member = await guild.members.fetch(input).catch(() => null);
        if (member && member.user) {
          // Store in cache for future use
          client.users.cache.set(member.user.id, member.user);
          return member.user;
        }
        // Also try direct user fetch if member fetch fails
        const fetchedUser = await client.users.fetch(input).catch(() => null);
        if (fetchedUser) {
          client.users.cache.set(fetchedUser.id, fetchedUser);
          return fetchedUser;
        }
      } catch (err) {
        // Continue to next guild if this one fails
        continue;
      }
    }
    // If we get here, user not found in any guild the bot is in
    return null;
  } catch (e) {
    console.error('Error fetching user from guilds:' + e.message);
    return null;
  }
}
const requestBatcher = require('../utils/requestBatcher');
const cache = require('../utils/cache');
const guildSettings = require('../modules/guildSettings');

function parseEmbedColor(value) {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff) {
    return value;
  }
  if (typeof value !== 'string') return null;

  const normalized = value.trim().replace(/^(?:#|0x)/i, '');
  if (/^[0-9a-f]{6}$/i.test(normalized)) return parseInt(normalized, 16);

  const decimal = Number(value);
  return Number.isInteger(decimal) && decimal >= 0 && decimal <= 0xffffff ? decimal : null;
}

/**
 * User command for displaying user information
 * @module commands/user
 */

module.exports = {
  data: new SlashCommandBuilder()
    .setName('user')
    .setDescription('Get information about a user')
    .addStringOption(option =>
      option.setName('user')
        .setDescription('The user to get information about (username, mention, or ID)')
        .setRequired(false)
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ViewChannel),

  /** 
   * Execute the user command - supports usernames, mentions, and IDs for any user
   * @param {import('discord.js').CommandInteraction} interaction - The interaction object
   */

  /**
   * Execute the user command with caching and batching
   * @param {import('discord.js').CommandInteraction} interaction - The interaction object
   */
  async execute(interaction) {
    // Defer immediately before any async work to prevent interaction timeout
    if (!interaction.inGuild()) {
      return interaction.reply({ 
        content: '❌ This command can only be used in a server.',
        flags: MessageFlags.Ephemeral
      }).catch(() => {});
    }

    try {
      await interaction.deferReply().catch(err => {
        if (err.code === 10062) return; // Interaction expired before we could defer — nothing to do
        throw err;
      });
      if (!interaction.deferred) return; // deferReply silently failed, interaction is gone
      
      const userInput = interaction.options.getString('user');
      let targetUser = interaction.user;
      if (userInput) {
        targetUser = await resolveUser(userInput, interaction.client) || interaction.user;
      }
      const cacheKey = `user:${interaction.guildId}:${targetUser.id}`;

      try {
        // Try to get member from cache first, then fall back to batched fetch
        const member = await cache.get(
          cacheKey,
          () => requestBatcher.enqueue(
            () => interaction.guild.members.fetch({
              user: targetUser.id,
              force: false // Use cache when possible
            }).catch(error => {
              if (error.code === 10007) return null;
              throw error;
            }),
            `member:${interaction.guildId}:${targetUser.id}`
          )
        );

        // Handle case where user is not in the server - we can still show user info
        // but some server-specific fields won't be available.

        // Prepare embed data
        // Parse the configured color and fall back to the default guild brand color.
        const settings = guildSettings.getSettings(interaction.guildId);
        const guildEmbedColor = parseEmbedColor(settings?.embedColor) ?? 0xff6600;
        
        // Get user's highest role color
        let userRoleColor = null;
        if (member && member.roles.cache.size > 0) {
          // Find the highest role with a color
          const coloredRoles = member.roles.cache
            .map(role => role)
            .filter(role => role.color && role.color !== 0)
            .sort((a, b) => b.position - a.position);
          
          if (coloredRoles.length > 0) {
            userRoleColor = coloredRoles[0].color;
          }
        }
        
        // Use user's role color first, then guild color as fallback
        const embedColor = userRoleColor || guildEmbedColor;
        
        const embed = new EmbedBuilder()
          .setColor(embedColor)
          .setAuthor({
            name: targetUser.username,
            iconURL: targetUser.displayAvatarURL({ dynamic: true, size: 128 })
          });

        // Set thumbnail with optimized size
        const avatarUrl = targetUser.displayAvatarURL({ 
          dynamic: true, 
          size: 1024 
        });
        if (avatarUrl) {
          embed.setThumbnail(avatarUrl);
        }

        // Add basic fields
        embed.addFields(
          { 
            name: 'Display Name', 
            value: member?.displayName || 'None', 
            inline: false 
          },
          { 
            name: 'User ID', 
            value: `\`${targetUser.id}\``, 
            inline: false 
          },
          { 
            name: 'User Type', 
            value: targetUser.bot ? '🤖 Bot' : '🤷 Human', 
            inline: true 
          }
        );

        // Add age group if available
        if (targetUser.ageGroup) {
          const ageGroupMap = {
            'unknown': 'Age: Unknown',
            'minor': '🔞 Minor',
            'adult': '👤 Adult'
          };
          embed.addFields({
            name: 'Age Group',
            value: ageGroupMap[targetUser.ageGroup] || targetUser.ageGroup,
            inline: true
          });
        }

        // Add verification status
        if (targetUser.verified !== undefined) {
          embed.addFields({
            name: 'Verified',
            value: targetUser.verified ? '✅ Yes' : '❌ No',
            inline: true
          });
        }

        // Add account creation date and age
        const accountAge = Math.floor((Date.now() - targetUser.createdTimestamp) / (1000 * 60 * 60 * 24));
        embed.addFields(
          { 
            name: 'Account Created', 
            value: `<t:${Math.floor(targetUser.createdTimestamp / 1000)}:R> (${accountAge} days ago)`, 
            inline: true 
          }
        );

        // Add server join date if available
        if (member?.joinedAt) {
          const joinDuration = Math.floor((Date.now() - member.joinedAt.getTime()) / (1000 * 60 * 60 * 24));
          embed.addFields({
            name: 'Joined Server',
            value: `<t:${Math.floor(member.joinedAt.getTime() / 1000)}:R> (${joinDuration} days ago)`,
            inline: true
          });
        }

        // Add server boost status if boosting
        if (member?.premiumSince) {
          const boostDuration = Math.floor((Date.now() - member.premiumSince.getTime()) / (1000 * 60 * 60 * 24));
          embed.addFields({
            name: 'Server Boost',
            value: `Boosting for ${boostDuration} days`,
            inline: false
          });
        }

        // Add roles if any
        const roles = member?.roles?.cache
          ? member.roles.cache
            .sort((a, b) => b.position - a.position)
            .filter(role => role.id !== interaction.guild.roles.everyone.id)
            .map(role => role.toString())
          : [];
        
        if (roles.length > 0) {
          embed.addFields({
            name: `Roles [${roles.length}]`,
            value: roles.join(', ')
          });
        }

        // Add user type indicator and badges
        let userBadges = [];
        
        // Get all user badges/flags
        if (targetUser.flags) {
          const flags = targetUser.flags.toArray();
          
          // Map Discord flags to display names and emojis
          const badgeMap = {
            'Staff': '🛡️ Discord Staff',
            'Partner': '⭐ Partnered Server Owner',
            'Hypesquad': '🏠 Hypesquad',
            'BugHunterLevel1': '🐛 Bug Hunter Level 1',
            'BugHunterLevel2': '🐛 Bug Hunter Level 2',
            'ActiveDeveloper': '💻 Active Developer',
            'VerifiedDeveloper': '💻 Verified Developer',
            'VerifiedBot': '🤖 Verified Bot',
            'BotHTTPInteractions': '🤖 HTTP Only Bot',
            'EarlyVerifiedBotDeveloper': '🤖 Early Verified Bot Developer',
            'PremiumEarlySupporter': '💜 Nitro Classic', // Only for early Nitro supporters
            'HypeSquadOnlineHouse1': '🏠 Hypesquad Bravery',
            'HypeSquadOnlineHouse2': '🏠 Hypesquad Brilliance', 
            'HypeSquadOnlineHouse3': '🏠 Hypesquad Balance',
            'Spammer': '⚠️ Spammer',
            'Quarantined': '🚫 Quarantined',
            // Additional flags from Discord.js v14.25.1
            'CertifiedModerator': '🛡️ Certified Moderator',
            'Collaborator': '🤝 Collaborator',
            'DisablePremium': '💔 Premium Disabled',
            'HasUnreadUrgentMessages': '📬 Unread Urgent Messages',
            'MFASMS': '📱 MFA SMS 2FA Enabled',
            'MFA_SMS': '📱 MFA SMS 2FA Enabled',
            'PremiumPromoDismissed': '🙄 Promo Dismissed',
            'RestrictedCollaborator': '🔒 Restricted Collaborator',
            'System': '🔧 Discord System Account',
            'TeamPseudoUser': '👥 Team User',
            'UNDERAGE_DELETED': '❌ Underage Account Deleted',
            'HIGH_GLOBAL_RATE_LIMIT': '⚠️ High Global Rate Limit',
            'DELETED': '❌ Account Deleted',
            'DISABLED_SUSPICIOUS_ACTIVITY': '🔒 Disabled for Suspicious Activity',
            'SELF_DELETED': '❌ Self Deleted',
            'DISABLED': '🔒 Account Disabled'
          };
          
          // Add all available badges
          flags.forEach(flag => {
            if (badgeMap[flag]) {
              userBadges.push(badgeMap[flag]);
            }
          });
        }
        
        // Check for Nitro status (working detection methods)
        if (targetUser.avatarDecoration || targetUser.avatarDecorationURL()) {
          userBadges.push('💜 Nitro');
        }
        
        // Check for unusual activity indicators
        if (member) {
          // Check if user is boosting server
          if (member.premiumSince) {
            userBadges.push('💎 Server Booster');
          }
          
          // Check if user has pending verification
          if (member.pending) {
            userBadges.push('⏳ Pending Verification');
          }

         // Check if user is in timeout
          if (member.isCommunicationDisabled?.()) {
            userBadges.push('🔇 Timed Out');
          }
        }
        
        // Build footer text with badges only (user type is now in fields)
        let footerText = '';
        if (userBadges.length > 0) {
          footerText = userBadges.join(' | ');
        }
        
        embed.setFooter({ 
          text: footerText || 'No badges',
          iconURL: targetUser.displayAvatarURL({ size: 32 })
        });

        await interaction.editReply({ embeds: [embed] });

      } catch (error) {
        console.error('Error in user command (cached fetch):', error);
        throw error; // Re-throw to be caught by outer try-catch
      }

    } catch (error) {
      console.error('Error in user command:', error);
      const errorMessage = '❌ An error occurred while fetching user information.';
      try {
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply({ content: errorMessage });
        } else {
          await interaction.reply({ content: errorMessage, flags: MessageFlags.Ephemeral });
        }
      } catch (_) {
        // Interaction expired or already responded — nothing we can do
      }
    }
  },
};