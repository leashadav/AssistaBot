const { strToU8, zipSync } = require('fflate');
const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  ChannelType,
  MessageFlags,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  TextDisplayBuilder,
  LabelBuilder,
  RadioGroupBuilder,
  AttachmentBuilder
} = require('discord.js');
const { randomUUID } = require('crypto');
const applicationManager = require('../modules/applicationManager');

const DISCORD_LIMITS = {
  modalTitle: 45,
  textInputLabel: 45,
  textInputLength: 4000,
  embedTitle: 256,
  embedDescription: 4096,
  embedFieldValue: 1024,
  messageContent: 2000,
  selectOptionLabel: 100
};

function getQuestionText(question) {
  return typeof question === 'string' ? question : String(question?.text || '');
}

function getQuestionType(question) {
  return typeof question === 'object' && question?.type === 'yesno' ? 'yesno' : 'text';
}
const ROLE_SETTINGS = [
  { key: 'allowed', label: 'Allowed applicants', description: 'Only these roles may apply; empty means everyone' },
  { key: 'denied', label: 'Blocked applicants', description: 'Members with any of these roles cannot apply' },
  { key: 'managers', label: 'Type-specific application reviewers', description: 'Roles allowed to review this type' },
  { key: 'approvedAdd', label: 'Roles to add on approval', description: 'Roles assigned when an application is approved' },
  { key: 'approvedRemove', label: 'Roles to remove on approval', description: 'Roles removed when an application is approved' },
  { key: 'declinedAdd', label: 'Roles to add on decline', description: 'Roles assigned when an application is declined' },
  { key: 'declinedRemove', label: 'Roles to remove on decline', description: 'Roles removed when an application is declined' }
];
const APPLICATION_MANAGER_ROLES_SETTING = {
  key: 'applicationManagerRoles',
  label: 'Application Manager Roles',
  description: 'Roles allowed to create, edit, and delete application types'
};
const APPLICATION_REVIEWER_ROLES_SETTING = {
  key: 'applicationReviewerRoles',
  label: 'Application Reviewer Roles',
  description: 'Roles allowed to approve or decline any application'
};
const APPLICATION_PING_ROLES_SETTING = {
  key: 'applicationPingRoles',
  label: 'Application Ping Roles',
  description: 'Roles pinged in both the staff review channel and the private applicant thread'
};
const SETUP_ROLE_SETTINGS = [
  APPLICATION_MANAGER_ROLES_SETTING,
  APPLICATION_REVIEWER_ROLES_SETTING,
  APPLICATION_PING_ROLES_SETTING
];
const ALL_ROLE_SETTINGS = [
  ...SETUP_ROLE_SETTINGS,
  ...ROLE_SETTINGS
];
const APPLICATIONS_PER_PAGE = 25;

function getReviewChannelId(guildData, application) {
  return guildData?.reviewChannelId || application?.reviewChannelId || null;
}

function getApplication(guildId, applicationId) {
  const data = applicationManager.load();
  const guildData = applicationManager.getGuildData(data, guildId);
  const selectedApplicationId = applicationId || guildData.selectedApplicationId;
  return {
    data,
    guildData,
    applicationId: selectedApplicationId,
    application: guildData.applications[selectedApplicationId]
  };
}

function roleMentions(guild, roleIds) {
  if (!roleIds.length) return 'None';
  const mentions = roleIds.map(id => guild.roles.cache.has(id) ? `<@&${id}>` : `Missing role (${id})`).join(', ');
  return mentions.length > 350 ? `${mentions.slice(0, 347)}...` : mentions;
}

function getApplicationPage(guildData, applicationId, page) {
  const applicationIds = Object.keys(guildData.applications);
  const selectedApplicationId = guildData.applications[applicationId]
    ? applicationId
    : guildData.selectedApplicationId;
  const pageCount = Math.max(1, Math.ceil(applicationIds.length / APPLICATIONS_PER_PAGE));
  const requestedPage = Number.isInteger(page) ? page : 0;
  const currentPage = Math.min(Math.max(0, requestedPage), pageCount - 1);
  return { applicationIds, selectedApplicationId, currentPage, pageCount };
}

function buildApplicationTypeRow(guildData, applicationId, page, view) {
  const { applicationIds, selectedApplicationId, currentPage, pageCount } =
    getApplicationPage(guildData, applicationId, page);
  return new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`application:${view}_type:${currentPage}`)
      .setPlaceholder(`Choose application type (${currentPage + 1}/${pageCount})`)
      .addOptions(applicationIds
        .slice(currentPage * APPLICATIONS_PER_PAGE, (currentPage + 1) * APPLICATIONS_PER_PAGE)
        .map(id => ({
          label: guildData.applications[id].form.title.slice(0, DISCORD_LIMITS.selectOptionLabel),
          value: id,
          default: id === selectedApplicationId
        })))
  );
}

async function replyWithControlPanel(interaction, dashboard) {
  return interaction.reply({
    ...dashboard,
    flags: MessageFlags.Ephemeral
  });
}

function buildHomeDashboard(guild, notice = '') {
  const { guildData } = getApplication(guild.id);
  const applicationCount = Object.keys(guildData.applications).length;
  return {
    content: [
      notice,
      '**Application module**',
      `${applicationCount} application type${applicationCount === 1 ? '' : 's'} configured.`,
      'Choose a section below. Your selection stays in this panel; use **Back** from Setup or Manage to return here.'
    ].filter(Boolean).join('\n\n'),
    components: [
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('application:home:setup')
          .setLabel('Setup')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('application:home:manage')
          .setLabel('Manage applications')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('application:home:export')
          .setLabel('Export submissions')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('application:home:close')
          .setLabel('Close')
          .setStyle(ButtonStyle.Danger)
      )
    ]
  };
}

function buildManageDashboard(guild, { applicationId, page = 0, notice = '' } = {}) {
  const { guildData } = getApplication(guild.id, applicationId);
  const { applicationIds, selectedApplicationId, currentPage, pageCount } =
    getApplicationPage(guildData, applicationId, page);
  const application = guildData.applications[selectedApplicationId];
  const questionList = application.form.questions.length
    ? application.form.questions.map((question, index) => {
      const label = getQuestionType(question) === 'yesno' ? ' [Yes/No]' : '';
      return `${index + 1}.${label} ${getQuestionText(question)}`;
    }).join('\n')
    : 'No questions configured yet.';
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle('Manage applications')
    .setDescription((application.form.description || '(No description)').slice(0, DISCORD_LIMITS.embedDescription))
    .addFields(
      { name: 'Application type', value: application.form.title.slice(0, DISCORD_LIMITS.embedFieldValue) },
      { name: `Questions (${application.form.questions.length}/5)`, value: questionList.slice(0, DISCORD_LIMITS.embedFieldValue) }
    );
  const actionOptions = [
    { label: 'Edit form title and description', value: 'edit_form' },
    { label: 'Add a question', value: 'add_question' },
    { label: 'Edit a question', value: 'edit_question' },
    { label: 'Remove a question', value: 'remove_question' },
    { label: 'Configure application roles', value: 'configure_roles' },
    { label: 'Repost pending applications', value: 'repost_pending' },
    { label: 'Publish applicant panel to a channel', value: 'publish_panel' },
    { label: 'Create application type', value: 'create_application' },
    ...(applicationIds.length > 1
      ? [{ label: 'Delete this application type', value: 'delete_application' }]
      : []),
    ...(currentPage > 0 ? [{ label: 'Previous page of types', value: 'page:previous' }] : []),
    ...(currentPage < pageCount - 1 ? [{ label: 'Next page of types', value: 'page:next' }] : [])
  ];
  return {
    content: (notice || `Selected application: ${application.form.title}`)
      .slice(0, DISCORD_LIMITS.messageContent),
    embeds: [embed],
    components: [
      buildApplicationTypeRow(guildData, selectedApplicationId, currentPage, 'manage'),
      new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`application:manage_action:${selectedApplicationId}:${currentPage}`)
          .setPlaceholder('Manage this application type')
          .addOptions(actionOptions)
      ),
      new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('application:home:main')
          .setLabel('Back')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('application:manage_close')
          .setLabel('Close')
          .setStyle(ButtonStyle.Danger)
      )
    ]
  };
}

function buildConfigDashboard(guild, {
  roleKey = APPLICATION_MANAGER_ROLES_SETTING.key,
  notice = ''
} = {}) {
  const { guildData, application } = getApplication(guild.id);
  const roleSetting = SETUP_ROLE_SETTINGS.find(setting => setting.key === roleKey) || SETUP_ROLE_SETTINGS[0];
  const configuredRoleIds = roleSetting.key === APPLICATION_MANAGER_ROLES_SETTING.key
    ? guildData.applicationManagerRoles
    : roleSetting.key === APPLICATION_REVIEWER_ROLES_SETTING.key
      ? guildData.applicationReviewerRoles
      : (guildData.applicationPingRoles || []);
  const reviewChannelId = getReviewChannelId(guildData, application);
  const reviewChannel = reviewChannelId
    ? `<#${reviewChannelId}>`
    : 'Not set';
  const applyChannel = guildData.applyChannelId
    ? `<#${guildData.applyChannelId}>`
    : 'Not set';
  const content = [
    notice,
    '**Application setup**',
    `**${roleSetting.label}:** ${roleMentions(guild, configuredRoleIds)}`,
    `**Applicant panel channel:** ${applyChannel}`,
    `**Private staff review channel:** ${reviewChannel}`,
    roleSetting.key === APPLICATION_MANAGER_ROLES_SETTING.key
      ? 'Administrator and Manage Server permissions can always configure access. Application Manager Roles can create, edit, and delete types, and can also approve or decline any application.'
      : roleSetting.key === APPLICATION_REVIEWER_ROLES_SETTING.key
        ? 'Application Reviewer Roles can only approve or decline applications. Application Manager Roles can also review all applications.'
        : 'Application Ping Roles are pinged in both the staff review channel and the private applicant thread when an application is submitted.',
    'These settings apply to all application types. Changes save immediately.'
  ].filter(Boolean).join('\n\n');
  const actionRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`application:config_setting:${roleSetting.key}`)
      .setPlaceholder('Choose a permission setting')
      .addOptions(SETUP_ROLE_SETTINGS.map(setting => ({
        label: setting.label,
        value: setting.key,
        default: setting.key === roleSetting.key
      })))
  );
  const applyChannelRow = new ActionRowBuilder().addComponents(
    new ChannelSelectMenuBuilder()
      .setCustomId(`application:config_apply_channel:${roleSetting.key}`)
      .setPlaceholder('Choose the channel where people apply')
      .setMinValues(1)
      .setMaxValues(1)
      .addChannelTypes(ChannelType.GuildText)
  );
  const channelRow = new ActionRowBuilder().addComponents(
    new ChannelSelectMenuBuilder()
      .setCustomId(`application:config_channel:${roleSetting.key}`)
      .setPlaceholder('Choose the private staff review channel')
      .setMinValues(1)
      .setMaxValues(1)
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
  );
  const rolesRow = new ActionRowBuilder().addComponents(
    new RoleSelectMenuBuilder()
      .setCustomId(`application:config_roles:${roleSetting.key}`)
      .setPlaceholder(`Replace ${roleSetting.label.toLowerCase()}`)
      .setMinValues(1)
      .setMaxValues(25)
  );
  const buttonsRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`application:config_clear:${roleSetting.key}`)
      .setLabel(`Clear ${roleSetting.label.toLowerCase()}`)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('application:home:main')
      .setLabel('Back')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('application:config_close')
      .setLabel('Close')
      .setStyle(ButtonStyle.Danger)
  );
  return {
    content,
    components: [
      actionRow,
      rolesRow,
      applyChannelRow,
      channelRow,
      buttonsRow
    ]
  };
}

