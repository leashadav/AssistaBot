const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  FileUploadBuilder,
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');
const { v4: randomUUID } = require('uuid');
const { RadioGroupBuilder } = require('@discordjs/builders');
const guildSettings = require('../modules/guildSettings');
const fs = require('fs');
const path = require('path');

const POLLS_FILE = path.join(__dirname, '..', 'data', 'polls.json');
const MAX_OPTIONS = 25;
const MAX_TIMER_DELAY = 2_147_000_000;
const wizardSessions = new Map();
const pollTimers = new Map();
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif']);

function getUrlImageExtension(url) {
  try {
    const pathname = decodeURIComponent(new URL(url).pathname);
    const match = pathname.match(/\.([a-z0-9]+)$/i);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

function isAllowedImageUrl(url) {
  if (typeof url !== 'string') return false;
  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    return false;
  }
  return ['http:', 'https:'].includes(parsedUrl.protocol)
    && IMAGE_EXTENSIONS.has(getUrlImageExtension(parsedUrl));
}

function isAllowedUploadedImage(uploaded) {
  if (!uploaded) return false;
  const contentType = uploaded.contentType?.toLowerCase();
  if (contentType && !contentType.startsWith('image/')) return false;
  const nameExtension = getUrlImageExtension(uploaded.name ? `https://example.com/${uploaded.name}` : '');
  return nameExtension ? IMAGE_EXTENSIONS.has(nameExtension) : false;
}

function readPollData() {
  if (!fs.existsSync(POLLS_FILE)) {
    fs.writeFileSync(POLLS_FILE, JSON.stringify({ polls: {} }, null, 2));
  }

  const data = JSON.parse(fs.readFileSync(POLLS_FILE, 'utf8'));
  if (!data || !data.polls || typeof data.polls !== 'object' || Array.isArray(data.polls)) {
    throw new Error('Polls data file has an invalid format.');
  }
  return data;
}

const ENDED_POLL_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

function writePollData(data) {
  const now = Date.now();
  for (const [pollId, poll] of Object.entries(data.polls || {})) {
    const endedAt = poll.endedAt || poll.endsAt;
    if (poll.ended && endedAt && now - endedAt >= ENDED_POLL_RETENTION_MS) {
      delete data.polls[pollId];
    }
  }
  fs.writeFileSync(POLLS_FILE, JSON.stringify(data, null, 2));
}

function parseEndTime(input) {
  if (!input) return null;

  const value = input.trim();
  const relative = value.match(/^(\d+)\s*(s|m|h|d|w)$/i);

  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2].toLowerCase();
    const durationMs = amount * { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000, w: 604_800_000 }[unit];
    if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
    return { type: 'relative', durationMs, amount, unit };
  }

  const discordTimestamp = value.match(/^<t:(\d{10})(?::[tTdDfFR])?>$/);
  const timestamp = discordTimestamp
    ? Number(discordTimestamp[1]) * 1000
    : Date.parse(value);
  if (!Number.isFinite(timestamp) || timestamp <= Date.now()) return null;
  return { type: 'absolute', timestamp };
}

function describeEndTime(endTime) {
  if (!endTime) return 'No end time';
  if (endTime.type === 'absolute') {
    return `<t:${Math.floor(endTime.timestamp / 1000)}:F>`;
  }
  const unitLabels = { s: 'second', m: 'minute', h: 'hour', d: 'day', w: 'week' };
  const unit = unitLabels[endTime.unit];
  return `${endTime.amount} ${unit}${endTime.amount === 1 ? '' : 's'} after publishing`;
}

function getVoteCounts(poll) {
  const counts = new Array(poll.options.length).fill(0);
  Object.values(poll.votes || {}).forEach(votes => {
    const indices = Array.isArray(votes) ? votes : [votes];
    indices.forEach(index => {
      if (Number.isInteger(index) && index >= 0 && index < counts.length) counts[index]++;
    });
  });
  return counts;
}

