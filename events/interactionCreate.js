const {
  MessageFlags,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');
const DEBUG = /^(1|true)$/i.test(String(process.env.ASSISTABOT_DEBUG || ''));

const { handleBirthdayListInteraction } = require('./birthdayListHandler');
const { handleScheduleButtonInteraction } = require('../modules/streamScheduleEmbed');
const pollCommand = require('../commands/poll');
const scheduleCommand = require('../commands/schedule');
const selfroleCommand = require('../commands/selfrole');
const timerCommand = require('../commands/timer');
const birthdayCommand = require('../commands/birthday');
const assistabotCommand = require('../commands/assistabot');
const purgeCommand = require('../commands/purge');
const setupCommand = require('../commands/setup');
const boosterCommand = require('../commands/booster');
const bouncerCommand = require('../commands/bouncer');
const affiliateSettingsPanel = require('../modules/affiliateSettingsPanel');
const interactiveCommandPanels = require('../modules/interactiveCommandPanels');
const blocklistManager = require('../modules/blocklistManager');
const applicationCommand = require('../commands/application');
const { v4: randomUUID } = require('uuid');
const fs = require('fs');
const path = require('path');

const POLLS_FILE = path.join(__dirname, '..', 'data', 'polls.json');

function readPollData() {
  if (!fs.existsSync(POLLS_FILE)) return { polls: {} };

  const data = JSON.parse(fs.readFileSync(POLLS_FILE, 'utf8'));
  if (!data || !data.polls || typeof data.polls !== 'object' || Array.isArray(data.polls)) {
    throw new Error('Polls data file has an invalid format.');
  }
  return data;
}

function writePollData(data) {
  fs.writeFileSync(POLLS_FILE, JSON.stringify(data, null, 2));
}

async function handlePollModal(interaction) {
  const title = interaction.fields.getTextInputValue('poll_title').trim();
  const description = interaction.fields.getTextInputValue('poll_description').trim();
  const options = interaction.fields.getTextInputValue('poll_options')
    .split(/\r?\n/)
    .map(option => option.trim())
    .filter(Boolean);
  const voteType = interaction.fields.getTextInputValue('poll_vote_type').trim().toLowerCase() || 'single';
  const endTimeRaw = interaction.fields.getTextInputValue('poll_end_time').trim();

  // Validation
  if (title.length === 0) return interaction.reply({ content: '❌ Poll title/question is required.', flags: MessageFlags.Ephemeral });
  if (options.length < 2 || options.length > 10) {
    return interaction.reply({ content: '❌ Provide between 2 and 10 options, one per line.', flags: MessageFlags.Ephemeral });
  }
  if (options.some(option => option.length > 100)) {
    return interaction.reply({ content: '❌ Each poll option must be 100 characters or fewer.', flags: MessageFlags.Ephemeral });
  }
  const optionsDisplay = options.map((option, i) => `${i + 1}. ${option}`).join('\n');
  if (optionsDisplay.length > 1024) {
    return interaction.reply({ content: '❌ Combined poll options must fit within 1024 characters.', flags: MessageFlags.Ephemeral });
  }
  if (!['single', 'multiple'].includes(voteType)) {
    return interaction.reply({ content: '❌ Vote type must be "single" or "multiple".', flags: MessageFlags.Ephemeral });
  }

  // Create poll data
  let endsAt = null;
  if (endTimeRaw.length > 0) {
    const relMatch = endTimeRaw.match(/^(\d+)([dhms])$/i);
    if (relMatch) {
      const value = parseInt(relMatch[1]);
      const unit = relMatch[2].toLowerCase();
      const now = Date.now();
      if (unit === 'd') endsAt = now + value * 24 * 60 * 60 * 1000;
      else if (unit === 'h') endsAt = now + value * 60 * 60 * 1000;
      else if (unit === 'm') endsAt = now + value * 60 * 1000;
      else if (unit === 's') endsAt = now + value * 1000;
    } else {
      const timestamp = Date.parse(endTimeRaw);
      if (!Number.isNaN(timestamp)) endsAt = timestamp;
    }
    if (!endsAt || endsAt <= Date.now()) {
      return interaction.reply({ content: '❌ Provide a future end time such as 1d, 2h, 30m, or a future ISO timestamp.', flags: MessageFlags.Ephemeral });
    }
  }

  const pollId = randomUUID();
  const poll = {
    id: pollId,
    title,
    description,
    options,
    voteType,
    roleRestriction: 'none',
    votes: {},
    createdAt: Date.now(),
    creatorId: interaction.user.id,
    ended: false,
    endsAt,
    channelId: interaction.channelId,
    messageId: null
  };

  // Send poll message to the channel
  const embed = new EmbedBuilder()
    .setTitle('📊 Poll')
    .setDescription(description ? `${title}\n${description}` : title)
    .addFields({ name: 'Options', value: optionsDisplay, inline: false })
    .setColor(0x0099ff)
    .setTimestamp();

  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(`poll_vote:${pollId}`)
    .setPlaceholder('Select your vote')
    .addOptions(options.map((opt, i) => ({
      label: opt.slice(0, 100),
      value: String(i)
    })));

  if (voteType === 'multiple') {
    selectMenu.setMinValues(1);
    selectMenu.setMaxValues(options.length);
  } else {
    selectMenu.setMaxValues(1);
  }

  const selectRow = new ActionRowBuilder().addComponents(selectMenu);
  const viewResultsButton = new ButtonBuilder()
    .setCustomId(`poll_results:${pollId}`)
    .setLabel('View Results')
    .setStyle(ButtonStyle.Primary);
  const endPollButton = new ButtonBuilder()
    .setCustomId(`poll_end:${pollId}`)
    .setLabel('End Poll')
    .setStyle(ButtonStyle.Danger);
  const buttonRow = new ActionRowBuilder().addComponents(viewResultsButton, endPollButton);

  const pollMessage = await interaction.channel.send({ embeds: [embed], components: [selectRow, buttonRow] });
  poll.messageId = pollMessage.id;
  const data = readPollData();
  data.polls[pollId] = poll;
  writePollData(data);

  // Ephemeral confirmation to the user
  await interaction.reply({ content: `✅ Poll created! Message sent to ${interaction.channel}.`, flags: MessageFlags.Ephemeral });
}

async function handlePollVote(interaction) {
  const pollId = interaction.customId.replace('poll_vote:', '');
  const data = readPollData();
  const poll = data.polls[pollId];
  if (!poll) {
    return interaction.reply({ content: '❌ Poll not found.', flags: MessageFlags.Ephemeral });
  }

  if (poll.ended) {
    return interaction.reply({ content: '❌ This poll has already ended.', flags: MessageFlags.Ephemeral });
  }

  const userId = interaction.user.id;
  const selectedIndices = interaction.values.map(value => Number.parseInt(value, 10));

  // Validation
  if (selectedIndices.some(index => !Number.isInteger(index) || index < 0 || index >= poll.options.length)) {
    return interaction.reply({ content: '❌ Invalid option selected.', flags: MessageFlags.Ephemeral });
  }

  if (!poll.votes || typeof poll.votes !== 'object' || Array.isArray(poll.votes)) poll.votes = {};

  if (poll.voteType === 'single') {
    if (Object.prototype.hasOwnProperty.call(poll.votes, userId)) {
      return interaction.reply({ content: '❌ You have already voted in this poll.', flags: MessageFlags.Ephemeral });
    }
    poll.votes[userId] = selectedIndices[0];
  } else {
    poll.votes[userId] = [...new Set(selectedIndices)];
  }

  writePollData(data);

  // Build results summary
  const voteCounts = new Array(poll.options.length).fill(0);
  Object.values(poll.votes).forEach(indicesOrArray => {
    const indices = Array.isArray(indicesOrArray) ? indicesOrArray : [indicesOrArray];
    indices.forEach(idx => { if (idx >= 0 && idx < voteCounts.length) voteCounts[idx]++; });
  });

  const optionsDisplay = poll.options.map((opt, i) => `${i + 1}. ${opt} — ${voteCounts[i]} ${voteCounts[i] === 1 ? 'vote' : 'votes'}`).join('\n');

  const embed = new EmbedBuilder()
    .setTitle('📊 Poll')
    .setDescription(poll.title)
    .addFields({ name: 'Options', value: optionsDisplay, inline: false })
    .setColor(0x0099ff)
    .setTimestamp();

  // Add voting select menu (same as before, but now with updated counts)
  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(`poll_vote:${pollId}`)
    .setPlaceholder('Select your vote')
    .addOptions(poll.options.map((opt, i) => ({
      label: opt.slice(0, 100),
      value: String(i),
      default: poll.voteType === 'single' && poll.votes[userId] === i
    })));
  if (poll.voteType === 'multiple') {
    selectMenu.setMinValues(1);
    selectMenu.setMaxValues(poll.options.length);
  }

  const selectRow = new ActionRowBuilder().addComponents(selectMenu);

  const viewResultsButton = new ButtonBuilder()
    .setCustomId(`poll_results:${pollId}`)
    .setLabel('View Results')
    .setStyle(ButtonStyle.Primary);

  const endPollButton = new ButtonBuilder()
    .setCustomId(`poll_end:${pollId}`)
    .setLabel('End Poll')
    .setStyle(ButtonStyle.Danger);

  const buttonRow = new ActionRowBuilder().addComponents(viewResultsButton, endPollButton);

  try {
    await interaction.update({ embeds: [embed], components: [selectRow, buttonRow] });
  } catch (error) {
    // If update fails (e.g., message not found), reply ephemerally
    await interaction.followUp({ content: '✅ Your vote has been recorded!', flags: MessageFlags.Ephemeral });
  }
}

module.exports = {
  name: 'interactionCreate',
  async execute(interaction, client) {
    // Check if guild is blocked
    if (interaction.guildId && blocklistManager.isGuildBlocked(interaction.guildId)) {
      if (interaction.isCommand()) {
        return interaction.reply({
          content: '❌ This server has been blocked from using this bot.',
          flags: MessageFlags.Ephemeral
        });
      }
      return; // Silently ignore other interactions from blocked guilds
    }

    // Check if Discord user is blocked
    if (interaction.user?.id && blocklistManager.isDiscordUserBlocked(interaction.user.id)) {
      return; // Silently ignore all interactions from blocked users
    }

    // Handle commands FIRST with priority to prevent timeout
    if (interaction.isCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;

      if (DEBUG) {
        console.info({
          event: 'slash_command_invoked',
          name: interaction.commandName,
          user: interaction.user?.id,
          guild: interaction.guildId
        });
      }

      try {
        await command.execute(interaction, client);
        if (DEBUG) {
          console.info({ event: 'slash_command_completed', name: interaction.commandName });
        }
      } catch (error) {
        if (error.code === 10062) return;
        console.error(error);
        try {
          const errorMessage = {
            content: '❌ Error executing command.',
            flags: MessageFlags.Ephemeral
          };
          if (interaction.deferred || interaction.replied) {
            await interaction.followUp(errorMessage);
          } else if (!interaction.deferred && !interaction.replied) {
            await interaction.reply(errorMessage);
          }
        } catch (_) {
          // Swallow follow-up errors like Unknown interaction
        }
      }
      return; // Exit early after command handling
    }
    
    // Handle other interactions after commands
    if (interaction.isAutocomplete()) {
      const command = client.commands.get(interaction.commandName);
      if (command && command.autocomplete) {
        try {
          await command.autocomplete(interaction);
        } catch (error) {
          console.error('Autocomplete error:', error);
        }
      }
    } else if (interaction.isButton()) {
      if (interaction.customId.startsWith('application:')) {
        return applicationCommand.handleComponent(interaction);
      }

      if (interaction.customId.startsWith('poll:')) {
        return pollCommand.handleInteraction(interaction);
      }

      if (interaction.customId.startsWith('cmdpanel:')) {
        return interactiveCommandPanels.handleComponent(interaction);
      }

      if (interaction.customId.startsWith('affiliate:')) {
        return affiliateSettingsPanel.handleComponent(interaction);
      }

      if (interaction.customId.startsWith('booster:')) {
        return boosterCommand.handleComponent(interaction);
      }

      if (interaction.customId.startsWith('bouncer:')) {
        return bouncerCommand.handleComponent(interaction);
      }

      if (interaction.customId.startsWith('setup:')) {
        return setupCommand.handleSetupComponent(interaction);
      }

      if (interaction.customId.startsWith('schedule_builder_')) {
        return scheduleCommand.handleScheduleBuilderComponent(interaction);
      }

      if (interaction.customId.startsWith('purge:')) {
        return purgeCommand.handleButtonInteraction(interaction);
      }

      // Handle schedule button interactions
      if (interaction.customId.startsWith('schedule_')) {
        return handleScheduleButtonInteraction(interaction);
      }
      
      // Handle botadmin servers button interactions
      if (interaction.customId.startsWith('botadmin_servers_')) {
        const { handleButtonInteraction } = require('../commands/botadmin');
        return handleButtonInteraction(interaction);
      }
      
      // Handle birthday list buttons — only if the message embed footer matches birthday list format
      if (interaction.customId.startsWith('prev_') || interaction.customId.startsWith('next_') || interaction.customId.startsWith('refresh_')) {
        const embedFooter = interaction.message?.embeds?.[0]?.footer?.text || '';
        if (embedFooter.match(/Page \d+\/12/)) {
          return handleBirthdayListInteraction(interaction);
        }
      }
      
      // Handle giveaway button interactions
      if (interaction.customId.startsWith('giveaway_')) {
        const { handleButtonInteraction } = require('../commands/giveaway');
        return handleButtonInteraction(interaction);
      }

      // Handle selfrole button interactions
      if (interaction.customId.startsWith('selfrole_')) {
        return selfroleCommand.handleButtonInteraction(interaction);
      }

      // Handle timer setup button interactions
      if (interaction.customId.startsWith('timer_setup:')) {
        return timerCommand.handleButtonInteraction(interaction);
      }

      // Handle birthday config button interactions
      if (interaction.customId.startsWith('birthday_config:')) {
        return birthdayCommand.handleButtonInteraction(interaction);
      }

      // Handle server command button interactions
      if (interaction.customId.startsWith('server_')) {
        const { handleButtonInteraction } = require('../commands/server');
        return handleButtonInteraction(interaction);
      }

      if (interaction.customId.startsWith('poll_results:') || interaction.customId.startsWith('poll_end:')) {
        return interaction.reply({
          content: 'This poll uses an outdated format. Create a new poll with `/poll`.',
          flags: MessageFlags.Ephemeral
        });
      }

      // Handle ticket button interactions
      const { handleButtonInteraction } = require('../commands/ticket');
      return handleButtonInteraction(interaction);
    } else if (interaction.isAnySelectMenu()) {
      if (interaction.customId.startsWith('application:')) {
        return applicationCommand.handleComponent(interaction);
      }

      if (interaction.customId.startsWith('poll:')) {
        return pollCommand.handleInteraction(interaction);
      }

      if (interaction.customId.startsWith('cmdpanel:')) {
        return interactiveCommandPanels.handleComponent(interaction);
      }

      if (interaction.customId.startsWith('booster:')) {
        return boosterCommand.handleComponent(interaction);
      }

      if (interaction.customId.startsWith('bouncer:')) {
        return bouncerCommand.handleComponent(interaction);
      }

      if (interaction.customId.startsWith('setup:')) {
        return setupCommand.handleSetupComponent(interaction);
      }

      if (interaction.customId.startsWith('birthday_config_channel:') ||
          interaction.customId.startsWith('birthday_config_role:')) {
        return birthdayCommand.handleSelectMenuInteraction(interaction);
      }

      if (interaction.customId.startsWith('purge:')) {
        return purgeCommand.handleSelectMenuInteraction(interaction);
      }

      if (interaction.customId.startsWith('assistabot_help:')) {
        return assistabotCommand.handleHelpComponent(interaction);
      }

      if (interaction.customId.startsWith('schedule_builder_')) {
        return scheduleCommand.handleScheduleBuilderComponent(interaction);
      }

      // Handle select menu interactions
      if (interaction.customId.startsWith('poll_vote:')) {
        return handlePollVote(interaction);
      }
      const { handleButtonInteraction } = require('../commands/ticket');
      return handleButtonInteraction(interaction);
      
    } else if (interaction.isModalSubmit()) {
      if (interaction.customId.startsWith('application:')) {
        return applicationCommand.handleModal(interaction);
      }

      if (interaction.customId.startsWith('poll:m:')) {
        return pollCommand.handleInteraction(interaction);
      }

      if (interaction.customId.startsWith('cmdpanel:')) {
        return interactiveCommandPanels.handleModal(interaction);
      }

      if (interaction.customId.startsWith('booster:')) {
        return boosterCommand.handleModal(interaction);
      }

      if (interaction.customId.startsWith('bouncer:')) {
        return bouncerCommand.handleModal(interaction);
      }

      if (interaction.customId.startsWith('setup:')) {
        return setupCommand.handleSetupModal(interaction);
      }

      if (interaction.customId.startsWith('purge:')) {
        return purgeCommand.handleModalInteraction(interaction);
      }

      if (interaction.customId.startsWith('schedule_builder_')) {
        return scheduleCommand.handleScheduleBuilderModal(interaction);
      }

      if (interaction.customId.startsWith('selfrole_')) {
        return selfroleCommand.handleModalInteraction(interaction);
      }

      if (interaction.customId.startsWith('timer_') && interaction.customId.includes('_modal:')) {
        return timerCommand.handleModalInteraction(interaction);
      }

      if (interaction.customId.startsWith('birthday_config_modal:')) {
        return birthdayCommand.handleModalInteraction(interaction);
      }

      if (interaction.customId.startsWith('poll_modal:')) {
        return handlePollModal(interaction);
      }

      // Handle ticket modal interactions
      const { handleModalInteraction } = require('../commands/ticket');
      await handleModalInteraction(interaction);
    }
  },
};