function buildManageRolesDashboard(guild, {
  applicationId,
  roleKey = ROLE_SETTINGS[0].key,
  page = 0,
  notice = ''
} = {}) {
  const { guildData } = getApplication(guild.id, applicationId);
  const { selectedApplicationId, currentPage } = getApplicationPage(guildData, applicationId, page);
  const application = guildData.applications[selectedApplicationId];
  const roleSetting = ROLE_SETTINGS.find(setting => setting.key === roleKey) || ROLE_SETTINGS[0];
  const configuredRoleIds = application.roles[roleSetting.key] || [];
  const content = [
    notice,
    '**Application role settings**',
    `**Type:** ${application.form.title}`,
    `**${roleSetting.label}:** ${roleMentions(guild, configuredRoleIds)}`,
    roleSetting.description,
    'Changes save immediately.'
  ].filter(Boolean).join('\n\n');
  const settingRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`application:manage_roles_setting:${selectedApplicationId}:${currentPage}:${roleSetting.key}`)
      .setPlaceholder('Choose a role setting')
      .addOptions(ROLE_SETTINGS.map(setting => ({
        label: setting.label,
        value: setting.key,
        default: setting.key === roleSetting.key
      })))
  );
  const rolesRow = new ActionRowBuilder().addComponents(
    new RoleSelectMenuBuilder()
      .setCustomId(`application:manage_roles_select:${selectedApplicationId}:${roleSetting.key}:${currentPage}`)
      .setPlaceholder(`Replace ${roleSetting.label.toLowerCase()}`)
      .setMinValues(1)
      .setMaxValues(25)
  );
  const buttonsRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`application:manage_roles_clear:${selectedApplicationId}:${roleSetting.key}:${currentPage}`)
      .setLabel(`Clear ${roleSetting.label.toLowerCase()}`)
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`application:manage_roles_back:${selectedApplicationId}:${currentPage}`)
      .setLabel('Back to Manage')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('application:manage_close')
      .setLabel('Close')
      .setStyle(ButtonStyle.Danger)
  );
  return {
    content,
    components: [
      buildApplicationTypeRow(guildData, selectedApplicationId, currentPage, 'manage_roles'),
      settingRow,
      rolesRow,
      buttonsRow
    ]
  };
}

function buildPanel(application, applicationId = applicationManager.DEFAULT_APPLICATION_ID) {
  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(application.form.title.slice(0, DISCORD_LIMITS.embedTitle))
    .setDescription((application.form.description || 'Click below to apply.').slice(0, DISCORD_LIMITS.embedDescription));
  const button = new ButtonBuilder()
    .setCustomId(`application:apply:${applicationId}`)
    .setLabel('Apply')
    .setStyle(ButtonStyle.Primary);
  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(button)]
  };
}

function buildSubmissionEmbed(submission, guildId = null, { includeReplies = true } = {}) {
  const embed = new EmbedBuilder()
    .setColor(submission.status === 'approved' ? 0x57f287 : submission.status === 'declined' ? 0xed4245 : 0x5865f2)
    .setTitle(`Application: ${submission.formTitle}`.slice(0, DISCORD_LIMITS.embedTitle))
    .setDescription(`Applicant: <@${submission.userId}>\nSubmitted: <t:${Math.floor(submission.submittedAt / 1000)}:F>\nStatus: **${submission.status}**${includeReplies && submission.reviewerId ? ` by <@${submission.reviewerId}>` : ''}`)
    .setFooter({ text: `Application ID: ${submission.id}` });

  if (submission.threadClosedAt) {
    embed.addFields({ name: 'Conversation', value: 'Closed and transcript saved to the staff review channel.' });
  }
  if (submission.threadDeletedAt) {
    embed.addFields({ name: 'Conversation', value: 'Thread deleted; transcript remains in the staff review channel.' });
  }
  if (submission.threadInviteFailures) {
    embed.addFields({
      name: 'Reviewer access',
      value: `${submission.threadInviteFailures} configured reviewer(s) could not be added automatically. Use the Open thread button to join.`
    });
  }
  if (submission.reason) {
    embed.addFields({
      name: 'Reason',
      value: submission.reason.slice(0, DISCORD_LIMITS.embedFieldValue)
    });
  }
  const questions = submission.questions.map((question, index) => ({
    name: `${index + 1}. ${question}`.slice(0, DISCORD_LIMITS.embedTitle),
    answer: String(submission.answers[index] || '(No response)')
  }));
  if (questions.length) {
    const data = embed.toJSON();
    const usedCharacters =
      (data.title?.length || 0) +
      (data.description?.length || 0) +
      (data.footer?.text?.length || 0) +
      (data.fields || []).reduce((total, field) => total + field.name.length + field.value.length, 0);
    const questionNameCharacters = questions.reduce((total, question) => total + question.name.length, 0);
    const answerBudget = Math.max(0, 6000 - usedCharacters - questionNameCharacters);
    const answerLimit = Math.min(
      DISCORD_LIMITS.embedFieldValue,
      Math.floor(answerBudget / questions.length)
    );
    for (const question of questions) {
      const truncated = question.answer.length > answerLimit;
      const value = truncated && answerLimit > 3
        ? `${question.answer.slice(0, answerLimit - 3)}...`
        : question.answer.slice(0, answerLimit);
      embed.addFields({ name: question.name, value: value || '(Response is in attached application details.)' });
    }
  }
  if (includeReplies) {
    const timeline = [
      ...(submission.staffReplies || []).map(entry => ({ ...entry, viaBot: true })),
      ...(submission.userReplies || []).map(entry => ({ ...entry, viaBot: false }))
    ].sort((a, b) => (a.at || 0) - (b.at || 0));
    if (timeline.length) {
      const transcriptText = timeline
        .map(entry => `<t:${Math.floor((entry.at || submission.submittedAt) / 1000)}:t> <@${entry.userId}>${entry.viaBot ? ' (via bot)' : ''}: ${entry.message}`)
        .join('\n');
      embed.addFields({
        name: 'Transcript',
        value: transcriptText.slice(0, DISCORD_LIMITS.embedFieldValue)
      });
    }
  }
  return embed;
}

function buildSubmissionAnswersFile(submission) {
  const answers = submission.questions.map((question, index) =>
    `${index + 1}. ${question}\n${submission.answers[index] || '(No response)'}`
  );
  const content = [
    `Application: ${submission.formTitle}`,
    `Applicant: ${submission.username} (${submission.userId})`,
    `Submitted: ${new Date(submission.submittedAt).toISOString()}`,
    '',
    ...answers
  ].join('\n\n');
  return new AttachmentBuilder(Buffer.from(content, 'utf8'), {
    name: `application-${submission.id}-answers.txt`
  });
}

function buildDecisionEmbed(submission, status, reason) {
  const embed = new EmbedBuilder()
    .setColor(status === 'approved' ? 0x57f287 : 0xed4245)
    .setTitle(`Application ${status}`.slice(0, DISCORD_LIMITS.embedTitle))
    .setDescription(`Your application for **${submission.formTitle.slice(0, DISCORD_LIMITS.embedTitle)}** was ${status}.`);
  if (reason) {
    for (let offset = 0; offset < reason.length; offset += DISCORD_LIMITS.embedFieldValue) {
      embed.addFields({
        name: offset === 0 ? 'Decision reason' : 'Decision reason (continued)',
        value: reason.slice(offset, offset + DISCORD_LIMITS.embedFieldValue)
      });
    }
  }
  return embed;
}

function buildReviewComponents(submission) {
  const decisionDisabled = submission.status !== 'pending';
  const threadUnavailable = !submission.threadId || Boolean(submission.threadDeletedAt);
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`application:decision:approve:${submission.id}`)
        .setLabel('Approve')
        .setStyle(ButtonStyle.Success)
        .setDisabled(decisionDisabled),
      new ButtonBuilder()
        .setCustomId(`application:decision:decline:${submission.id}`)
        .setLabel('Decline')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(decisionDisabled),
      new ButtonBuilder()
        .setCustomId(`application:thread_open:${submission.id}`)
        .setLabel('Open thread')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(threadUnavailable),
      new ButtonBuilder()
        .setCustomId(`application:thread_close:${submission.id}`)
        .setLabel('Close thread')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(threadUnavailable || Boolean(submission.threadClosedAt)),
      new ButtonBuilder()
        .setCustomId(`application:thread_delete:${submission.id}`)
        .setLabel('Delete thread')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(threadUnavailable || !decisionDisabled)
    ),
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`application:thread_reply:${submission.id}`)
        .setLabel('Reply as bot')
        .setStyle(ButtonStyle.Primary)
        .setDisabled(threadUnavailable || Boolean(submission.threadClosedAt))
    )
  ];
}

function hasApplicationConfigPermission(interaction) {
  return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
    interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

function hasApplicationManagePermission(interaction, guildData) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ||
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const managerRoles = guildData.applicationManagerRoles;
  return Boolean(managerRoles.length &&
    interaction.member?.roles?.cache?.some(role => managerRoles.includes(role.id)));
}

async function updateReviewMessage(guild, submission) {
  if (!submission?.reviewChannelId || !submission?.reviewMessageId) return;
  try {
    const reviewChannel = await guild.channels.fetch(submission.reviewChannelId).catch(() => null);
    const reviewMessage = await reviewChannel?.messages?.fetch(submission.reviewMessageId).catch(() => null);
    if (!reviewMessage) return;
    await reviewMessage.edit({
      embeds: [buildSubmissionEmbed(submission, guild.id)],
      components: buildReviewComponents(submission),
      allowedMentions: { parse: [] }
    });
  } catch (error) {
    console.error('Error updating review message:', error?.message || error);
  }
}

function canReviewApplications(interaction, application, guildData) {
  if (hasApplicationManagePermission(interaction, guildData)) return true;
  const reviewerRoles = guildData.applicationReviewerRoles;
  const canReviewGlobally = reviewerRoles.length &&
    interaction.member?.roles?.cache?.some(role => reviewerRoles.includes(role.id));
  const legacyTypeManagers = application.roles.managers;
  const canReviewThisType = legacyTypeManagers.length &&
    interaction.member?.roles?.cache?.some(role => legacyTypeManagers.includes(role.id));
  return Boolean(canReviewGlobally || canReviewThisType);
}

function findSubmission(guildId, submissionId) {
  const { data, guildData } = getApplication(guildId);
  for (const [applicationId, application] of Object.entries(guildData.applications)) {
    const submission = application.submissions[submissionId];
    if (submission) return { data, guildData, application, applicationId, submission };
  }
  return { data, guildData, application: null, applicationId: null, submission: null };
}

function getThreadStaffRoleIds(guildData, application) {
  return [...new Set([
    ...guildData.applicationManagerRoles,
    ...guildData.applicationReviewerRoles,
    ...application.roles.managers
  ])];
}