function getPollEmbedColor(guildId) {
  if (!guildId) return 0xff6600;

  const raw = guildSettings.getSettings(guildId)?.embedColor;
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 0xffffff) {
    return raw;
  }
  if (typeof raw !== 'string') return 0xff6600;

  const normalized = raw.trim().replace(/^(?:#|0x)/i, '');
  if (/^[0-9a-f]{6}$/i.test(normalized)) return parseInt(normalized, 16);

  const decimal = Number(raw);
  return Number.isInteger(decimal) && decimal >= 0 && decimal <= 0xffffff
    ? decimal
    : 0xff6600;
}

function splitOptionFields(lines) {
  const fields = [];
  let value = '';

  for (const line of lines) {
    const next = value ? `${value}\n${line}` : line;
    if (next.length > 1024 && value) {
      fields.push(value);
      value = line;
    } else {
      value = next;
    }
  }
  if (value) fields.push(value);
  return fields;
}

function buildPollEmbed(poll) {
  const counts = getVoteCounts(poll);
  const voterCount = Object.keys(poll.votes || {}).length;
  const options = poll.options.map((option, index) => {
    const percentage = voterCount
      ? Math.min(100, Math.round((counts[index] / voterCount) * 100))
      : 0;
    return `${index + 1}. ${option} — ${counts[index]} ${counts[index] === 1 ? 'vote' : 'votes'} (${percentage}%)`;
  });
  const embed = new EmbedBuilder()
    .setTitle(poll.title)
    .setColor(poll.ended ? 0x808080 : getPollEmbedColor(poll.guildId));

  if (poll.description) embed.setDescription(poll.description);

  splitOptionFields(options).forEach((value, index) => {
    embed.addFields({ name: index === 0 ? 'Options' : 'More options', value, inline: false });
  });

  if (poll.endsAt) {
    embed.addFields({
      name: poll.ended ? 'Ended' : 'Ends',
      value: `<t:${Math.floor(poll.endsAt / 1000)}:${poll.ended ? 'F' : 'R'}>`,
      inline: true
    });
  }
  embed.addFields({
    name: 'Vote type',
    value: poll.voteType === 'multiple' ? 'Multiple choice' : 'Single choice',
    inline: true
  });
  if (isAllowedImageUrl(poll.imageUrl) || poll.imageUrl?.startsWith('attachment://')) {
    embed.setImage(poll.imageUrl);
  }
  return embed;
}

function buildPollComponents(poll) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`poll:p:${poll.id}:vote`)
    .setPlaceholder(poll.ended ? 'This poll has ended' : 'Select your answer')
    .setDisabled(poll.ended)
    .addOptions(poll.options.map((option, index) => ({
      label: option,
      value: String(index)
    })));

  if (poll.voteType === 'multiple') {
    menu.setMinValues(1).setMaxValues(poll.options.length);
  } else {
    menu.setMaxValues(1);
  }

  const rows = [
    new ActionRowBuilder().addComponents(menu),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`poll:p:${poll.id}:results`)
        .setLabel('View results')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`poll:p:${poll.id}:end`)
        .setLabel(poll.ended ? 'Poll ended' : 'End poll')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(poll.ended)
    )
  ];

  if (poll.allowSuggestions) {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`poll:p:${poll.id}:suggest`)
        .setLabel('Suggest an option')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(poll.ended || poll.options.length >= MAX_OPTIONS)
    ));
  }
  return rows;
}

function buildWizardEmbed(state) {
  const shownOptions = state.options.slice(0, 8).map((option, index) => `${index + 1}. ${option}`);
  if (state.options.length > shownOptions.length) {
    shownOptions.push(`…and ${state.options.length - 8} more`);
  }

  const embed = new EmbedBuilder()
    .setTitle('Create a poll')
    .setDescription('Configure your poll below. Changes are private until you publish.')
    .setColor(0x5865f2)
    .addFields(
      { name: 'Title', value: state.title || 'Not set', inline: false },
      { name: 'Description', value: state.description || 'Not set', inline: false },
      { name: 'Options', value: shownOptions.join('\n') || 'No options added', inline: false },
      { name: 'Vote type', value: state.voteType === 'multiple' ? 'Multiple choice' : 'Single choice', inline: true },
      { name: 'End time', value: describeEndTime(state.endTime), inline: true },
      { name: 'Allow suggestions', value: state.allowSuggestions ? 'Yes' : 'No', inline: true },
      { name: 'Image', value: state.imageUrl ? 'Added' : 'Not set', inline: true }
    );
  return embed;
}

