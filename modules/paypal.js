const axios = require('axios');
const fs = require('fs');
const path = require('path');
const soundPlayer = require('../utils/soundPlayer');
const { triggerDonationAlert } = require('../alerts/server');
const configLoader = require('./configLoader');
const alertServerConfig = require('./alertServerConfig');
const branding = configLoader.load('branding');

const PAYPAL_POLL_INTERVAL_MS = 5 * 60 * 1000;
const PAYPAL_OFFLINE_POLL_INTERVAL_MS = 24 * 60 * 60 * 1000;
const PAYPAL_REPORTING_LOOKBACK_MS = 6 * 60 * 60 * 1000;
const DISCORD_NOTIFICATION_RETRY_DELAYS_MS = [1000, 2000, 4000, 8000];

class PayPalMonitor {
    constructor(twitchBot) {
        // Load PayPal config from separate file
        this.config = configLoader.load('paypal');
        this.twitchBot = twitchBot;
        this.lastCheck = null;
        this.transactionsFile = path.join(__dirname, '..', 'data', 'paypal_transactions.json');
        this.transactions = this.loadTransactions();
        this.isStreaming = false;
        this.streamStartTime = null;
        this.interval = null;
        this.pollIntervalMs = null;
        this.checkPromise = null;
        this.accessToken = null;
        this.accessTokenExpiry = 0;
        this.accessTokenRequest = null;
        this.pollingConfigurationWarningLogged = false;
        this.lastCheckAt = null;
        this.lastSuccessfulCheckAt = null;
        this.lastCheckError = null;
        this.lastTransactionsReturned = 0;
        
        // Create data directory if it doesn't exist
        if (!fs.existsSync(path.dirname(this.transactionsFile))) {
            fs.mkdirSync(path.dirname(this.transactionsFile), { recursive: true });
        }
    }

    loadTransactions() {
        try {
            if (fs.existsSync(this.transactionsFile)) {
                return JSON.parse(fs.readFileSync(this.transactionsFile, 'utf8'));
            }
        } catch (error) {
            console.error('Error loading PayPal transactions:', error);
        }
        return [];
    }

    saveTransactions() {
        try {
            fs.writeFileSync(this.transactionsFile, JSON.stringify(this.transactions, null, 2), 'utf8');
            return true;
        } catch (error) {
            console.error('Error saving PayPal transactions:', error);
            return false;
        }
    }

    async getAccessToken() {
        if (!this.config.clientId || !this.config.secret) {
            console.error('PayPal client ID or secret is missing in config');
            return null;
        }

        if (this.accessToken && Date.now() < this.accessTokenExpiry - 60_000) {
            return this.accessToken;
        }

        if (!this.accessTokenRequest) {
            const isSandbox = this.config.sandbox === true || this.config.sandbox === 'true';
            const baseUrl = isSandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';
            const auth = Buffer.from(`${this.config.clientId}:${this.config.secret}`).toString('base64');
            this.accessTokenRequest = axios.post(
                `${baseUrl}/v1/oauth2/token`,
                'grant_type=client_credentials',
                {
                    headers: {
                        'Authorization': `Basic ${auth}`,
                        'Content-Type': 'application/x-www-form-urlencoded',
                        'Accept': 'application/json',
                        'Accept-Language': 'en_US'
                    },
                    timeout: 10_000
                }
            ).then((response) => {
                if (!response.data?.access_token) {
                    throw new Error('PayPal did not return an access token.');
                }
                this.accessToken = response.data.access_token;
                this.accessTokenExpiry = Date.now() + Number(response.data.expires_in || 3600) * 1000;
                return this.accessToken;
            }).catch((error) => {
                console.error('Error getting PayPal access token:', error.response?.data || error.message);
                return null;
            }).finally(() => {
                this.accessTokenRequest = null;
            });
        }

        return this.accessTokenRequest;
    }

    async checkForNewTransactions() {
        if (this.checkPromise) return this.checkPromise;

        const checkPromise = this.performTransactionCheck();
        this.checkPromise = checkPromise;
        try {
            return await checkPromise;
        } finally {
            if (this.checkPromise === checkPromise) {
                this.checkPromise = null;
            }
        }
    }