async function addCachedThreadStaff(thread, guild, roleIds, applicantId) {
  const memberIds = new Set();
  for (const roleId of roleIds) {
    const role = guild.roles.cache.get(roleId);
    if (!role) {
      console.warn(`Application thread could not resolve configured staff role ${roleId}.`);
      continue;
    }
    for (const member of role.members.values()) {
      if (member.id !== applicantId) memberIds.add(member.id);
    }
  }

  const failures = [];
  for (const memberId of memberIds) {
    try {
      await thread.members.add(memberId);
    } catch (error) {
      failures.push({ memberId, message: error.message || String(error) });
      console.error(`Could not add application reviewer ${memberId} to thread ${thread.id}:`, error);
    }
  }
  return failures;
}

async function buildThreadTranscript(thread) {
  const messages = [];
  let before;
  while (true) {
    const page = await thread.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!page.size) break;
    messages.push(...page.values());
    if (page.size < 100) break;
    before = page.last().id;
  }
  messages.sort((left, right) => left.createdTimestamp - right.createdTimestamp);
  const lines = messages.map(message => {
    const author = message.author
      ? `${message.author.tag || message.author.username} (${message.author.id})`
      : 'System';
    const content = message.content || '';
    const attachments = [...message.attachments.values()]
      .map(attachment => `${attachment.name || 'attachment'}: ${attachment.url}`);
    const embeds = message.embeds.map(embed => {
      const fields = (embed.fields || []).map(field => `${field.name}: ${field.value}`).join('\n');
      return [embed.title, embed.description, fields].filter(Boolean).join('\n');
    });
    return [
      `[${new Date(message.createdTimestamp).toISOString()}] ${author}`,
      content,
      ...attachments,
      ...embeds
    ].filter(Boolean).join('\n');
  });
  return Buffer.from(lines.join('\n\n'), 'utf8');
}

async function sendThreadTranscript(guild, submission, thread, data) {
  if (submission.threadTranscriptSentAt) return;
  const messages = await thread.messages.fetch({ limit: 100 }).catch(() => null);
  if (messages) {
    const existingKeys = new Set([
      ...(submission.staffReplies || []).map(r => `${r.at}:${r.message}`),
      ...(submission.userReplies || []).map(r => `${r.at}:${r.message}`)
    ]);
    const sorted = [...messages.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    for (const msg of sorted) {
      if (msg.id === submission.threadMessageId) continue;
      const text = msg.content?.trim();
      if (!text) continue;
      if (msg.author?.bot) continue;
      const key = `${msg.createdTimestamp}:${text}`;
      if (existingKeys.has(key)) continue;
      submission.userReplies = submission.userReplies || [];
      submission.userReplies.push({
        userId: msg.author.id,
        message: text,
        at: msg.createdTimestamp
      });
      existingKeys.add(key);
    }
  }
  submission.threadTranscriptSentAt = Date.now();
  applicationManager.save(data);
  await updateReviewMessage(guild, submission);
}

async function updateSubmissionMessages(guild, submission) {
  const embed = buildSubmissionEmbed(submission, guild.id);
  let reviewUpdated = true;
  if (submission.reviewMessageId && submission.reviewChannelId) {
    try {
      const reviewChannel = await guild.channels.fetch(submission.reviewChannelId);
      const reviewMessage = await reviewChannel?.messages?.fetch(submission.reviewMessageId);
      if (reviewMessage) {
        await reviewMessage.edit({
          embeds: [embed],
          components: buildReviewComponents(submission),
          allowedMentions: { parse: [] }
        });
      } else {
        reviewUpdated = false;
      }
    } catch (error) {
      reviewUpdated = false;
      console.error('Application was saved, but its staff review message could not be updated:', error);
    }
  }
  if (submission.threadId && submission.threadMessageId && !submission.threadDeletedAt) {
    try {
      const thread = await guild.channels.fetch(submission.threadId);
      const threadMessage = await thread?.messages?.fetch(submission.threadMessageId);
      if (threadMessage) {
        await threadMessage.edit({
          embeds: [buildSubmissionEmbed(submission, guild.id, { includeReplies: false })],
          allowedMentions: { parse: [] }
        });
      }
    } catch (error) {
      console.error('Application was saved, but its applicant thread message could not be updated:', error);
    }
  }
  return reviewUpdated;
}

async function getAuthorizedThreadSubmission(interaction, submissionId, requireManager = false) {
  const context = findSubmission(interaction.guildId, submissionId);
  if (!context.application || !context.submission) {
    await interaction.reply({ content: 'This application review is no longer available.', flags: MessageFlags.Ephemeral });
    return null;
  }
  const authorized = requireManager
    ? hasApplicationManagePermission(interaction, context.guildData)
    : canReviewApplications(interaction, context.application, context.guildData);
  if (!authorized) {
    await interaction.reply({
      content: requireManager
        ? 'Only Application Managers or users with Administrator/Manage Server permission can close or delete review threads.'
        : 'You need an Application Reviewer Role, Application Manager Role, or a manager role for this type to manage its review thread.',
      flags: MessageFlags.Ephemeral
    });
    return null;
  }
  return context;
}

async function handleOpenReviewThread(interaction, submissionId) {
  const context = await getAuthorizedThreadSubmission(interaction, submissionId);
  if (!context) return;
  const { submission } = context;
  if (!submission.threadId || submission.threadDeletedAt) {
    return interaction.reply({ content: 'This application thread is no longer available.', flags: MessageFlags.Ephemeral });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const thread = await interaction.guild.channels.fetch(submission.threadId);
    if (!thread?.isThread()) throw new Error('The saved application thread could not be found.');
    await thread.members.add(interaction.user.id);
    return interaction.editReply(`You have been added to the private application thread: <#${thread.id}>`);
  } catch (error) {
    console.error(`Could not add reviewer ${interaction.user.id} to application thread ${submission.threadId}:`, error);
    return interaction.editReply(`Could not open the private application thread: ${error.message || 'thread access failed'}`);
  }
}

async function handleCloseReviewThread(interaction, submissionId) {
  const context = await getAuthorizedThreadSubmission(interaction, submissionId, true);
  if (!context) return;
  const { data, submission } = context;
  if (!submission.threadId || submission.threadDeletedAt) {
    return interaction.reply({ content: 'This application thread is no longer available.', flags: MessageFlags.Ephemeral });
  }
  if (submission.threadClosedAt) {
    return interaction.reply({ content: 'This application thread is already closed.', flags: MessageFlags.Ephemeral });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const thread = await interaction.guild.channels.fetch(submission.threadId);
    if (!thread?.isThread()) throw new Error('The saved application thread could not be found.');
    await sendThreadTranscript(interaction.guild, submission, thread, data);
    if (thread.archived) await thread.setArchived(false);
    await thread.setLocked(true, `Closed by ${interaction.user.tag || interaction.user.id}`);
    await thread.setArchived(true, `Closed by ${interaction.user.tag || interaction.user.id}`);
    submission.threadClosedAt = Date.now();
    applicationManager.save(data);
    await updateSubmissionMessages(interaction.guild, submission);
    return interaction.editReply('Application thread closed and transcript copied to the private staff review channel.');
  } catch (error) {
    console.error(`Could not close application thread ${submission.threadId}:`, error);
    return interaction.editReply(`Could not close the application thread: ${error.message || 'thread close failed'}`);
  }
}

async function handleConfirmThreadDeletion(interaction, submissionId) {
  const context = await getAuthorizedThreadSubmission(interaction, submissionId, true);
  if (!context) return;
  const { submission } = context;
  if (!submission.threadId || submission.threadDeletedAt) {
    return interaction.reply({ content: 'This application thread is no longer available.', flags: MessageFlags.Ephemeral });
  }
  if (submission.status === 'pending') {
    return interaction.reply({ content: 'A pending application thread cannot be deleted. Decide the application first.', flags: MessageFlags.Ephemeral });
  }
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`application:thread_delete_confirm:${submissionId}`)
      .setLabel('Delete thread')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('application:thread_delete_cancel')
      .setLabel('Cancel')
      .setStyle(ButtonStyle.Secondary)
  );
  return interaction.reply({
    content: 'Delete this private application thread? Its transcript will be saved in the staff review channel first.',
    components: [row],
    flags: MessageFlags.Ephemeral
  });
}

async function handleDeleteReviewThread(interaction, submissionId) {
  const context = await getAuthorizedThreadSubmission(interaction, submissionId, true);
  if (!context) return;
  const { data, submission } = context;
  if (!submission.threadId || submission.threadDeletedAt) {
    return interaction.update({ content: 'This application thread is no longer available.', components: [] });
  }
  if (submission.status === 'pending') {
    return interaction.update({ content: 'A pending application thread cannot be deleted. Decide the application first.', components: [] });
  }
  await interaction.deferUpdate();
  try {
    const thread = await interaction.guild.channels.fetch(submission.threadId);
    if (!thread?.isThread()) throw new Error('The saved application thread could not be found.');
    await sendThreadTranscript(interaction.guild, submission, thread, data);
    await thread.delete(`Deleted by ${interaction.user.tag || interaction.user.id}`);
    submission.threadDeletedAt = Date.now();
    applicationManager.save(data);
    await updateSubmissionMessages(interaction.guild, submission);
    return interaction.editReply('Application thread deleted; transcript saved to the private staff review channel.');
  } catch (error) {
    console.error(`Could not delete application thread ${submission.threadId}:`, error);
    return interaction.editReply(`Could not delete the application thread: ${error.message || 'thread deletion failed'}`);
  }
}

async function handleThreadMessage(message) {
  if (!message.guild || message.author.bot || !message.channel.isThread?.()) return false;
  const { data, guildData } = getApplication(message.guild.id);
  const submission = Object.values(guildData.applications)
    .flatMap(application => Object.values(application.submissions))
    .find(candidate => candidate.threadId === message.channel.id);
  if (!submission || submission.threadDeletedAt) return false;
  submission.lastActivityAt = Date.now();
  submission.inactivityWarningSentAt = null;
  if (message.author.id === submission.userId && message.content?.trim()) {
    submission.userReplies = submission.userReplies || [];
    submission.userReplies.push({
      userId: message.author.id,
      message: message.content.trim(),
      at: Date.now()
    });
    applicationManager.save(data);
    await updateReviewMessage(message.guild, submission);
    return true;
  }
  applicationManager.save(data);

  const reviewChannel = await message.guild.channels.fetch(submission.reviewChannelId);
  if (!reviewChannel?.isTextBased() || !reviewChannel.send) {
    throw new Error(`Private staff review channel ${submission.reviewChannelId} is not available.`);
  }
  const copiedMessage = new EmbedBuilder()
    .setColor(0x5865f2)
    .setAuthor({
      name: message.member?.displayName || message.author.tag || message.author.username
    })
    .setDescription(message.content.slice(0, 4000) || '(No text content.)')
    .setTimestamp(message.createdAt)
    .setFooter({ text: `Application conversation • ${submission.id}` });
  const attachments = [...message.attachments.values()];
  if (attachments.length) {
    copiedMessage.addFields({
      name: 'Attachments',
      value: attachments.map(file => `[${file.name || 'attachment'}](${file.url})`).join('\n').slice(0, 1024)
    });
  }
  await reviewChannel.send({
    embeds: [copiedMessage],
    allowedMentions: { parse: [] }
  });
  return true;
}