function buildWizardComponents(state) {
  const id = state.id;
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`poll:w:${id}:details`)
        .setLabel('Edit title, description & end time')
        .setStyle(ButtonStyle.Primary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`poll:w:${id}:options`)
        .setLabel(`Add options (${state.options.length}/${MAX_OPTIONS})`)
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(state.options.length >= MAX_OPTIONS)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`poll:w:${id}:image`)
        .setLabel('Add image / image URL')
        .setStyle(ButtonStyle.Secondary)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`poll:w:${id}:publish`)
        .setLabel('Publish poll')
        .setStyle(ButtonStyle.Success)
        .setDisabled(!state.title || state.options.length < 2),
      new ButtonBuilder()
        .setCustomId(`poll:w:${id}:cancel`)
        .setLabel('Cancel')
        .setStyle(ButtonStyle.Danger)
    )
  ];
}

function buildDetailsModal(state) {
  const title = new TextInputBuilder()
    .setCustomId('title')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(256)
    .setPlaceholder('What would you like to ask?');
  if (state.title) title.setValue(state.title);

  const description = new TextInputBuilder()
    .setCustomId('description')
    .setStyle(TextInputStyle.Paragraph)
    .setRequired(false)
    .setMaxLength(1000)
    .setPlaceholder('Add context for voters');
  if (state.description) description.setValue(state.description);

  const endTime = new TextInputBuilder()
    .setCustomId('end_time')
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(100)
    .setPlaceholder('Custom: 2h, 3d, ISO date, or <t:1799999999:R>');
  if (state.endTimeInput) endTime.setValue(state.endTimeInput);

  const endTimePreset = new StringSelectMenuBuilder()
    .setCustomId('end_time_preset')
    .setPlaceholder('Choose a preset end time')
    .setRequired(false)
    .setMinValues(0)
    .setMaxValues(1)
    .setOptions(
      { label: 'Custom / no preset', value: 'custom', description: 'Use the text field or set no end time', default: !['15m', '30m', '1h', '6h', '12h', '1d', '3d', '1w'].includes(state.endTimeInput) },
      { label: '15 minutes', value: '15m', description: 'Ends 15 minutes after publishing', default: state.endTimeInput === '15m' },
      { label: '30 minutes', value: '30m', description: 'Ends 30 minutes after publishing', default: state.endTimeInput === '30m' },
      { label: '1 hour', value: '1h', description: 'Ends 1 hour after publishing', default: state.endTimeInput === '1h' },
      { label: '6 hours', value: '6h', description: 'Ends 6 hours after publishing', default: state.endTimeInput === '6h' },
      { label: '12 hours', value: '12h', description: 'Ends 12 hours after publishing', default: state.endTimeInput === '12h' },
      { label: '1 day', value: '1d', description: 'Ends 1 day after publishing', default: state.endTimeInput === '1d' },
      { label: '3 days', value: '3d', description: 'Ends 3 days after publishing', default: state.endTimeInput === '3d' },
      { label: '1 week', value: '1w', description: 'Ends 1 week after publishing', default: state.endTimeInput === '1w' }
    );

  const voteType = new RadioGroupBuilder()
    .setCustomId('vote_type')
    .setRequired(true)
    .setOptions(
      { label: 'Single choice', value: 'single', description: 'Voters choose one option', default: state.voteType !== 'multiple' },
      { label: 'Multiple choice', value: 'multiple', description: 'Voters can choose multiple options', default: state.voteType === 'multiple' }
    );

  return new ModalBuilder()
    .setCustomId(`poll:m:details:${state.id}`)
    .setTitle('Poll details')
    .addComponents(
      new LabelBuilder().setLabel('Poll title').setTextInputComponent(title),
      new LabelBuilder().setLabel('Description (optional)').setTextInputComponent(description),
      new LabelBuilder().setLabel('Quick end time').setStringSelectMenuComponent(endTimePreset),
      new LabelBuilder().setLabel('Custom end time (optional)').setTextInputComponent(endTime),
      new LabelBuilder().setLabel('Vote type').setRadioGroupComponent(voteType)
    );
}