    async performTransactionCheck() {
        this.lastCheckAt = new Date().toISOString();
        const accessToken = await this.getAccessToken();
        if (!accessToken) {
            this.lastCheckError = 'Unable to get PayPal access token.';
            console.error('Failed to get PayPal access token');
            return { success: false, error: this.lastCheckError };
        }

        try {
            const now = new Date();
            const reportEndDate = now;
            const threeDaysAgo = new Date(now.getTime() - (3 * 24 * 60 * 60 * 1000));
            const lookbackStart = this.lastCheck
                ? new Date(this.lastCheck.getTime() - PAYPAL_REPORTING_LOOKBACK_MS)
                : threeDaysAgo;
            let startDate = new Date(lookbackStart.getTime());
            if (startDate > reportEndDate) {
                startDate = new Date(reportEndDate);
            }

            // Limit each transaction search to the reporting API's recent window.
            if (startDate < threeDaysAgo) {
                startDate = threeDaysAgo;
            }

            // Add a small buffer to avoid missing transactions
            startDate = new Date(Math.max(startDate.getTime() - 5 * 60 * 1000, threeDaysAgo.getTime()));

            // Use sandbox if sandbox flag is set in config
            const isSandbox = this.config.sandbox || false;
            const baseUrl = isSandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';

            const response = await axios.get(
                `${baseUrl}/v1/reporting/transactions`,
                {
                    headers: {
                        'Authorization': `Bearer ${accessToken}`,
                        'Content-Type': 'application/json',
                        'Accept': 'application/json',
                        'Accept-Language': 'en_US'
                    },
                    params: {
                        start_date: startDate.toISOString(),
                        end_date: reportEndDate.toISOString(),
                        fields: 'transaction_info,payer_info',
                        page_size: 10,
                        transaction_status: 'S'
                    }
                }
            );

            const responseData = response.data;
            const newTransactions = responseData.transaction_details || [];
            const newDonations = [];
            this.lastSuccessfulCheckAt = new Date().toISOString();
            this.lastCheckError = null;
            this.lastTransactionsReturned = newTransactions.length;

            for (const tx of newTransactions) {
                try {
                    const txInfo = tx.transaction_info || {};
                    const payerInfo = tx.payer_info || {};
                    const txId = txInfo.transaction_id;

                    if (!txId) {
                        continue;
                    }

                    if (this.transactions.includes(txId)) {
                        continue;
                    }

                    // Skip outgoing payments if donorEmail is configured
                    // Outgoing payments have the bot/user as the payer, so their email
                    // will match the donorEmail config. Incoming donations have a different payer.
                    const donorEmail = this.config.donorEmail;
                    if (donorEmail && payerInfo.payer_email && payerInfo.payer_email === donorEmail) {
                        // This is an outgoing payment from the donor (bot paying a bill),
                        // skip it - not a donation
                        continue;
                    }

                    const amount = txInfo.transaction_amount?.value;
                    const currency = txInfo.transaction_amount?.currency_code || 'USD';
                    const name = payerInfo.payer_name?.given_name ||
                               payerInfo.email_address?.split('@')[0] ||
                               'Anonymous';

                    if (amount && parseFloat(amount) > 0) {
                        newDonations.push({
                            id: txId,
                            amount: parseFloat(amount),
                            currency,
                            name,
                            message: 'Thank you for your support!',
                            timestamp: txInfo.transaction_initiation_date || new Date().toISOString()
                        });

                    }
                } catch (txError) {
                    console.error('Error processing transaction:', txError);
                }
            }

            let shouldAdvanceLastCheck = true;
            let notificationsPending = false;
            if (newDonations.length > 0) {
                console.info(`[PayPal] Found ${newDonations.length} new donation(s) in ${newTransactions.length} transaction record(s).`);

                for (const donation of newDonations) {
                    try {
                        const announced = await this.announceDonation(donation);
                        if (!announced) {
                            shouldAdvanceLastCheck = false;
                            notificationsPending = true;
                            continue;
                        }

                        this.transactions.push(donation.id);
                        if (!this.saveTransactions()) {
                            this.transactions.pop();
                            shouldAdvanceLastCheck = false;
                            notificationsPending = true;
                        }
                    } catch (announceError) {
                        console.error('Error announcing donation:', announceError);
                        shouldAdvanceLastCheck = false;
                        notificationsPending = true;
                    }
                }
            } else {
            }

            if (shouldAdvanceLastCheck) {
                this.lastCheck = reportEndDate;
            }

            return {
                success: true,
                donationsFound: newDonations.length,
                notificationsPending
            };
        } catch (error) {
            this.lastCheckError = error.response?.data?.message || error.message;
            console.error('Error checking PayPal transactions:', error.response?.data || error.message);
            return { success: false, error: this.lastCheckError };
        }
    }

    getStatus() {
        return {
            credentialsConfigured: Boolean(this.config.clientId && this.config.secret),
            webhookConfigured: Boolean(this.config.webhookId),
            isStreaming: this.isStreaming,
            pollingActive: Boolean(this.interval),
            pollingIntervalMs: this.pollIntervalMs,
            checking: Boolean(this.checkPromise),
            lastCheckAt: this.lastCheckAt,
            lastSuccessfulCheckAt: this.lastSuccessfulCheckAt,
            lastTransactionsReturned: this.lastTransactionsReturned,
            lastCheckError: this.lastCheckError
        };
    }