async function handleManageAction(interaction, applicationId, page) {
  const action = interaction.values[0];
  const { application, guildData } = getApplication(interaction.guildId, applicationId);
  if (!application) {
    return interaction.reply({ content: 'That application type no longer exists. Return to the Manage button in `/application`.', flags: MessageFlags.Ephemeral });
  }

  if (action.startsWith('page:')) {
    const nextPage = action === 'page:next' ? page + 1 : page - 1;
    return interaction.update(buildManageDashboard(interaction.guild, {
      applicationId,
      page: nextPage
    }));
  }

  if (action === 'create_application') {
    const modal = new ModalBuilder()
      .setCustomId(`application:create_type:${page}`)
      .setTitle('Create application type')
      .addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('application_name')
          .setLabel('Application type name')
          .setStyle(TextInputStyle.Short)
          .setMaxLength(DISCORD_LIMITS.embedTitle)
          .setRequired(true)
      ));
    return interaction.showModal(modal);
  }

  if (action === 'delete_application') {
    const { guildData } = getApplication(interaction.guildId);
    if (Object.keys(guildData.applications).length <= 1) {
      return interaction.reply({ content: 'At least one application type must remain.', flags: MessageFlags.Ephemeral });
    }
    const confirmRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`application:manage_delete_confirm:${applicationId}:${page}`)
        .setLabel('Delete type and its submissions')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`application:manage_delete_cancel:${applicationId}:${page}`)
        .setLabel('Cancel')
        .setStyle(ButtonStyle.Secondary)
    );
    return interaction.update({
      content: `Delete **${application.form.title}** and permanently remove its saved submissions?`,
      components: [confirmRow]
    });
  }

  if (action === 'edit_form') {
    const modal = new ModalBuilder()
      .setCustomId(`application:form:${applicationId}:${page}`)
      .setTitle('Edit application form')
      .addComponents(
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('form_title')
            .setLabel('Application title')
            .setStyle(TextInputStyle.Short)
            .setMaxLength(DISCORD_LIMITS.embedTitle)
            .setRequired(true)
            .setValue(application.form.title.slice(0, DISCORD_LIMITS.embedTitle))
        ),
        new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('form_description')
            .setLabel('Instructions shown on the panel')
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(DISCORD_LIMITS.textInputLength)
            .setRequired(false)
            .setValue((application.form.description || '').slice(0, DISCORD_LIMITS.textInputLength))
        )
      );
    return interaction.showModal(modal);
  }

  if (action === 'add_question') {
    if (application.form.questions.length >= 5) {
      return interaction.reply({
        content: 'Discord modals support up to five response fields, so this application already has the maximum of five questions.',
        flags: MessageFlags.Ephemeral
      });
    }
    const modal = new ModalBuilder()
      .setCustomId(`application:question_add:${applicationId}:${page}`)
      .setTitle('Add application question')
      .addComponents(new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('question')
          .setLabel('Question (up to 4000 characters)')
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(DISCORD_LIMITS.textInputLength)
          .setRequired(true)
      ))
      .addLabelComponents(
        new LabelBuilder()
          .setLabel('Answer type')
          .setRadioGroupComponent(
            new RadioGroupBuilder()
              .setCustomId('answer_type')
              .setRequired(true)
              .addOptions(
                { label: 'Text input', value: 'text', default: true },
                { label: 'Yes / No', value: 'yesno' }
              )
          )
      );
    return interaction.showModal(modal);
  }

  if (action === 'edit_question') {
    if (!application.form.questions.length) {
      return interaction.reply({ content: 'There are no questions to edit.', flags: MessageFlags.Ephemeral });
    }
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`application:manage_edit_question:${applicationId}:${page}`)
      .setPlaceholder('Choose a question to edit')
      .addOptions(application.form.questions.map((question, index) => ({
        label: `${index + 1}. ${getQuestionText(question)}`.slice(0, 100),
        value: String(index)
      })));
    return interaction.update({
      content: 'Choose the question to edit.',
      components: [new ActionRowBuilder().addComponents(menu)]
    });
  }

  if (action === 'remove_question') {
    if (!application.form.questions.length) {
      return interaction.reply({ content: 'There are no questions to remove.', flags: MessageFlags.Ephemeral });
    }
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`application:manage_remove_question:${applicationId}:${page}`)
      .setPlaceholder('Choose a question to remove')
      .addOptions(application.form.questions.map((question, index) => ({
        label: `${index + 1}. ${getQuestionText(question)}`.slice(0, 100),
        value: String(index)
      })));
    return interaction.update({
      content: 'Choose the question to remove. The change is saved immediately.',
      components: [new ActionRowBuilder().addComponents(menu)]
    });
  }

  if (action === 'configure_roles') {
    return interaction.update(buildManageRolesDashboard(interaction.guild, { applicationId, page }));
  }

  if (action === 'repost_pending') {
    const reviewChannelId = getReviewChannelId(guildData, application);
    if (!reviewChannelId) {
      return interaction.reply({ content: 'Choose a private staff review channel from Setup first.', flags: MessageFlags.Ephemeral });
    }
    const pendingSubmissions = Object.values(application.submissions || {}).filter(s => s.status === 'pending');
    if (!pendingSubmissions.length) {
      return interaction.reply({ content: 'There are no pending applications for this type.', flags: MessageFlags.Ephemeral });
    }
    await interaction.deferUpdate();
    const reviewChannel = await interaction.guild.channels.fetch(reviewChannelId).catch(() => null);
    if (!reviewChannel?.isTextBased() || !reviewChannel.send) {
      return interaction.editReply(buildManageDashboard(interaction.guild, {
        applicationId,
        page,
        notice: 'Configured private staff review channel is not available.'
      }));
    }
    const pingRoleIds = (guildData.applicationPingRoles || []).filter(roleId => roleId !== interaction.guildId);
    const reviewContent = pingRoleIds.map(roleId => `<@&${roleId}>`).join(' ');
    for (const submission of pendingSubmissions) {
      const reviewMessage = await reviewChannel.send({
        ...(reviewContent ? { content: reviewContent } : {}),
        embeds: [buildSubmissionEmbed(submission, interaction.guildId)],
        components: buildReviewComponents(submission),
        allowedMentions: { roles: pingRoleIds, users: [] }
      });
      submission.reviewChannelId = reviewChannelId;
      submission.reviewMessageId = reviewMessage.id;
    }
    applicationManager.save(data);
    return interaction.editReply(buildManageDashboard(interaction.guild, {
      applicationId,
      page,
      notice: `Reposted ${pendingSubmissions.length} pending application${pendingSubmissions.length === 1 ? '' : 's'} to <#${reviewChannelId}>.`
    }));
  }

  if (action === 'publish_panel') {
    if (!application.form.questions.length) {
      return interaction.reply({ content: 'Add at least one question before publishing an application panel.', flags: MessageFlags.Ephemeral });
    }
    if (!getReviewChannelId(guildData, application)) {
      return interaction.reply({ content: 'Choose a private staff review channel from the Setup button in `/application` before publishing.', flags: MessageFlags.Ephemeral });
    }
    if (guildData.applyChannelId) {
      await interaction.deferUpdate();
      const targetChannel = await interaction.guild.channels.fetch(guildData.applyChannelId).catch(() => null);
      if (targetChannel?.type === ChannelType.GuildText) {
        const message = await targetChannel.send({ ...buildPanel(application, applicationId), allowedMentions: { parse: [] } });
        return interaction.editReply(buildManageDashboard(interaction.guild, {
          applicationId,
          page,
          notice: `Applicant panel published in <#${targetChannel.id}>${message?.url ? ` (${message.url})` : ''}.`
        }));
      }
      return interaction.editReply(buildManageDashboard(interaction.guild, {
        applicationId,
        page,
        notice: 'Configured applicant panel channel is not available. Update it in Setup.'
      }));
    }
    const channelMenu = new ChannelSelectMenuBuilder()
      .setCustomId(`application:manage_publish:${applicationId}:${page}`)
      .setPlaceholder('Choose a public channel for the Apply panel')
      .setMinValues(1)
      .setMaxValues(1)
      .addChannelTypes(ChannelType.GuildText);
    return interaction.update({
      content: 'Choose a standard text channel where applicants can see and use the panel.',
      components: [new ActionRowBuilder().addComponents(channelMenu)]
    });
  }
}

async function handleApply(interaction, applicationId = applicationManager.DEFAULT_APPLICATION_ID) {
  const { data, guildData, application } = getApplication(interaction.guildId, applicationId);
  if (!application) {
    return interaction.reply({ content: 'This application type is no longer available.', flags: MessageFlags.Ephemeral });
  }
  if (!application.form.questions.length) {
    return interaction.reply({ content: 'Applications are not configured yet.', flags: MessageFlags.Ephemeral });
  }
  if (application.form.questions.some(question => {
    const text = getQuestionText(question);
    return !text || text.length > DISCORD_LIMITS.textInputLength;
  })) {
    return interaction.reply({
      content: "This form has a question that exceeds Discord's 4000-character limit. Remove and recreate the question from Manage before accepting applications.",
      flags: MessageFlags.Ephemeral
    });
  }
  if (!getReviewChannelId(guildData, application)) {
    return interaction.reply({ content: 'Applications are not accepting submissions right now.', flags: MessageFlags.Ephemeral });
  }
  if (interaction.channel?.type !== ChannelType.GuildText) {
    return interaction.reply({ content: 'This application panel is not in a standard text channel and cannot create a private review thread.', flags: MessageFlags.Ephemeral });
  }

  const member = interaction.member?.roles?.cache
    ? interaction.member
    : await interaction.guild.members.fetch(interaction.user.id);
  const memberRoles = member.roles.cache;
  if (application.roles.denied.some(roleId => memberRoles.has(roleId))) {
    return interaction.reply({ content: 'You are not eligible to apply for this form.', flags: MessageFlags.Ephemeral });
  }
  if (application.roles.allowed.length && !application.roles.allowed.some(roleId => memberRoles.has(roleId))) {
    return interaction.reply({ content: 'You need an eligible server role to apply for this form.', flags: MessageFlags.Ephemeral });
  }
  const hasPending = Object.values(application.submissions).some(submission =>
    submission.userId === interaction.user.id && submission.status === 'pending'
  );
  if (hasPending) {
    return interaction.reply({ content: 'You already have an application waiting for review.', flags: MessageFlags.Ephemeral });
  }

  const submissionId = randomUUID();
  application.drafts[submissionId] = {
    userId: interaction.user.id,
    applicationId,
    panelChannelId: interaction.channelId,
    formTitle: application.form.title,
    questions: [...application.form.questions],
    createdAt: Date.now()
  };
  for (const [draftId, draft] of Object.entries(application.drafts)) {
    if (Date.now() - draft.createdAt > 15 * 60 * 1000) delete application.drafts[draftId];
  }
  applicationManager.save(data);
  const modal = new ModalBuilder()
    .setCustomId(`application:submit:${applicationId}:${submissionId}`)
    .setTitle(application.form.title.slice(0, DISCORD_LIMITS.modalTitle));
  application.drafts[submissionId].questions.forEach((question, index) => {
    const text = getQuestionText(question);
    const label = new LabelBuilder()
      .setLabel(`Question ${index + 1}`)
      .setDescription(text.slice(0, 100));
    if (getQuestionType(question) === 'yesno') {
      label.setRadioGroupComponent(
        new RadioGroupBuilder()
          .setCustomId(`answer_${index}`)
          .setRequired(true)
          .addOptions(
            { label: 'Yes', value: 'Yes' },
            { label: 'No', value: 'No' }
          )
      );
    } else {
      label.setTextInputComponent(
        new TextInputBuilder()
          .setCustomId(`answer_${index}`)
          .setStyle(TextInputStyle.Paragraph)
          .setMaxLength(DISCORD_LIMITS.textInputLength)
          .setRequired(true)
      );
    }
    modal.addLabelComponents(label);
  });
  return interaction.showModal(modal);
}