function buildOptionsModal(customId, existingOptionCount, allowSuggestions = null) {
  const modal = new ModalBuilder()
    .setCustomId(customId)
    .setTitle('Add poll options');
  const remaining = MAX_OPTIONS - existingOptionCount;
  const inputCount = Math.min(4, remaining);
  for (let index = 0; index < inputCount; index++) {
    const input = new TextInputBuilder()
      .setCustomId(`option_${index + 1}`)
      .setStyle(TextInputStyle.Short)
      .setRequired(false)
      .setMaxLength(100)
      .setPlaceholder(`Enter option ${existingOptionCount + index + 1}`);
    modal.addComponents(new LabelBuilder()
      .setLabel(`Option ${existingOptionCount + index + 1}`)
      .setTextInputComponent(input));
  }
  if (allowSuggestions !== null) {
    const suggestions = new RadioGroupBuilder()
      .setCustomId('allow_suggestions')
      .setRequired(true)
      .setOptions(
        { label: 'Off', value: 'off', description: 'Do not allow additional suggestions', default: !allowSuggestions },
        { label: 'On', value: 'on', description: 'Allow users to suggest options', default: allowSuggestions }
      );
    modal.addComponents(new LabelBuilder()
      .setLabel('Allow suggestions')
      .setRadioGroupComponent(suggestions));
  }
  return modal;
}

function buildInitialImageModal() {
  const fileUpload = new FileUploadBuilder()
    .setCustomId('image_file')
    .setRequired(false)
    .setMinValues(0)
    .setMaxValues(1)
    .setFileTypes('image');
  const imageUrl = new TextInputBuilder()
    .setCustomId('image_url')
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(1000)
    .setPlaceholder('https://example.com/image.png');

  return new ModalBuilder()
    .setCustomId('poll:m:init')
    .setTitle('Add an image to the poll (optional)')
    .addComponents(
      new LabelBuilder()
        .setLabel('Upload an image or leave blank.')
        .setDescription('Allowed: PNG, JPG, JPEG, GIF, WEBP, or AVIF.')
        .setFileUploadComponent(fileUpload),
      new LabelBuilder()
        .setLabel('Enter an image URL or leave blank.')
        .setDescription('HTTP/HTTPS URL ending in PNG, JPG, JPEG, GIF, WEBP, or AVIF. Upload takes precedence.')
        .setTextInputComponent(imageUrl)
    );
}