    async handleWebhookEvent(event) {
        if (!event || typeof event !== 'object' || Array.isArray(event)) {
            throw new Error('PayPal webhook event must be an object.');
        }

        if (!['PAYMENT.CAPTURE.COMPLETED', 'PAYMENT.SALE.COMPLETED'].includes(event.event_type)) {
            return { ignored: true };
        }

        if (typeof event.id !== 'string' || !event.id || !event.resource || typeof event.resource !== 'object') {
            throw new Error('PayPal webhook event is missing its ID or resource.');
        }

        const eventKey = `paypal-webhook:${event.id}`;
        if (this.transactions.includes(eventKey)) {
            return { duplicate: true };
        }

        const resource = event.resource;
        const transactionId = typeof resource.id === 'string' ? resource.id : '';
        if (transactionId && this.transactions.includes(transactionId)) {
            this.transactions.push(eventKey);
            if (!this.saveTransactions()) {
                this.transactions.pop();
                throw new Error('Could not persist PayPal webhook deduplication state.');
            }
            return { duplicate: true };
        }

        const amountInfo = resource.amount || {};
        const amount = Number(amountInfo.value ?? amountInfo.total);
        if (!Number.isFinite(amount) || amount <= 0) {
            throw new Error(`PayPal ${event.event_type} event did not contain a valid positive amount.`);
        }

        const payer = resource.payer || {};
        const payerInfo = resource.payer_info || {};

        // Skip outgoing payments if donorEmail is configured
        const donorEmail = this.config.donorEmail;
        if (donorEmail && payerInfo.payer_email && payerInfo.payer_email === donorEmail) {
            // This is an outgoing payment from the donor (bot paying a bill),
            // skip it - not a donation
            return { ignored: true };
        }

        const payerName = payer.name?.given_name
            || payerInfo.payer_name?.given_name
            || payerInfo.payer_name?.first_name
            || payer.email_address?.split('@')[0]
            || payerInfo.email_address?.split('@')[0];
        const donation = {
            id: transactionId || event.id,
            amount,
            currency: amountInfo.currency_code || amountInfo.currency || 'USD',
            name: typeof payerName === 'string' && payerName.trim() ? payerName.trim() : 'Anonymous',
            message: 'Thank you for your support!',
            timestamp: event.create_time || resource.create_time || new Date().toISOString()
        };

        const keysToAdd = [eventKey];
        if (transactionId && !this.transactions.includes(transactionId)) {
            keysToAdd.push(transactionId);
        }
        this.transactions.push(...keysToAdd);
        if (!this.saveTransactions()) {
            this.transactions = this.transactions.filter(id => !keysToAdd.includes(id));
            throw new Error('Could not persist PayPal webhook deduplication state.');
        }

        const announced = await this.announceDonation(donation);
        if (!announced) {
            this.transactions = this.transactions.filter(id => !keysToAdd.includes(id));
            if (!this.saveTransactions()) {
                throw new Error('Could not persist PayPal webhook retry state.');
            }
            throw new Error('Could not deliver PayPal donation notification; the webhook can be retried.');
        }
        return { processed: true };
    }