async function handleSubmission(interaction, applicationId, submissionId) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { data, guildData, application } = getApplication(interaction.guildId, applicationId);
  if (!application) return interaction.editReply('This application type is no longer available.');
  const draft = application.drafts[submissionId];
  if (!draft || draft.userId !== interaction.user.id || Date.now() - draft.createdAt > 15 * 60 * 1000) {
    return interaction.editReply('This application form is no longer available.');
  }
  const reviewChannelId = getReviewChannelId(guildData, application);
  if (!reviewChannelId) return interaction.editReply('This application form is no longer available.');

  const hasPending = Object.values(application.submissions).some(submission =>
    submission.userId === interaction.user.id && submission.status === 'pending'
  );
  if (hasPending) {
    return interaction.editReply('You already have an application waiting for review.');
  }

  const now = Date.now();
  const submission = {
    id: submissionId,
    applicationId,
    userId: interaction.user.id,
    username: interaction.user.tag || interaction.user.username,
    formTitle: draft.formTitle,
    questions: draft.questions.map(getQuestionText),
    answers: draft.questions.map((question, index) => {
      if (getQuestionType(question) === 'yesno') {
        const field = interaction.fields.getField?.(`answer_${index}`);
        return String(field?.value || '').trim();
      }
      return interaction.fields.getTextInputValue(`answer_${index}`).trim();
    }),
    submittedAt: now,
    lastActivityAt: now,
    inactivityWarningSentAt: null,
    status: 'pending',
    reviewerId: null,
    reason: null,
    reviewChannelId,
    panelChannelId: draft.panelChannelId,
    threadId: null,
    threadMessageId: null,
    reviewMessageId: null,
    threadClosedAt: null,
    threadDeletedAt: null,
    threadTranscriptSentAt: null
  };
  const member = interaction.member?.roles?.cache
    ? interaction.member
    : await interaction.guild.members.fetch(interaction.user.id);
  const memberRoles = member.roles.cache;
  if (application.roles.denied.some(roleId => memberRoles.has(roleId)) ||
      (application.roles.allowed.length && !application.roles.allowed.some(roleId => memberRoles.has(roleId)))) {
    delete application.drafts[submissionId];
    applicationManager.save(data);
    return interaction.editReply('Your server roles changed, so you are no longer eligible to apply.');
  }
  delete application.drafts[submissionId];
  application.submissions[submission.id] = submission;
  applicationManager.save(data);

  let thread;
  let reviewMessage;
  try {
    const reviewChannel = await interaction.guild.channels.fetch(reviewChannelId);
    if (!reviewChannel?.isTextBased() || !reviewChannel.send) {
      throw new Error('Configured private staff review channel is not a text channel.');
    }
    const parentChannel = await interaction.guild.channels.fetch(draft.panelChannelId);
    if (parentChannel?.type !== ChannelType.GuildText || !parentChannel.threads?.create) {
      throw new Error('The application panel must be in a standard text channel that supports private threads.');
    }
    if (parentChannel.id === reviewChannel.id) {
      throw new Error('The panel channel and private staff review channel must be different channels.');
    }
    thread = await parentChannel.threads.create({
      name: `${submission.formTitle} - ${submission.username}`.replace(/\s+/g, ' ').slice(0, 100),
      type: ChannelType.PrivateThread,
      invitable: false,
      reason: `Application submitted by ${submission.username} (${submission.userId})`
    });
    submission.threadId = thread.id;
    applicationManager.save(data);
    await thread.members.add(submission.userId);
    const inviteFailures = await addCachedThreadStaff(
      thread,
      interaction.guild,
      getThreadStaffRoleIds(guildData, application),
      submission.userId
    );
    submission.threadInviteFailures = inviteFailures.length;
    const pingRoleIds = (guildData.applicationPingRoles || []).filter(roleId => roleId !== interaction.guildId);
    const threadMentions = [
      `<@${submission.userId}>`,
      ...pingRoleIds.map(roleId => `<@&${roleId}>`)
    ].join(' ');
    const threadMessage = await thread.send({
      content: `${threadMentions}\nYour application was submitted! Staff can ask follow-up questions here.`,
      embeds: [buildSubmissionEmbed(submission, interaction.guildId, { includeReplies: false })],
      allowedMentions: { users: [submission.userId], roles: pingRoleIds }
    });
    submission.threadMessageId = threadMessage.id;
    applicationManager.save(data);
    const reviewContent = [
      pingRoleIds.map(roleId => `<@&${roleId}>`).join(' '),
      `New application from <@${submission.userId}>. Follow-up questions and replies are copied here from the private thread.`
    ].filter(Boolean).join('\n');
    reviewMessage = await reviewChannel.send({
      content: reviewContent,
      embeds: [buildSubmissionEmbed(submission, interaction.guildId)],
      components: buildReviewComponents(submission),
      allowedMentions: { roles: pingRoleIds, users: [] }
    });
    submission.reviewMessageId = reviewMessage.id;
    applicationManager.save(data);
    return interaction.editReply(
      inviteFailures.length
        ? `Your application was submitted in a [private thread](https://discord.com/channels/${interaction.guildId}/${thread.id}). Some staff could not be auto-added; authorized reviewers can use **Open thread** in the staff review channel.`
        : `Your application was submitted in a [private thread](https://discord.com/channels/${interaction.guildId}/${thread.id}) and sent to staff for review.`
    );
  } catch (error) {
    console.error('Application was saved but its private review thread could not be completed:', error);
    if (reviewMessage) {
      try {
        await reviewMessage.delete();
      } catch (cleanupError) {
        console.error(`Could not remove incomplete staff review message ${reviewMessage.id}:`, cleanupError);
      }
    }
    if (thread) {
      try {
        await thread.delete('Cleaning up an incomplete application review thread');
      } catch (cleanupError) {
        console.error(`Could not clean up incomplete application thread ${thread.id}:`, cleanupError);
      }
    }
    delete application.submissions[submission.id];
    applicationManager.save(data);
    return interaction.editReply(`Your application could not be submitted because the private review thread could not be completed: ${error.message || 'thread setup failed'}. Please try again or contact a server administrator.`);
  }
}

async function handleDecisionButton(interaction, status, submissionId) {
  const { application, guildData, submission } = findSubmission(interaction.guildId, submissionId);
  if (!application || !submission || submission.status !== 'pending') {
    return interaction.reply({ content: 'This application is no longer waiting for review.', flags: MessageFlags.Ephemeral });
  }
  if (!canReviewApplications(interaction, application, guildData)) {
    return interaction.reply({ content: 'You need an Application Reviewer Role, Application Manager Role, or a manager role for this type to review applications.', flags: MessageFlags.Ephemeral });
  }

  const decisionLabel = status === 'approved' ? 'Approve application' : 'Decline application';
  const modal = new ModalBuilder()
    .setCustomId(`application:decision:${status}:${submissionId}`)
    .setTitle(decisionLabel)
    .addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder()
        .setCustomId('reason')
        .setLabel('Reason (optional)')
        .setStyle(TextInputStyle.Paragraph)
        .setMaxLength(DISCORD_LIMITS.textInputLength)
        .setRequired(false)
    ));
  return interaction.showModal(modal);
}

async function handleDecision(interaction, status, submissionId) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { data, guildData, application, submission } = findSubmission(interaction.guildId, submissionId);
  if (!application || !submission || submission.status !== 'pending') {
    return interaction.editReply('This application is no longer waiting for review.');
  }
  if (!canReviewApplications(interaction, application, guildData)) {
    return interaction.editReply('You need an Application Reviewer Role, Application Manager Role, or a manager role for this type to review applications.');
  }

  const reason = interaction.fields.getTextInputValue('reason').trim();

  const approved = status === 'approved';
  const auditReason = (reason ? `Application ${status}: ${reason}` : `Application ${status}`).slice(0, 512);
  const rolesToAdd = approved ? application.roles.approvedAdd : application.roles.declinedAdd;
  const rolesToRemove = approved ? application.roles.approvedRemove : application.roles.declinedRemove;
  const conflictingRole = rolesToAdd.find(roleId => rolesToRemove.includes(roleId));
  if (conflictingRole) {
    return interaction.editReply(`Role ${conflictingRole} is configured to be both added and removed for this decision. Fix the role settings and try again.`);
  }
  const configuredRoleIds = [...new Set([...rolesToAdd, ...rolesToRemove])];
  const missingRole = configuredRoleIds.find(roleId => !interaction.guild.roles.cache.has(roleId));
  if (missingRole) {
    return interaction.editReply(`Cannot apply the configured role actions because role ${missingRole} no longer exists. Update the application role settings and try again.`);
  }

  try {
    if (configuredRoleIds.length) {
      const botMember = interaction.guild.members.me || await interaction.guild.members.fetchMe();
      if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
        return interaction.editReply('The bot needs the Manage Roles permission to apply the configured decision roles.');
      }
      const tooHighRole = configuredRoleIds.find(roleId => {
        const role = interaction.guild.roles.cache.get(roleId);
        return role.managed || role.position >= botMember.roles.highest.position;
      });
      if (tooHighRole) {
        return interaction.editReply(`The bot cannot manage role ${tooHighRole}. Move the bot role above it and try again.`);
      }
    }

    const applicant = await interaction.guild.members.fetch(submission.userId);
    if (rolesToRemove.length) await applicant.roles.remove(rolesToRemove, auditReason);
    if (rolesToAdd.length) await applicant.roles.add(rolesToAdd, auditReason);

    submission.status = status;
    submission.reviewerId = interaction.user.id;
    submission.reason = reason;
    submission.reviewedAt = Date.now();
    applicationManager.save(data);
  } catch (error) {
    console.error('Application decision failed while applying roles or saving the result:', error);
    return interaction.editReply(`The decision could not be completed: ${error.message || 'role update or data save failed'}`);
  }

  const reviewUpdated = await updateSubmissionMessages(interaction.guild, submission);
  let applicantNotified = false;
  if (submission.threadId && !submission.threadDeletedAt && !submission.threadClosedAt) {
    try {
      const thread = await interaction.guild.channels.fetch(submission.threadId);
      if (thread?.isThread()) {
        await thread.send({
          content: `<@${submission.userId}>`,
          embeds: [buildDecisionEmbed(submission, status, reason)],
          allowedMentions: { users: [submission.userId] }
        });
        applicantNotified = true;
      }
    } catch (error) {
      console.error(`Application ${status} was saved, but the applicant thread could not be notified:`, error);
    }
  }

  const extra = [
    reviewUpdated ? null : 'The review message could not be updated.',
    applicantNotified || submission.threadClosedAt || submission.threadDeletedAt
      ? null
      : 'The applicant may not see the decision until the thread is reopened or the staff review message is checked.'
  ].filter(Boolean).join(' ');
  return interaction.editReply(`Application ${status}.${extra ? ` ${extra}` : ''}`);
}