function buildImageModal(state) {
  const fileUpload = new FileUploadBuilder()
    .setCustomId('image_file')
    .setRequired(false)
    .setMinValues(0)
    .setMaxValues(1)
    .setFileTypes('image');
  const imageUrl = new TextInputBuilder()
    .setCustomId('image_url')
    .setStyle(TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(1000)
    .setPlaceholder('https://example.com/image.png');
  if (state.imageUrl && !state.imageUrl.startsWith('attachment://')) imageUrl.setValue(state.imageUrl);

  return new ModalBuilder()
    .setCustomId(`poll:m:image:${state.id}`)
    .setTitle('Add an image to the poll (optional)')
    .addComponents(
      new LabelBuilder()
        .setLabel('Upload an image or leave blank.')
        .setDescription('Allowed: PNG, JPG, JPEG, GIF, WEBP, or AVIF.')
        .setFileUploadComponent(fileUpload),
      new LabelBuilder()
        .setLabel('Enter an image URL or leave blank.')
        .setDescription('HTTP/HTTPS URL ending in PNG, JPG, JPEG, GIF, WEBP, or AVIF. Upload takes precedence.')
        .setTextInputComponent(imageUrl)
    );
}

function getWizard(id, interaction) {
  const state = wizardSessions.get(id);
  if (!state || Date.now() - state.createdAt > 30 * 60 * 1000) {
    wizardSessions.delete(id);
    return null;
  }
  return state.ownerId === interaction.user.id ? state : null;
}

async function replyEphemeral(interaction, content) {
  const payload = { content, flags: MessageFlags.Ephemeral };
  if (interaction.replied || interaction.deferred) return interaction.followUp(payload);
  return interaction.reply(payload);
}

async function updateWizard(interaction, state) {
  return interaction.update({
    embeds: [buildWizardEmbed(state)],
    components: buildWizardComponents(state)
  });
}

function collectOptions(interaction) {
  return Array.from({ length: 4 }, (_, index) => {
    const field = interaction.fields.fields.get(`option_${index + 1}`);
    return field?.value.trim() || '';
  })
    .filter(Boolean);
}

function validateNewOptions(existing, additions) {
  if (!additions.length) return 'Enter at least one option.';
  if (existing.length + additions.length > MAX_OPTIONS) return `A poll can have at most ${MAX_OPTIONS} options.`;
  if (additions.some(option => option.length > 100)) return 'Each option must be 100 characters or fewer.';
  const combined = [...existing, ...additions].map(option => option.toLocaleLowerCase());
  if (new Set(combined).size !== combined.length) return 'Options must be unique.';
  return null;
}

async function handleWizardButton(interaction) {
  const [, , id, action] = interaction.customId.split(':');
  const state = getWizard(id, interaction);
  if (!state) return replyEphemeral(interaction, 'This poll setup has expired or belongs to another user. Run `/poll` to start again.');

  if (action === 'details') return interaction.showModal(buildDetailsModal(state));
  if (action === 'options') {
    return interaction.showModal(buildOptionsModal(`poll:m:options:${id}`, state.options.length, state.allowSuggestions));
  }
  if (action === 'image') return interaction.showModal(buildImageModal(state));
  if (action === 'cancel') {
    wizardSessions.delete(id);
    return interaction.update({ content: 'Poll creation cancelled.', embeds: [], components: [] });
  }
  if (action === 'publish') return publishPoll(interaction, state);
  return replyEphemeral(interaction, 'Unknown poll setup action.');
}

async function handleWizardModal(interaction, type, id) {
  const state = getWizard(id, interaction);
  if (!state) return replyEphemeral(interaction, 'This poll setup has expired or belongs to another user. Run `/poll` to start again.');

  if (type === 'details') {
    const title = interaction.fields.getTextInputValue('title').trim();
    const description = interaction.fields.getTextInputValue('description').trim();
    const endTimeInput = interaction.fields.getTextInputValue('end_time').trim();
    let presetValues = [];
    try {
      presetValues = interaction.fields.getStringSelectValues('end_time_preset');
    } catch {
      presetValues = [];
    }
    const preset = presetValues?.[0];
    const voteType = interaction.fields.getRadioGroup('vote_type');
    const effectiveEndTimeInput = endTimeInput || (preset && preset !== 'custom' ? preset : '');
    const endTime = effectiveEndTimeInput ? parseEndTime(effectiveEndTimeInput) : null;
    if (!title) return replyEphemeral(interaction, 'A poll title is required.');
    if (!['single', 'multiple'].includes(voteType)) {
      return replyEphemeral(interaction, 'Choose either single choice or multiple choice.');
    }
    if (effectiveEndTimeInput && !endTime) {
      return replyEphemeral(interaction, 'Enter a future time such as `2h`, `3d`, an ISO date, or a Discord timestamp like `<t:1799999999:R>`.');
    }

    state.title = title;
    state.description = description;
    state.endTimeInput = effectiveEndTimeInput;
    state.endTime = endTime;
    state.voteType = voteType;
    return updateWizard(interaction, state);
  }

  if (type === 'options') {
    const additions = collectOptions(interaction);
    const error = validateNewOptions(state.options, additions);
    if (error) return replyEphemeral(interaction, error);
    const allowSuggestions = interaction.fields.getRadioGroup('allow_suggestions');
    if (!['on', 'off'].includes(allowSuggestions)) {
      return replyEphemeral(interaction, 'Choose whether to allow suggestions.');
    }
    state.options.push(...additions);
    state.allowSuggestions = allowSuggestions === 'on';
    return updateWizard(interaction, state);
  }

  if (type === 'image') {
    const uploaded = interaction.fields.getUploadedFiles('image_file')?.first();
    const value = interaction.fields.getTextInputValue('image_url').trim();
    if (uploaded && !isAllowedUploadedImage(uploaded)) {
      return replyEphemeral(interaction, 'The uploaded file must be a PNG, JPG, JPEG, GIF, WEBP, or AVIF image.');
    }
    if (uploaded) {
      if (!isAllowedImageUrl(uploaded.url)) {
        return replyEphemeral(interaction, 'The uploaded file must have a supported image file extension.');
      }
      state.imageUrl = uploaded.url;
    } else if (value) {
      let parsedUrl;
      try {
        parsedUrl = new URL(value);
      } catch {
        return replyEphemeral(interaction, 'Enter a valid HTTP or HTTPS image URL.');
      }
      if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
        return replyEphemeral(interaction, 'Image URLs must use HTTP or HTTPS.');
      }
      if (!isAllowedImageUrl(parsedUrl.toString())) {
        return replyEphemeral(interaction, 'The image URL must end with a supported image file extension: PNG, JPG, JPEG, GIF, WEBP, or AVIF.');
      }
      state.imageUrl = parsedUrl.toString();
    } else {
      state.imageUrl = null;
    }
    return updateWizard(interaction, state);
  }

  return replyEphemeral(interaction, 'Unknown poll form.');
}

