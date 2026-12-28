const fs = require('fs');
const path = require('path');

const APPLICATIONS_FILE = path.join(__dirname, '..', 'data', 'applications.json');
const DEFAULT_APPLICATION_ID = 'default';

function createApplication(title = 'Server Application') {
  return {
    form: {
      title,
      description: 'Complete the questions below to apply.',
      questions: []
    },
    reviewChannelId: null,
    roles: {
      allowed: [],
      denied: [],
      managers: [],
      approvedAdd: [],
      approvedRemove: [],
      declinedAdd: [],
      declinedRemove: []
    },
    drafts: {},
    submissions: {}
  };
}

function createGuildData() {
  return {
    applications: {
      [DEFAULT_APPLICATION_ID]: createApplication()
    },
    applicationManagerRoles: [],
    applicationReviewerRoles: [],
    selectedApplicationId: DEFAULT_APPLICATION_ID
  };
}

function normalizeApplication(application) {
  if (!application || typeof application !== 'object' || Array.isArray(application)) {
    return createApplication();
  }
  const defaults = createApplication();
  application.form = { ...defaults.form, ...(application.form || {}) };
  application.form.questions = Array.isArray(application.form.questions) ? application.form.questions : [];
  application.roles = { ...defaults.roles, ...(application.roles || {}) };
  for (const key of Object.keys(defaults.roles)) {
    if (!Array.isArray(application.roles[key])) application.roles[key] = [];
  }
  if (!application.submissions || typeof application.submissions !== 'object' || Array.isArray(application.submissions)) {
    application.submissions = {};
  }
  if (!application.drafts || typeof application.drafts !== 'object' || Array.isArray(application.drafts)) {
    application.drafts = {};
  }
  if (!Object.prototype.hasOwnProperty.call(application, 'reviewChannelId')) application.reviewChannelId = null;
  return application;
}

function load() {
  if (!fs.existsSync(APPLICATIONS_FILE)) return { guilds: {} };

  const data = JSON.parse(fs.readFileSync(APPLICATIONS_FILE, 'utf8'));
  if (!data || !data.guilds || typeof data.guilds !== 'object' || Array.isArray(data.guilds)) {
    throw new Error('Application data file has an invalid format.');
  }
  return data;
}

function save(data) {
  fs.writeFileSync(APPLICATIONS_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function getGuildData(data, guildId) {
  if (!data.guilds[guildId]) {
    data.guilds[guildId] = createGuildData();
    return data.guilds[guildId];
  }

  let current = data.guilds[guildId];
  if (!current || typeof current !== 'object' || Array.isArray(current)) {
    current = createGuildData();
    data.guilds[guildId] = current;
    return current;
  }
  if (!current.applications || typeof current.applications !== 'object' || Array.isArray(current.applications)) {
    const legacyApplication = createApplication();
    if (current.form || current.roles || current.submissions || current.drafts || current.reviewChannelId) {
      for (const key of ['form', 'roles', 'submissions', 'drafts', 'reviewChannelId']) {
        if (Object.prototype.hasOwnProperty.call(current, key)) legacyApplication[key] = current[key];
      }
    }
    current.applications = { [DEFAULT_APPLICATION_ID]: normalizeApplication(legacyApplication) };
    current.selectedApplicationId = DEFAULT_APPLICATION_ID;
    delete current.form;
    delete current.roles;
    delete current.submissions;
    delete current.drafts;
    delete current.reviewChannelId;
  }

  if (Object.keys(current.applications).length === 0) {
    current.applications[DEFAULT_APPLICATION_ID] = createApplication();
  }
  for (const [applicationId, application] of Object.entries(current.applications)) {
    current.applications[applicationId] = normalizeApplication(application);
  }
  if (!Array.isArray(current.applicationManagerRoles)) {
    current.applicationManagerRoles = Array.isArray(current.applicationAdminRoles)
      ? [...current.applicationAdminRoles]
      : [];
  }
  if (!Array.isArray(current.applicationReviewerRoles)) current.applicationReviewerRoles = [];
  delete current.applicationAdminRoles;
  if (!current.applications[current.selectedApplicationId]) {
    current.selectedApplicationId = Object.keys(current.applications)[0];
  }
  return current;
}

module.exports = {
  DEFAULT_APPLICATION_ID,
  createApplication,
  load,
  save,
  getGuildData
};