function buildApplicationsWorkbook(applications) {
  const applicationList = Array.isArray(applications) ? applications : [applications];
  const submissions = applicationList.flatMap(application => Object.values(application.submissions))
    .sort((a, b) => a.submittedAt - b.submittedAt);
  const questionCount = Math.max(
    0,
    ...applicationList.map(application => application.form.questions.length),
    ...submissions.map(submission => submission.questions.length)
  );
  const columns = [
    { header: 'Application', width: 28 },
    { header: 'Applicant', width: 28 },
    { header: 'User ID', width: 22 },
    { header: 'Submitted at (UTC)', width: 24 },
    { header: 'Status', width: 14 },
    { header: 'Reviewer ID', width: 22 },
    { header: 'Decision reason', width: 40 },
    ...Array.from({ length: questionCount }, (_, index) => [
      { header: `Question ${index + 1}`, width: 40 },
      { header: `Response ${index + 1}`, width: 40 }
    ]).flat()
  ];
  const rows = [columns.map(column => column.header)];
  for (const submission of submissions) {
    const row = [
      submission.formTitle,
      submission.username,
      submission.userId,
      new Date(submission.submittedAt).toISOString(),
      submission.status,
      submission.reviewerId || '',
      submission.reason || ''
    ];
    submission.questions.forEach((question, index) => {
      row.push(question, submission.answers[index] || '');
    });
    rows.push(row);
  }

  const xmlEscape = value => String(value ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
  const columnName = number => {
    let name = '';
    for (let index = number; index > 0; index = Math.floor((index - 1) / 26)) {
      name = String.fromCharCode(65 + ((index - 1) % 26)) + name;
    }
    return name;
  };
  const sheetRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, columnIndex) => {
      const style = rowIndex === 0 ? ' s="1"' : '';
      const reference = `${columnName(columnIndex + 1)}${rowIndex + 1}`;
      return `<c r="${reference}"${style} t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
    }).join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join('');
  const lastColumn = columnName(columns.length);
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<bookViews><workbookView/></bookViews><sheets><sheet name="Applications" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>'),
    'xl/styles.xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'),
    'xl/worksheets/sheet1.xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      `<dimension ref="A1:${lastColumn}${rows.length}"/>` +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      `<cols>${columns.map((column, index) => `<col min="${index + 1}" max="${index + 1}" width="${column.width}" customWidth="1"/>`).join('')}</cols>` +
      `<sheetData>${sheetRows}</sheetData><autoFilter ref="A1:${lastColumn}${rows.length}"/></worksheet>`)
  };
  return Buffer.from(zipSync(files));
}

async function exportApplications(interaction) {
  const { guildData } = getApplication(interaction.guildId);
  if (!hasApplicationManagePermission(interaction, guildData)) {
    return interaction.reply({
      content: 'You need Administrator, Manage Server, or an Application Manager Role to export applications.',
      flags: MessageFlags.Ephemeral
    });
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const applications = Object.values(guildData.applications);
  const submissions = applications.flatMap(application => Object.values(application.submissions));
  const workbook = buildApplicationsWorkbook(applications);
  const file = new AttachmentBuilder(workbook, { name: `applications-${interaction.guildId}.xlsx` });
  return interaction.editReply({
    content: `Exported ${submissions.length} application${submissions.length === 1 ? '' : 's'} as an Excel workbook.`,
    files: [file]
  });
}

const INACTIVITY_WARNING_MS = 24 * 60 * 60 * 1000;
const INACTIVITY_DELETE_MS = 24 * 60 * 60 * 1000;
const INACTIVITY_CHECK_INTERVAL_MS = 15 * 60 * 1000;
let inactivityMonitorTimer = null;

async function checkInactiveThreads(client) {
  const data = applicationManager.load();
  const now = Date.now();
  let changed = false;

  for (const [guildId, guildData] of Object.entries(data.guilds || {})) {
    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) continue;
    const pingRoleIds = (guildData.applicationPingRoles || []).filter(roleId => roleId !== guildId);

    for (const application of Object.values(guildData.applications || {})) {
      for (const [submissionId, submission] of Object.entries(application.submissions || {})) {
        if (submission.status !== 'pending' && submission.decidedAt && now - submission.decidedAt >= INACTIVITY_DELETE_MS) {
          delete application.submissions[submissionId];
          changed = true;
          continue;
        }
        if (!submission.threadId || submission.threadDeletedAt || submission.threadClosedAt) continue;
        const lastActivity = submission.lastActivityAt || submission.submittedAt || 0;
        if (!lastActivity) continue;

        if (!submission.inactivityWarningSentAt && now - lastActivity >= INACTIVITY_WARNING_MS) {
          const thread = await guild.channels.fetch(submission.threadId).catch(() => null);
          if (!thread?.isThread()) continue;
          if (thread.archived) await thread.setArchived(false).catch(() => {});
          const mentions = [`<@${submission.userId}>`, ...pingRoleIds.map(id => `<@&${id}>`)].join(' ');
          await thread.send({
            content: `${mentions} This thread has been inactive for 24 hours and will be deleted in 24 hours if no response is made.`,
            allowedMentions: { users: [submission.userId], roles: pingRoleIds }
          }).catch(() => {});
          submission.inactivityWarningSentAt = now;
          changed = true;
        } else if (
          submission.inactivityWarningSentAt &&
          lastActivity <= submission.inactivityWarningSentAt &&
          now - submission.inactivityWarningSentAt >= INACTIVITY_DELETE_MS
        ) {
          const thread = await guild.channels.fetch(submission.threadId).catch(() => null);
          if (thread?.isThread()) {
            await sendThreadTranscript(guild, submission, thread, data).catch(() => {});
            await thread.delete('Inactive for 48 hours').catch(() => {});
          }
          submission.threadDeletedAt = now;
          changed = true;
          await updateReviewMessage(guild, submission).catch(() => {});
        }
      }
    }
  }

  if (changed) applicationManager.save(data);
}

function startInactivityMonitor(client) {
  if (inactivityMonitorTimer) return;
  inactivityMonitorTimer = setInterval(() => {
    checkInactiveThreads(client).catch(error => {
      console.error('Error checking inactive application threads:', error);
    });
  }, INACTIVITY_CHECK_INTERVAL_MS);
  if (typeof inactivityMonitorTimer.unref === 'function') {
    inactivityMonitorTimer.unref();
  }
}

module.exports = {
  autoRunPanelAction: true,
  data: new SlashCommandBuilder()
    .setName('application')
    .setDescription('Configure and manage in-Discord applications')
    .addSubcommand(subcommand =>
      subcommand.setName('setup')
        .setDescription('Open the persistent application setup panel'))
    .addSubcommand(subcommand =>
      subcommand.setName('manage')
        .setDescription('Open the persistent application management panel'))
    .addSubcommand(subcommand =>
      subcommand.setName('panel')
        .setDescription('Open the application module menu'))
    .addSubcommand(subcommand =>
      subcommand.setName('publish')
        .setDescription('Publish the applicant panel in this channel'))
    .addSubcommand(subcommand =>
      subcommand.setName('export')
        .setDescription('Export application submissions to an Excel workbook')),

  async execute(interaction) {
    const subcommand = interaction.options.getSubcommand();
    if (subcommand === 'manage') {
      const { data, guildData } = getApplication(interaction.guildId);
      if (!hasApplicationManagePermission(interaction, guildData)) {
        return interaction.reply({
          content: 'You need Administrator, Manage Server, or an Application Manager Role to manage application types.',
          flags: MessageFlags.Ephemeral
        });
      }
      applicationManager.save(data);
      return replyWithControlPanel(interaction, buildManageDashboard(interaction.guild));
    }
    if (subcommand === 'setup') {
      const { data } = getApplication(interaction.guildId);
      if (!hasApplicationConfigPermission(interaction)) {
        return interaction.reply({
          content: 'Only users with Administrator or Manage Server permissions can change application access and configuration.',
          flags: MessageFlags.Ephemeral
        });
      }
      applicationManager.save(data);
      return replyWithControlPanel(interaction, buildConfigDashboard(interaction.guild));
    }
    if (subcommand === 'panel') {
      const { guildData } = getApplication(interaction.guildId);
      if (!hasApplicationManagePermission(interaction, guildData)) {
        return interaction.reply({
          content: 'You need Administrator, Manage Server, or an Application Manager Role to open the application menu.',
          flags: MessageFlags.Ephemeral
        });
      }
      return replyWithControlPanel(interaction, buildHomeDashboard(interaction.guild));
    }
    if (subcommand === 'publish') {
      const { application, applicationId, guildData } = getApplication(interaction.guildId);
      if (!hasApplicationManagePermission(interaction, guildData)) {
        return interaction.reply({
          content: 'You need Administrator, Manage Server, or an Application Manager Role to publish application panels.',
          flags: MessageFlags.Ephemeral
        });
      }
      if (!application.form.questions.length || !getReviewChannelId(guildData, application)) {
        return interaction.reply({
          content: `Configure at least one question from the Manage button and a private staff review channel from the Setup button in \`/application\` for **${application.form.title}** first.`,
          flags: MessageFlags.Ephemeral
        });
      }
      if (interaction.channel?.type !== ChannelType.GuildText) {
        return interaction.reply({
          content: 'Application panels must be published in a standard text channel so private application threads can be created from it.',
          flags: MessageFlags.Ephemeral
        });
      }
      await interaction.channel.send({ ...buildPanel(application, applicationId), allowedMentions: { parse: [] } });
      return interaction.reply({ content: 'Application panel published in this channel.', flags: MessageFlags.Ephemeral });
    }
    if (subcommand === 'export') return exportApplications(interaction);
  },

  async handleComponent(interaction) {
    const customId = interaction.customId;
    if (customId === 'application:home:main') {
      return interaction.update(buildHomeDashboard(interaction.guild));
    }
    if (customId === 'application:home:close') {
      return interaction.update({ content: 'Application panel closed.', components: [] });
    }
    if (customId === 'application:home:setup') {
      if (!hasApplicationConfigPermission(interaction)) {
        return interaction.reply({
          content: 'Only users with Administrator or Manage Server permissions can open application setup.',
          flags: MessageFlags.Ephemeral
        });
      }
      return interaction.update(buildConfigDashboard(interaction.guild));
    }
    if (customId === 'application:home:manage') {
      const { guildData } = getApplication(interaction.guildId);
      if (!hasApplicationManagePermission(interaction, guildData)) {
        return interaction.reply({
          content: 'You need Administrator, Manage Server, or an Application Manager Role to manage application types.',
          flags: MessageFlags.Ephemeral
        });
      }
      return interaction.update(buildManageDashboard(interaction.guild));
    }
    if (customId === 'application:home:export') {
      return exportApplications(interaction);
    }
    const applyMatch = customId.match(/^application:apply(?::([^:]+))?$/);
    if (applyMatch) return handleApply(interaction, applyMatch[1] || applicationManager.DEFAULT_APPLICATION_ID);
    if (customId.startsWith('application:decision:')) {
      const [, , decision, submissionId] = customId.split(':');
      return handleDecisionButton(interaction, decision === 'approve' ? 'approved' : 'declined', submissionId);
    }
    if (customId.startsWith('application:thread_open:')) {
      return handleOpenReviewThread(interaction, customId.split(':').pop());
    }
    if (customId.startsWith('application:thread_reply:')) {
      const submissionId = customId.split(':')[2];
      const context = await getAuthorizedThreadSubmission(interaction, submissionId, true);
      if (!context) return;
      const { submission } = context;
      if (!submission.threadId || submission.threadDeletedAt || submission.threadClosedAt) {
        return interaction.reply({ content: 'This application thread is no longer open.', flags: MessageFlags.Ephemeral });
      }
      const modal = new ModalBuilder()
        .setCustomId(`application:thread_reply_modal:${submissionId}`)
        .setTitle('Reply to applicant as bot')
        .addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('message')
            .setLabel('Message to send')
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(DISCORD_LIMITS.messageContent)
            .setRequired(true)
        ));
      return interaction.showModal(modal);
    }
    if (customId.startsWith('application:thread_close:')) {
      return handleCloseReviewThread(interaction, customId.split(':').pop());
    }
    if (customId.startsWith('application:thread_delete:')) {
      return handleConfirmThreadDeletion(interaction, customId.split(':').pop());
    }
    if (customId.startsWith('application:thread_delete_confirm:')) {
      return handleDeleteReviewThread(interaction, customId.split(':').pop());
    }
    if (customId === 'application:thread_delete_cancel') {
      return interaction.update({ content: 'Thread deletion cancelled.', components: [] });
    }
    if (customId.startsWith('application:manage_')) {
      const { guildData } = getApplication(interaction.guildId);
      if (!hasApplicationManagePermission(interaction, guildData)) {
        return interaction.reply({
          content: 'You need an Application Manager Role or Administrator/Manage Server permission to manage application types.',
          flags: MessageFlags.Ephemeral
        });
      }
    }
    if (customId.startsWith('application:config_')) {
      if (!hasApplicationConfigPermission(interaction)) {
        return interaction.reply({
          content: 'Only users with Administrator or Manage Server permissions can change application configuration.',
          flags: MessageFlags.Ephemeral
        });
      }
    }
    if (customId.startsWith('application:manage_type:')) {
      const page = Number(customId.split(':')[2]);
      const applicationId = interaction.values[0];
      const { data, guildData, application } = getApplication(interaction.guildId, applicationId);
      if (!application) {
        return interaction.reply({ content: 'That application type no longer exists.', flags: MessageFlags.Ephemeral });
      }
      guildData.selectedApplicationId = applicationId;
      applicationManager.save(data);
      return interaction.update(buildManageDashboard(interaction.guild, { applicationId, page }));
    }
    if (customId.startsWith('application:manage_action:')) {
      const [, , applicationId, page] = customId.split(':');
      const { guildData } = getApplication(interaction.guildId);
      if (!hasApplicationManagePermission(interaction, guildData)) {
        return interaction.reply({ content: 'You need an Application Manager Role or Administrator/Manage Server permission.', flags: MessageFlags.Ephemeral });
      }
      return handleManageAction(interaction, applicationId, Number(page));
    }
    if (customId.startsWith('application:manage_publish:')) {
      const [, , applicationId, page] = customId.split(':');
      const { application, guildData } = getApplication(interaction.guildId, applicationId);
      if (!application) {
        return interaction.reply({ content: 'That application type no longer exists.', flags: MessageFlags.Ephemeral });
      }
      if (!application.form.questions.length || !getReviewChannelId(guildData, application)) {
        return interaction.reply({
          content: 'Configure at least one question and a private staff review channel before publishing this application.',
          flags: MessageFlags.Ephemeral
        });
      }
      const channel = await interaction.guild.channels.fetch(interaction.values[0]);
      if (channel?.type !== ChannelType.GuildText) {
        return interaction.reply({
          content: 'Application panels must be published in a standard text channel so private application threads can be created from it.',
          flags: MessageFlags.Ephemeral
        });
      }
      await interaction.deferUpdate();
      await channel.send({
        ...buildPanel(application, applicationId),
        allowedMentions: { parse: [] }
      });
      return interaction.editReply(buildManageDashboard(interaction.guild, {
        applicationId,
        page: Number(page),
        notice: `Applicant panel published in <#${channel.id}>.`
      }));
    }
    if (customId === 'application:manage_close') {
      return interaction.update({ content: 'Application management closed.', components: [] });
    }
    if (customId.startsWith('application:manage_delete_confirm:')) {
      const [, , applicationId, page] = customId.split(':');
      const { data, guildData } = getApplication(interaction.guildId);
      if (!hasApplicationManagePermission(interaction, guildData)) {
        return interaction.reply({ content: 'You need an Application Manager Role or Administrator/Manage Server permission.', flags: MessageFlags.Ephemeral });
      }
      if (!guildData.applications[applicationId]) {
        return interaction.update(buildManageDashboard(interaction.guild, {
          applicationId: guildData.selectedApplicationId,
          page: Number(page),
          notice: 'That application type no longer exists.'
        }));
      }
      if (Object.keys(guildData.applications).length <= 1) {
        return interaction.update(buildManageDashboard(interaction.guild, {
          applicationId,
          page: Number(page),
          notice: 'At least one application type must remain.'
        }));
      }
      delete guildData.applications[applicationId];
      if (guildData.selectedApplicationId === applicationId) {
        guildData.selectedApplicationId = Object.keys(guildData.applications)[0];
      }
      applicationManager.save(data);
      return interaction.update(buildManageDashboard(interaction.guild, {
        applicationId: guildData.selectedApplicationId,
        page: Number(page),
        notice: 'Application type and its submissions deleted.'
      }));
    }
    if (customId.startsWith('application:manage_edit_question:')) {
      const [, , applicationId, page] = customId.split(':');
      const index = Number(interaction.values[0]);
      const { application, guildData } = getApplication(interaction.guildId, applicationId);
      if (!application || !Number.isInteger(index) || index < 0 || index >= application.form.questions.length) {
        return interaction.reply({ content: 'That question is no longer available.', flags: MessageFlags.Ephemeral });
      }
      const existing = application.form.questions[index];
      const existingType = getQuestionType(existing);
      const modal = new ModalBuilder()
        .setCustomId(`application:question_edit:${applicationId}:${page}:${index}`)
        .setTitle(`Edit question ${index + 1}`)
        .addComponents(new ActionRowBuilder().addComponents(
          new TextInputBuilder()
            .setCustomId('question')
            .setLabel('Question (up to 4000 characters)')
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(DISCORD_LIMITS.textInputLength)
            .setValue(getQuestionText(existing).slice(0, DISCORD_LIMITS.textInputLength))
            .setRequired(true)
        ))
        .addLabelComponents(
          new LabelBuilder()
            .setLabel('Answer type')
            .setRadioGroupComponent(
              new RadioGroupBuilder()
                .setCustomId('answer_type')
                .setRequired(true)
                .addOptions(
                  { label: 'Text input', value: 'text', default: existingType === 'text' },
                  { label: 'Yes / No', value: 'yesno', default: existingType === 'yesno' }
                )
            )
        );
      return interaction.showModal(modal);
    }
    if (customId.startsWith('application:manage_delete_cancel:')) {
      const [, , applicationId, page] = customId.split(':');
      return interaction.update(buildManageDashboard(interaction.guild, {
        applicationId,
        page: Number(page),
        notice: 'Application type deletion cancelled.'
      }));
    }
    if (customId.startsWith('application:manage_remove_question:')) {
      const [, , applicationId, page] = customId.split(':');
      const index = Number.parseInt(interaction.values[0], 10);
      const { data, application } = getApplication(interaction.guildId, applicationId);
      if (!application) {
        return interaction.reply({ content: 'That application type no longer exists.', flags: MessageFlags.Ephemeral });
      }
      if (!Number.isInteger(index) || index < 0 || index >= application.form.questions.length) {
        return interaction.update(buildManageDashboard(interaction.guild, {
          applicationId,
          page: Number(page),
          notice: 'That question is no longer available.'
        }));
      }
      const [removed] = application.form.questions.splice(index, 1);
      applicationManager.save(data);
      return interaction.update(buildManageDashboard(interaction.guild, {
        applicationId,
        page: Number(page),
        notice: `Removed question: **${removed}**`
      }));
    }
    if (customId.startsWith('application:config_setting:')) {
      const roleKey = interaction.values[0];
      if (!SETUP_ROLE_SETTINGS.some(setting => setting.key === roleKey)) {
        return interaction.reply({ content: 'Invalid application role setting.', flags: MessageFlags.Ephemeral });
      }
      return interaction.update(buildConfigDashboard(interaction.guild, { roleKey }));
    }
    if (customId.startsWith('application:config_apply_channel:')) {
      const [, , roleKey] = customId.split(':');
      const { data, guildData } = getApplication(interaction.guildId);
      guildData.applyChannelId = interaction.values[0];
      applicationManager.save(data);
      return interaction.update(buildConfigDashboard(interaction.guild, {
        roleKey,
        notice: 'Applicant panel channel saved.'
      }));
    }
    if (customId.startsWith('application:config_channel:')) {
      const [, , roleKey] = customId.split(':');
      const { data, guildData } = getApplication(interaction.guildId);
      guildData.reviewChannelId = interaction.values[0];
      applicationManager.save(data);
      return interaction.update(buildConfigDashboard(interaction.guild, {
        roleKey,
        notice: 'Private staff review channel saved.'
      }));
    }
    if (customId.startsWith('application:config_roles:')) {
      const [, , selectedKey] = customId.split(':');
      const { data, guildData } = getApplication(interaction.guildId);
      if (!SETUP_ROLE_SETTINGS.some(setting => setting.key === selectedKey)) {
        return interaction.reply({ content: 'Invalid application role setting.', flags: MessageFlags.Ephemeral });
      }
      if (interaction.values.includes(interaction.guildId)) {
        return interaction.reply({
          content: 'The @everyone role cannot be used for application managers or reviewers.',
          flags: MessageFlags.Ephemeral
        });
      }
      if (selectedKey === APPLICATION_MANAGER_ROLES_SETTING.key) {
        guildData.applicationManagerRoles = [...new Set(interaction.values)];
      } else if (selectedKey === APPLICATION_REVIEWER_ROLES_SETTING.key) {
        guildData.applicationReviewerRoles = [...new Set(interaction.values)];
      } else {
        guildData.applicationPingRoles = [...new Set(interaction.values)];
      }
      applicationManager.save(data);
      return interaction.update(buildConfigDashboard(interaction.guild, {
        roleKey: selectedKey,
        notice: 'Role settings saved.'
      }));
    }
    if (customId.startsWith('application:config_clear:')) {
      const [, , selectedKey] = customId.split(':');
      const { data, guildData } = getApplication(interaction.guildId);
      if (!SETUP_ROLE_SETTINGS.some(setting => setting.key === selectedKey)) {
        return interaction.reply({ content: 'Invalid application role setting.', flags: MessageFlags.Ephemeral });
      }
      if (selectedKey === APPLICATION_MANAGER_ROLES_SETTING.key) {
        guildData.applicationManagerRoles = [];
      } else if (selectedKey === APPLICATION_REVIEWER_ROLES_SETTING.key) {
        guildData.applicationReviewerRoles = [];
      } else {
        guildData.applicationPingRoles = [];
      }
      applicationManager.save(data);
      return interaction.update(buildConfigDashboard(interaction.guild, {
        roleKey: selectedKey,
        notice: 'Role settings cleared.'
      }));
    }
    if (customId.startsWith('application:manage_roles_type:')) {
      const page = Number(customId.split(':')[2]);
      const applicationId = interaction.values[0];
      const { data, guildData, application } = getApplication(interaction.guildId, applicationId);
      if (!application) {
        return interaction.reply({ content: 'That application type no longer exists.', flags: MessageFlags.Ephemeral });
      }
      guildData.selectedApplicationId = applicationId;
      applicationManager.save(data);
      return interaction.update(buildManageRolesDashboard(interaction.guild, { applicationId, page }));
    }
    if (customId.startsWith('application:manage_roles_setting:')) {
      const [, , applicationId, page] = customId.split(':');
      const roleKey = interaction.values[0];
      if (!ROLE_SETTINGS.some(setting => setting.key === roleKey)) {
        return interaction.reply({ content: 'Invalid application role setting.', flags: MessageFlags.Ephemeral });
      }
      return interaction.update(buildManageRolesDashboard(interaction.guild, {
        applicationId,
        roleKey,
        page: Number(page)
      }));
    }
    if (customId.startsWith('application:manage_roles_select:')) {
      const [, , applicationId, selectedKey, page] = customId.split(':');
      const { data, application } = getApplication(interaction.guildId, applicationId);
      if (!application) {
        return interaction.reply({ content: 'That application type no longer exists.', flags: MessageFlags.Ephemeral });
      }
      if (!ROLE_SETTINGS.some(setting => setting.key === selectedKey)) {
        return interaction.reply({ content: 'Invalid application role setting.', flags: MessageFlags.Ephemeral });
      }
      if (['managers', 'approvedAdd', 'declinedAdd', 'approvedRemove', 'declinedRemove'].includes(selectedKey) &&
          interaction.values.includes(interaction.guildId)) {
        return interaction.reply({
          content: 'The @everyone role cannot be used for reviewers or decision role actions.',
          flags: MessageFlags.Ephemeral
        });
      }
      application.roles[selectedKey] = [...new Set(interaction.values)];
      applicationManager.save(data);
      return interaction.update(buildManageRolesDashboard(interaction.guild, {
        applicationId,
        roleKey: selectedKey,
        page: Number(page),
        notice: 'Role settings saved.'
      }));
    }
    if (customId.startsWith('application:manage_roles_clear:')) {
      const [, , applicationId, selectedKey, page] = customId.split(':');
      const { data, application } = getApplication(interaction.guildId, applicationId);
      if (!application) {
        return interaction.reply({ content: 'That application type no longer exists.', flags: MessageFlags.Ephemeral });
      }
      if (!ROLE_SETTINGS.some(setting => setting.key === selectedKey)) {
        return interaction.reply({ content: 'Invalid application role setting.', flags: MessageFlags.Ephemeral });
      }
      application.roles[selectedKey] = [];
      applicationManager.save(data);
      return interaction.update(buildManageRolesDashboard(interaction.guild, {
        applicationId,
        roleKey: selectedKey,
        page: Number(page),
        notice: 'Role settings cleared.'
      }));
    }
    if (customId.startsWith('application:manage_roles_back:')) {
      const [, , applicationId, page] = customId.split(':');
      return interaction.update(buildManageDashboard(interaction.guild, {
        applicationId,
        page: Number(page)
      }));
    }
    if (customId === 'application:config_close') {
      return interaction.update({ content: 'Application setup closed.', components: [] });
    }
  },

  async handleModal(interaction) {
    if (!interaction.customId.startsWith('application:submit:') &&
        !interaction.customId.startsWith('application:decision:')) {
      const { guildData } = getApplication(interaction.guildId);
      if (!hasApplicationManagePermission(interaction, guildData)) {
        return interaction.reply({
          content: 'You need an Application Manager Role or Administrator/Manage Server permission to manage application types.',
          flags: MessageFlags.Ephemeral
        });
      }
    }
    if (interaction.customId.startsWith('application:create_type:')) {
      const page = Number(interaction.customId.split(':')[2]);
      const title = interaction.fields.getTextInputValue('application_name').trim();
      if (!title) {
        return interaction.reply({ content: 'Application type name cannot be empty.', flags: MessageFlags.Ephemeral });
      }
      const { data, guildData } = getApplication(interaction.guildId);
      const applicationId = randomUUID();
      guildData.applications[applicationId] = applicationManager.createApplication(title);
      guildData.selectedApplicationId = applicationId;
      applicationManager.save(data);
      const lastPage = Math.floor((Object.keys(guildData.applications).length - 1) / APPLICATIONS_PER_PAGE);
      return interaction.update(buildManageDashboard(interaction.guild, {
        applicationId,
        page: Math.max(page, lastPage),
        notice: `Created application type **${title}**.`
      }));
    }
    if (interaction.customId.startsWith('application:form')) {
      const [, , rawApplicationId, rawPage] = interaction.customId.split(':');
      const applicationId = rawApplicationId || applicationManager.DEFAULT_APPLICATION_ID;
      const page = Number(rawPage);
      const { data, application } = getApplication(interaction.guildId, applicationId);
      if (!application) {
        return interaction.reply({ content: 'That application type no longer exists.', flags: MessageFlags.Ephemeral });
      }
      const title = interaction.fields.getTextInputValue('form_title').trim();
      const description = interaction.fields.getTextInputValue('form_description').trim();
      if (!title) {
        return interaction.reply({ content: 'The application title cannot be empty.', flags: MessageFlags.Ephemeral });
      }
      application.form.title = title;
      application.form.description = description;
      applicationManager.save(data);
      return interaction.update(buildManageDashboard(interaction.guild, {
        applicationId,
        page,
        notice: 'Application form details saved.'
      }));
    }
    if (interaction.customId.startsWith('application:question_add')) {
      const [, , rawApplicationId, rawPage] = interaction.customId.split(':');
      const applicationId = rawApplicationId || applicationManager.DEFAULT_APPLICATION_ID;
      const page = Number(rawPage);
      const { data, application } = getApplication(interaction.guildId, applicationId);
      if (!application) {
        return interaction.reply({ content: 'That application type no longer exists.', flags: MessageFlags.Ephemeral });
      }
      const question = interaction.fields.getTextInputValue('question').trim();
      if (!question) {
        return interaction.reply({ content: 'Question text cannot be empty.', flags: MessageFlags.Ephemeral });
      }
      if (application.form.questions.length >= 5) {
        return interaction.reply({ content: 'This application already has the maximum of five questions.', flags: MessageFlags.Ephemeral });
      }
      const answerTypeField = interaction.fields.getField?.('answer_type');
      const answerType = answerTypeField?.value === 'yesno' ? 'yesno' : 'text';
      application.form.questions.push({ text: question, type: answerType });
      applicationManager.save(data);
      return interaction.update(buildManageDashboard(interaction.guild, {
        applicationId,
        page,
        notice: `Added question ${application.form.questions.length} (${answerType === 'yesno' ? 'Yes/No' : 'Text'}): **${question}**`
      }));
    }
    if (interaction.customId.startsWith('application:question_edit:')) {
      const [, , rawApplicationId, rawPage, rawIndex] = interaction.customId.split(':');
      const applicationId = rawApplicationId || applicationManager.DEFAULT_APPLICATION_ID;
      const page = Number(rawPage);
      const index = Number(rawIndex);
      const { data, application } = getApplication(interaction.guildId, applicationId);
      if (!application || !Number.isInteger(index) || index < 0 || index >= application.form.questions.length) {
        return interaction.reply({ content: 'That question is no longer available.', flags: MessageFlags.Ephemeral });
      }
      const question = interaction.fields.getTextInputValue('question').trim();
      if (!question) {
        return interaction.reply({ content: 'Question text cannot be empty.', flags: MessageFlags.Ephemeral });
      }
      const answerTypeField = interaction.fields.getField?.('answer_type');
      const answerType = answerTypeField?.value === 'yesno' ? 'yesno' : 'text';
      application.form.questions[index] = { text: question, type: answerType };
      applicationManager.save(data);
      return interaction.update(buildManageDashboard(interaction.guild, {
        applicationId,
        page,
        notice: `Updated question ${index + 1} (${answerType === 'yesno' ? 'Yes/No' : 'Text'}): **${question}**`
      }));
    }
    if (interaction.customId.startsWith('application:submit:')) {
      const [, , applicationIdOrSubmissionId, submissionId] = interaction.customId.split(':');
      const applicationId = submissionId
        ? applicationIdOrSubmissionId
        : applicationManager.DEFAULT_APPLICATION_ID;
      return handleSubmission(interaction, applicationId, submissionId || applicationIdOrSubmissionId);
    }
    if (interaction.customId.startsWith('application:decision:')) {
      const [, , status, submissionId] = interaction.customId.split(':');
      return handleDecision(interaction, status, submissionId);
    }
    if (interaction.customId.startsWith('application:thread_reply_modal:')) {
      const submissionId = interaction.customId.split(':')[2];
      const context = await getAuthorizedThreadSubmission(interaction, submissionId, true);
      if (!context) return;
      const { data, submission } = context;
      if (!submission.threadId || submission.threadDeletedAt || submission.threadClosedAt) {
        return interaction.reply({ content: 'This application thread is no longer open.', flags: MessageFlags.Ephemeral });
      }
      const message = interaction.fields.getTextInputValue('message').trim();
      if (!message) {
        return interaction.reply({ content: 'Message cannot be empty.', flags: MessageFlags.Ephemeral });
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      try {
        const thread = await interaction.guild.channels.fetch(submission.threadId);
        if (!thread?.isThread()) throw new Error('The saved application thread could not be found.');
        if (thread.archived) await thread.setArchived(false);
        await thread.send({ content: message, allowedMentions: { parse: [] } });
        submission.staffReplies = submission.staffReplies || [];
        submission.staffReplies.push({
          userId: interaction.user.id,
          message,
          at: Date.now()
        });
        submission.lastActivityAt = Date.now();
        submission.inactivityWarningSentAt = null;
        applicationManager.save(data);
        await updateReviewMessage(interaction.guild, submission);
        return interaction.editReply('Reply sent to the private application thread.');
      } catch (error) {
        return interaction.editReply(`Could not send reply: ${error.message}`);
      }
    }
  },
  buildManageDashboard,
  buildConfigDashboard,
  buildReviewComponents,
  buildApplicationsWorkbook,
  handleThreadMessage,
  startInactivityMonitor,
  checkInactiveThreads,
  hasApplicationManagePermission,
  hasApplicationConfigPermission,
  canReviewApplications
};