async function handleInitialImageModal(interaction) {
  const uploaded = interaction.fields.getUploadedFiles('image_file')?.first();
  const imageUrlInput = interaction.fields.getTextInputValue('image_url').trim();
  if (uploaded && !isAllowedUploadedImage(uploaded)) {
    return replyEphemeral(interaction, 'The uploaded file must be a PNG, JPG, JPEG, GIF, WEBP, or AVIF image.');
  }

  let imageUrl = uploaded?.url || null;
  if (uploaded) {
    if (!isAllowedImageUrl(uploaded.url)) {
      return replyEphemeral(interaction, 'The uploaded file must have a supported image file extension.');
    }
  } else if (imageUrlInput) {
    let parsedUrl;
    try {
      parsedUrl = new URL(imageUrlInput);
    } catch {
      return replyEphemeral(interaction, 'Enter a valid HTTP or HTTPS image URL.');
    }
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return replyEphemeral(interaction, 'Image URLs must use HTTP or HTTPS.');
    }
    if (!isAllowedImageUrl(parsedUrl.toString())) {
      return replyEphemeral(interaction, 'The image URL must end with a supported image file extension: PNG, JPG, JPEG, GIF, WEBP, or AVIF.');
    }
    imageUrl = parsedUrl.toString();
  }

  const id = randomUUID();
  const state = {
    id,
    ownerId: interaction.user.id,
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    createdAt: Date.now(),
    title: '',
    description: '',
    endTimeInput: '',
    endTime: null,
    voteType: 'single',
    options: [],
    allowSuggestions: false,
    imageUrl
  };
  wizardSessions.set(id, state);

  return interaction.reply({
    embeds: [buildWizardEmbed(state)],
    components: buildWizardComponents(state),
    flags: MessageFlags.Ephemeral
  });
}

