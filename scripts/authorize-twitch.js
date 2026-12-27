const crypto = require('crypto');
const http = require('http');
const axios = require('axios');
const configLoader = require('../modules/configLoader');

const roles = {
  broadcaster: {
    userIdKey: 'twitch_channel_id',
    scopes: [
      'channel:edit:commercial',
      'channel:read:subscriptions',
      'channel:bot',
      'channel:manage:clips',
      'moderator:manage:shoutouts',
      'moderator:read:followers'
    ],
    tokenEnvironment: {
      access: 'TWITCH_BROADCASTER_OAUTH_TOKEN',
      refresh: 'TWITCH_BROADCASTER_REFRESH_TOKEN'
    }
  },
  bot: {
    userIdKey: 'twitch_bot_id',
    scopes: ['user:write:chat', 'user:bot']
  }
};

function getCallbackUrl(config) {
  let callbackUrl;
  try {
    callbackUrl = new URL(config.twitch_oauth_redirect_uri);
  } catch {
    throw new Error('Set twitch_oauth_redirect_uri to a valid localhost URL in config/twitch.json.');
  }

  if (
    callbackUrl.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(callbackUrl.hostname) ||
    !callbackUrl.port ||
    callbackUrl.username ||
    callbackUrl.password ||
    callbackUrl.search ||
    callbackUrl.hash
  ) {
    throw new Error('The Twitch authorization callback must be an http localhost URL without query or fragment.');
  }

  return callbackUrl;
}

function sendPage(response, statusCode, message) {
  response.writeHead(statusCode, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(message);
}

async function authorize(roleName) {
  const config = configLoader.twitch;
  const role = roles[roleName];
  if (!role) {
    throw new Error('Choose an account role: broadcaster or bot.');
  }
  if (!config.twitch_client_id || !config.twitch_client_secret) {
    throw new Error('Set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET in .env first.');
  }

  const expectedUserId = String(config[role.userIdKey] || '');
  if (!expectedUserId) {
    throw new Error(`Set ${role.userIdKey} in config/twitch.json first.`);
  }
  const callbackUrl = getCallbackUrl(config);
  const state = crypto.randomBytes(24).toString('hex');
  const authorizeUrl = new URL('https://id.twitch.tv/oauth2/authorize');
  authorizeUrl.searchParams.set('client_id', config.twitch_client_id);
  authorizeUrl.searchParams.set('redirect_uri', callbackUrl.toString());
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('scope', role.scopes.join(' '));
  authorizeUrl.searchParams.set('state', state);

  let settle;
  let timeout;
  let settled = false;
  let callbackInProgress = false;
  const result = new Promise((resolve, reject) => {
    settle = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (server.listening) server.close();
      if (error) reject(error);
      else resolve(value);
    };

    server.on('error', error => settle(error));
    server.on('request', async (request, response) => {
      const requestUrl = new URL(request.url, callbackUrl.origin);
      if (request.method !== 'GET' || requestUrl.pathname !== callbackUrl.pathname) {
        sendPage(response, 404, 'Not found.');
        return;
      }
      if (requestUrl.searchParams.get('state') !== state) {
        sendPage(response, 400, 'Authorization state did not match. Close this page and try again.');
        return;
      }
      if (callbackInProgress) {
        sendPage(response, 409, 'Authorization is already being processed.');
        return;
      }
      callbackInProgress = true;

      const oauthError = requestUrl.searchParams.get('error');
      if (oauthError) {
        sendPage(response, 400, 'Twitch authorization was not completed. You can close this page.');
        settle(new Error(`Twitch authorization failed: ${oauthError}`));
        return;
      }

      const code = requestUrl.searchParams.get('code');
      if (!code) {
        sendPage(response, 400, 'Twitch did not return an authorization code.');
        settle(new Error('Twitch did not return an authorization code.'));
        return;
      }

      try {
        const tokenResponse = await axios.post(
          config.twitch_token_endpoint || 'https://id.twitch.tv/oauth2/token',
          null,
          {
            params: {
              client_id: config.twitch_client_id,
              client_secret: config.twitch_client_secret,
              code,
              grant_type: 'authorization_code',
              redirect_uri: callbackUrl.toString()
            },
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
          }
        );
        const accessToken = tokenResponse.data?.access_token;
        const refreshToken = tokenResponse.data?.refresh_token;
        if (!accessToken) throw new Error('Twitch did not return an access token.');

        const validationResponse = await axios.get('https://id.twitch.tv/oauth2/validate', {
          headers: { Authorization: `OAuth ${accessToken}` }
        });
        const validated = validationResponse.data;
        const signedInUserId = String(validated?.user_id || '');
        if (signedInUserId !== expectedUserId) {
          throw new Error(
            `Signed in as ${validated?.login || 'unknown'} (${signedInUserId || 'unknown'}), ` +
            `but ${role.userIdKey} is configured as ${expectedUserId}. Sign in to the configured account ` +
            `or update ${role.userIdKey} in config/twitch.json.`
          );
        }

        const grantedScopes = new Set(validated.scopes || []);
        const missingScopes = role.scopes.filter(scope => !grantedScopes.has(scope));
        if (missingScopes.length) {
          throw new Error(`Twitch did not grant these required scopes: ${missingScopes.join(', ')}.`);
        }

        if (role.tokenEnvironment) {
          if (!refreshToken) throw new Error('Twitch did not return a refresh token.');
          const saved = configLoader.persistEnvironmentVariables({
            [role.tokenEnvironment.access]: accessToken,
            [role.tokenEnvironment.refresh]: refreshToken
          });
          if (!saved) {
            throw new Error('Could not update broadcaster tokens in .env. Ensure both variables are defined there and not overridden by the process environment.');
          }
        }

        const resultMessage = role.tokenEnvironment
          ? `Broadcaster authorization succeeded for ${validated.login}. Tokens were saved to .env.`
          : `Bot account authorization succeeded for ${validated.login}. The app's bot chat permissions are now granted; existing .env tokens were left unchanged.`;
        sendPage(response, 200, `${resultMessage} You can close this page.`);
        settle(null, resultMessage);
      } catch (error) {
        sendPage(response, 500, 'Twitch authorization could not be completed. Check the terminal for details.');
        settle(error);
      }
    });

    timeout = setTimeout(() => {
      settle(new Error('Authorization timed out after ten minutes.'));
    }, 10 * 60 * 1000);
    timeout.unref();
    server.listen(Number(callbackUrl.port), callbackUrl.hostname, () => {
      console.log(`Authorize the ${roleName} account by opening this URL:\n${authorizeUrl.toString()}`);
    });
  });

  const resultMessage = await result;
  console.log(resultMessage);
}

const server = http.createServer();

authorize(process.argv[2]).catch(error => {
  console.error('[Twitch OAuth]', error.message);
  process.exitCode = 1;
});