    async announceDonation(donation) {
        if (!donation || typeof donation !== 'object') {
            console.error('Invalid donation object:', donation);
            return false;
        }

        let discordNotified = false;
        try {
            const donationData = {
                name: donation.name || 'Anonymous',
                amount: donation.amount || '0.00',
                currency: donation.currency || 'USD',
                message: donation.message || 'Thank you for your support!'
            };

            if (this.isStreaming) {
                let alertForwarded = false;
                try {
                    const alertServerUrl = alertServerConfig.baseUrl;
                    const response = await axios.post(`${alertServerUrl}/api/donation`, donationData, { timeout: 5000 });
                    alertForwarded = true;
                    const clientsNotified = Number(response.data?.clientsNotified) || 0;
                    if (clientsNotified === 0) {
                        console.warn('[PayPal] Donation reached the alert server, but no stream overlay clients were connected.');
                    } else {
                        console.info(`[PayPal] Donation alert sent to ${clientsNotified} stream overlay client(s).`);
                    }
                } catch (error) {
                    console.error('Error forwarding donation to alert server:', error.response?.data?.error || error.message);
                }

                if (!alertForwarded && typeof triggerDonationAlert === 'function') {
                    try {
                        triggerDonationAlert(donationData);
                    } catch (error) {
                        console.error('Error triggering visual alert:', error);
                    }
                }
            }

            if (this.isStreaming && this.twitchBot && this.twitchBot.client) {
                try {
                    let channels = [];

                    if (Array.isArray(this.config.channels) && this.config.channels.length > 0) {
                        channels = this.config.channels;
                    } else if (Array.isArray(this.twitchBot.client.channels) && this.twitchBot.client.channels.length > 0) {
                        channels = this.twitchBot.client.channels;
                    } else if (this.twitchBot.config && Array.isArray(this.twitchBot.config.twitch_channel)) {
                        channels = this.twitchBot.config.twitch_channel.map(ch => ch.startsWith('#') ? ch : `#${ch}`);
                    }

                    if (channels.length > 0) {
                        const message = this.config.message
                            ? this.config.message
                                .replace(/{name}/g, 'Anonymous')
                                .replace(/{amount}/g, donationData.amount)
                                .replace(/{currency}/g, donationData.currency)
                            : `🎉 Thank you for the ${donationData.amount} ${donationData.currency} donation!`;

                        try {
                            await this.twitchBot.say(channels[0], message);
                        } catch (error) {
                            console.error('Error sending source-only PayPal message to Twitch:', error.message);
                        }
                    }
                } catch (error) {
                    console.error('Error sending donation message to Twitch:', error);
                }
            }

            // Notify Discord of the donation (generic message, no personal info or amount)
            try {
                const discordBotPort = process.env.DISCORD_BOT_PORT || 3004;
                const discordBotUrl = `http://127.0.0.1:${discordBotPort}`;
                let response;
                for (let attempt = 0; ; attempt++) {
                    try {
                        response = await axios.post(`${discordBotUrl}/api/paypal-donation`, donationData, { timeout: 65_000 });
                        break;
                    } catch (error) {
                        const retryDelay = DISCORD_NOTIFICATION_RETRY_DELAYS_MS[attempt];
                        if (error.code !== 'ECONNREFUSED' || retryDelay === undefined) {
                            throw error;
                        }
                        await new Promise(resolve => setTimeout(resolve, retryDelay));
                    }
                }
                const guildsNotified = Number(response.data?.guildsNotified) || 0;
                if (!response.data?.success || guildsNotified === 0) {
                    throw new Error(response.data?.error || 'No Discord donation channels were notified.');
                }
                discordNotified = true;
                console.info(`[PayPal] Discord donation message sent to ${guildsNotified} server(s).`);
            } catch (error) {
                console.error('Error notifying Discord of PayPal donation:', error.response?.data?.error || error.message);
            }

            if (this.isStreaming && branding.donationSound) {
                try {
                    const donationSoundPath = path.resolve(__dirname, '..', branding.donationSound);
                    if (!fs.existsSync(donationSoundPath)) {
                        throw new Error(`Configured donation sound does not exist: ${donationSoundPath}`);
                    }
                    soundPlayer.playSound(donationSoundPath);
                } catch (error) {
                    console.error('Error playing donation sound:', error);
                }
            }
        } catch (error) {
            console.error('Error in announceDonation:', error);
        }

        return discordNotified;
    }

    setStreamingStatus(isStreaming) {
        const wasStreaming = this.isStreaming;
        this.isStreaming = Boolean(isStreaming);

        if (!this.config.clientId || !this.config.secret) {
            if (!this.pollingConfigurationWarningLogged) {
                console.error('[PayPal] Transaction polling is unavailable because client credentials are not configured.');
                this.pollingConfigurationWarningLogged = true;
            }
            return;
        }

        if (!this.interval || wasStreaming !== this.isStreaming) {
            if (this.interval) clearInterval(this.interval);
            this.pollIntervalMs = this.isStreaming
                ? PAYPAL_POLL_INTERVAL_MS
                : PAYPAL_OFFLINE_POLL_INTERVAL_MS;
            const intervalDescription = this.isStreaming ? 'five minutes' : '24 hours';
            console.info(`[PayPal] ${this.interval ? 'Changing' : 'Starting'} transaction polling every ${intervalDescription} with a six-hour reporting lookback.`);
            this.interval = setInterval(() => {
                this.checkForNewTransactions().catch(error => {
                    console.error('Scheduled PayPal transaction check failed:', error);
                });
            }, this.pollIntervalMs);
            this.checkForNewTransactions().catch(error => {
                console.error('PayPal transaction check failed:', error);
            });
        }

        if (this.isStreaming && !wasStreaming) {
            console.info('[PayPal] Twitch is live; stream alerts are enabled.');
            this.streamStartTime = new Date();
        } else if (!this.isStreaming && wasStreaming) {
            console.info('[PayPal] Twitch is offline; continuing transaction checks once per day.');
            this.streamStartTime = null;
        }
    }

    stop() {
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
            this.pollIntervalMs = null;
        }
    }
}

module.exports = PayPalMonitor;