async function publishPoll(interaction, state) {
  if (!state.title || state.options.length < 2) {
    return replyEphemeral(interaction, 'Add a title and at least two options before publishing.');
  }
  if (state.imageUrl && !isAllowedImageUrl(state.imageUrl)) {
    return replyEphemeral(interaction, 'The poll image must be a PNG, JPG, JPEG, GIF, WEBP, or AVIF file.');
  }
  if (state.endTime?.type === 'absolute' && state.endTime.timestamp <= Date.now()) {
    return replyEphemeral(interaction, 'The selected end time has passed. Update it before publishing.');
  }

  await interaction.deferUpdate();
  try {
    const channel = interaction.client.channels.cache.get(state.channelId)
      || await interaction.client.channels.fetch(state.channelId);
    if (!channel || !channel.isTextBased() || typeof channel.send !== 'function') {
      throw new Error('The poll channel is no longer available.');
    }

    const pollId = randomUUID();
    const poll = {
      id: pollId,
      title: state.title,
      description: state.description,
      options: state.options,
      voteType: state.voteType,
      allowSuggestions: state.allowSuggestions,
      imageUrl: state.imageUrl,
      votes: {},
      createdAt: Date.now(),
      creatorId: state.ownerId,
      guildId: state.guildId,
      channelId: state.channelId,
      messageId: null,
      endsAt: state.endTime?.type === 'absolute' ? state.endTime.timestamp : null,
      ended: false
    };

    const message = await channel.send({
      embeds: [buildPollEmbed(poll)],
      components: buildPollComponents(poll)
    });
    poll.messageId = message.id;
    if (state.endTime?.type === 'relative') {
      poll.endsAt = Date.now() + state.endTime.durationMs;
      try {
        await message.edit({ embeds: [buildPollEmbed(poll)] });
      } catch (error) {
        console.error(`[Poll] Could not display end time for poll ${pollId}:`, error);
      }
    }

    const data = readPollData();
    data.polls[pollId] = poll;
    writePollData(data);
    if (poll.endsAt) schedulePollEnd(pollId, interaction.client);

    wizardSessions.delete(state.id);
    await interaction.editReply({
      content: `Poll published in <#${state.channelId}>.`,
      embeds: [],
      components: []
    });
  } catch (error) {
    console.error('[Poll] Failed to publish poll:', error);
    await interaction.editReply({
      content: 'Could not publish the poll. Check the bot channel permissions and try again.',
      embeds: [],
      components: []
    });
  }
}

async function handlePublicButton(interaction) {
  const [, , pollId, action] = interaction.customId.split(':');
  const data = readPollData();
  const poll = data.polls[pollId];
  if (!poll) return replyEphemeral(interaction, 'This poll could not be found.');

  if (action === 'results') {
    return interaction.reply({ embeds: [buildPollEmbed(poll)], flags: MessageFlags.Ephemeral });
  }
  if (action === 'suggest') {
    if (poll.ended || (poll.endsAt && poll.endsAt <= Date.now())) {
      return replyEphemeral(interaction, 'This poll has ended.');
    }
    if (!poll.allowSuggestions) return replyEphemeral(interaction, 'Suggestions are disabled for this poll.');
    if (poll.options.length >= MAX_OPTIONS) return replyEphemeral(interaction, 'This poll already has the maximum number of options.');
    return interaction.showModal(buildOptionsModal(`poll:m:suggest:${pollId}`, poll.options.length));
  }
  if (action === 'end') {
    if (poll.ended) return replyEphemeral(interaction, 'This poll has already ended.');
    const canEnd = poll.creatorId === interaction.user.id
      || interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (!canEnd) return replyEphemeral(interaction, 'Only the poll creator or a server manager can end this poll.');

    poll.ended = true;
    writePollData(data);
    clearPollTimer(pollId);
    return interaction.update({
      embeds: [buildPollEmbed(poll)],
      components: buildPollComponents(poll)
    });
  }
  return replyEphemeral(interaction, 'Unknown poll action.');
}

async function handleSuggestionModal(interaction, pollId) {
  const data = readPollData();
  const poll = data.polls[pollId];
  if (!poll) return replyEphemeral(interaction, 'This poll could not be found.');
  if (poll.ended || (poll.endsAt && poll.endsAt <= Date.now())) {
    return replyEphemeral(interaction, 'This poll has ended.');
  }
  if (!poll.allowSuggestions) return replyEphemeral(interaction, 'Suggestions are disabled for this poll.');

  const additions = collectOptions(interaction);
  const error = validateNewOptions(poll.options, additions);
  if (error) return replyEphemeral(interaction, error);

  poll.options.push(...additions);
  writePollData(data);
  return interaction.update({
    embeds: [buildPollEmbed(poll)],
    components: buildPollComponents(poll)
  });
}

