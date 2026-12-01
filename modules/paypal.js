const axios = require('axios');
const fs = require('fs');
const path = require('path');
const soundPlayer = require('../utils/soundPlayer');
const { triggerDonationAlert } = require('../alerts/server');
const configLoader = require('./configLoader');
const alertServerConfig = require('./alertServerConfig');
const branding = configLoader.load('branding');

const PAYPAL_REPORTING_DELAY_MS = 5 * 60 * 1000; // 5 minutes - allows near real-time donation alerts while live

class PayPalMonitor {
    constructor(twitchBot) {
        // Load PayPal config from separate file
        this.config = configLoader.load('paypal');
        this.twitchBot = twitchBot;
        this.lastCheck = new Date();
        this.transactionsFile = path.join(__dirname, '..', 'data', 'paypal_transactions.json');
        this.transactions = this.loadTransactions();
        this.isStreaming = false;
        this.streamStartTime = null;
        this.interval = null; // Will be set when streaming starts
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
        } catch (error) {
            console.error('Error saving PayPal transactions:', error);
        }
    }

    async getAccessToken() {
        try {
            if (!this.config.clientId || !this.config.secret) {
                console.error('PayPal client ID or secret is missing in config');
                return null;
            }

            // Use sandbox if sandbox flag is set in config
            const isSandbox = this.config.sandbox || false;
            const baseUrl = isSandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';
            
            const auth = Buffer.from(`${this.config.clientId}:${this.config.secret}`).toString('base64');
            const response = await axios.post(
                `${baseUrl}/v1/oauth2/token`,
                'grant_type=client_credentials',
                {
                    headers: {
                        'Authorization': `Basic ${auth}`,
                        'Content-Type': 'application/x-www-form-urlencoded',
                        'Accept': 'application/json',
                        'Accept-Language': 'en_US'
                    }
                }
            );
            
            if (response.data && response.data.access_token) {
                return response.data.access_token;
            } else {
                console.error('Invalid response from PayPal auth endpoint:', response.data);
                return null;
            }
        } catch (error) {
            console.error('Error getting PayPal access token:', error.response?.data || error.message);
            return null;
        }
    }

    async checkForNewTransactions() {
        if (!this.isStreaming) {
            return;
        }

        this.lastCheckAt = new Date().toISOString();
        const accessToken = await this.getAccessToken();
        if (!accessToken) {
            this.lastCheckError = 'Unable to get PayPal access token.';
            console.error('Failed to get PayPal access token');
            return;
        }

        try {
            const now = new Date();
            const reportEndDate = new Date(now.getTime() - PAYPAL_REPORTING_DELAY_MS);
            let startDate = new Date((this.lastCheck || this.streamStartTime || reportEndDate).getTime());
            if (startDate > reportEndDate) {
                startDate = new Date(reportEndDate);
            }

            // If lastCheck is too far in the past (more than 3 days), limit it to 3 days ago
            const threeDaysAgo = new Date(now.getTime() - (3 * 24 * 60 * 60 * 1000));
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

                        this.transactions.push(txId);
                    }
                } catch (txError) {
                    console.error('Error processing transaction:', txError);
                }
            }

            if (newDonations.length > 0) {
                console.info(`[PayPal] Found ${newDonations.length} new donation(s) in ${newTransactions.length} transaction record(s).`);
                this.saveTransactions();

                for (const donation of newDonations) {
                    try {
                        await this.announceDonation(donation);
                    } catch (announceError) {
                        console.error('Error announcing donation:', announceError);
                    }
                }
            } else {
                console.info(`[PayPal] Check succeeded: ${newTransactions.length} transaction record(s), no new donations.`);
            }

            this.lastCheck = reportEndDate;

        } catch (error) {
            this.lastCheckError = error.response?.data?.message || error.message;
            console.error('Error checking PayPal transactions:', error.response?.data || error.message);
        }
    }

    getStatus() {
        return {
            credentialsConfigured: Boolean(this.config.clientId && this.config.secret),
            isStreaming: this.isStreaming,
            pollingActive: Boolean(this.interval),
            lastCheckAt: this.lastCheckAt,
            lastSuccessfulCheckAt: this.lastSuccessfulCheckAt,
            lastTransactionsReturned: this.lastTransactionsReturned,
            lastCheckError: this.lastCheckError
        };
    }

    async announceDonation(donation) {
        if (!donation || typeof donation !== 'object') {
            console.error('Invalid donation object:', donation);
            return;
        }

        try {
            const donationData = {
                name: donation.name || 'Anonymous',
                amount: donation.amount || '0.00',
                currency: donation.currency || 'USD',
                message: donation.message || 'Thank you for your support!'
            };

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

            if (this.twitchBot && this.twitchBot.client) {
                try {
                    let channels = [];

                    if (Array.isArray(this.config.channels) && this.config.channels.length > 0) {
                        channels = this.config.channels;
                    } else if (Array.isArray(this.twitchBot.client.channels) && this.twitchBot.client.channels.length > 0) {
                        channels = this.twitchBot.client.channels;
                    } else if (this.twitchBot.config && Array.isArray(this.twitchBot.config.twitch_channel)) {
                        channels = this.twitchBot.config.twitch_channel.map(ch => ch.startsWith('#') ? ch : `#${ch}`);
                    } else {
                        return;
                    }

                    const message = this.config.message
                        ? this.config.message
                            .replace(/{name}/g, donationData.name)
                            .replace(/{amount}/g, donationData.amount)
                            .replace(/{currency}/g, donationData.currency)
                        : `🎉 Thank you ${donationData.name} for the ${donationData.amount} ${donationData.currency} donation!`;

                    try {
                        await this.twitchBot.say(channels[0], message);
                    } catch (error) {
                        console.error('Error sending source-only PayPal message to Twitch:', error.message);
                    }
                } catch (error) {
                    console.error('Error sending donation message to Twitch:', error);
                }
            }

            // Notify Discord of the donation (generic message, no personal info or amount)
            try {
                const discordBotPort = process.env.DISCORD_BOT_PORT || 3004;
                const discordBotUrl = `http://127.0.0.1:${discordBotPort}`;
                const response = await axios.post(`${discordBotUrl}/api/paypal-donation`, donationData, { timeout: 5000 });
                const guildsNotified = Number(response.data?.guildsNotified) || 0;
                if (!response.data?.success || guildsNotified === 0) {
                    throw new Error(response.data?.error || 'No Discord donation channels were notified.');
                }
                console.info(`[PayPal] Discord donation message sent to ${guildsNotified} server(s).`);
            } catch (error) {
                console.error('Error notifying Discord of PayPal donation:', error.response?.data?.error || error.message);
            }

            if (branding.donationSound) {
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
    }

    setStreamingStatus(isStreaming) {
        const wasStreaming = this.isStreaming;
        this.isStreaming = isStreaming;

        if (isStreaming && !wasStreaming) {
            console.info('[PayPal] Starting transaction polling while Twitch is live.');
            this.streamStartTime = new Date();
            this.lastCheck = this.streamStartTime;

            if (!this.interval) {
                this.interval = setInterval(() => this.checkForNewTransactions(), 5 * 60 * 1000);
            }

            this.checkForNewTransactions().catch(error => {
                console.error('Initial PayPal transaction check failed:', error);
            });
        } else if (!isStreaming && wasStreaming) {
            console.info('[PayPal] Stopping transaction polling because Twitch is offline.');
            this.streamStartTime = null;

            if (this.interval) {
                clearInterval(this.interval);
                this.interval = null;
            }
        }
    }

    stop() {
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
        }
    }
}

module.exports = PayPalMonitor;