async function handleVote(interaction) {
  const [, , pollId] = interaction.customId.split(':');
  const data = readPollData();
  const poll = data.polls[pollId];
  if (!poll) return replyEphemeral(interaction, 'This poll could not be found.');
  if (poll.ended || (poll.endsAt && poll.endsAt <= Date.now())) {
    if (!poll.ended) {
      poll.ended = true;
      writePollData(data);
      clearPollTimer(pollId);
    }
    return replyEphemeral(interaction, 'This poll has ended.');
  }

  const selected = interaction.values.map(value => Number.parseInt(value, 10));
  if (!selected.length || selected.some(index => !Number.isInteger(index) || index < 0 || index >= poll.options.length)) {
    return replyEphemeral(interaction, 'That vote is invalid. Please try again.');
  }
  if (poll.voteType === 'single' && selected.length !== 1) {
    return replyEphemeral(interaction, 'Choose one option for this poll.');
  }

  if (!poll.votes || typeof poll.votes !== 'object' || Array.isArray(poll.votes)) poll.votes = {};
  poll.votes[interaction.user.id] = [...new Set(selected)];
  writePollData(data);
  return interaction.update({
    embeds: [buildPollEmbed(poll)],
    components: buildPollComponents(poll)
  });
}

async function handleModal(interaction) {
  const [, , type, id] = interaction.customId.split(':');
  if (type === 'init') return handleInitialImageModal(interaction);
  if (type === 'suggest') return handleSuggestionModal(interaction, id);
  return handleWizardModal(interaction, type, id);
}

async function handleInteraction(interaction) {
  if (interaction.customId.startsWith('poll:w:')) return handleWizardButton(interaction);
  if (interaction.customId.startsWith('poll:m:')) return handleModal(interaction);
  if (interaction.customId.startsWith('poll:p:')) {
    const action = interaction.customId.split(':')[3];
    if (action === 'vote') return handleVote(interaction);
    return handlePublicButton(interaction);
  }
  return replyEphemeral(interaction, 'Unknown poll interaction.');
}

function clearPollTimer(pollId) {
  const timer = pollTimers.get(pollId);
  if (timer) clearTimeout(timer);
  pollTimers.delete(pollId);
}

function schedulePollEnd(pollId, client) {
  clearPollTimer(pollId);
  const poll = readPollData().polls[pollId];
  if (!poll || poll.ended || !poll.endsAt) return;

  const delay = Math.max(0, poll.endsAt - Date.now());
  const timer = setTimeout(() => {
    pollTimers.delete(pollId);
    if (poll.endsAt > Date.now()) {
      schedulePollEnd(pollId, client);
      return;
    }
    endPollAutomatically(pollId, client).catch(error => {
      console.error(`[Poll] Failed to end poll ${pollId} automatically:`, error);
    });
  }, Math.min(delay, MAX_TIMER_DELAY));
  timer.unref?.();
  pollTimers.set(pollId, timer);
}

async function endPollAutomatically(pollId, client) {
  const data = readPollData();
  const poll = data.polls[pollId];
  if (!poll || poll.ended) return;
  if (poll.endsAt > Date.now()) return schedulePollEnd(pollId, client);

  poll.ended = true;
  writePollData(data);
  const channel = await client.channels.fetch(poll.channelId);
  const message = await channel.messages.fetch(poll.messageId);
  await message.edit({
    embeds: [buildPollEmbed(poll)],
    components: buildPollComponents(poll)
  });
}

function scheduleAll(client) {
  const data = readPollData();
  for (const poll of Object.values(data.polls)) {
    if (poll.endsAt && !poll.ended) schedulePollEnd(poll.id, client);
  }
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('poll')
    .setDescription('Create an interactive poll')
    .setDefaultMemberPermissions(PermissionFlagsBits.SendMessages),

  async execute(interaction) {
    if (!interaction.inGuild()) {
      return interaction.reply({ content: 'Polls can only be created in a server.', flags: MessageFlags.Ephemeral });
    }

    for (const [id, state] of wizardSessions) {
      if (Date.now() - state.createdAt > 30 * 60 * 1000) wizardSessions.delete(id);
    }

    return interaction.showModal(buildInitialImageModal());
  },

  handleInteraction,
  scheduleAll
};