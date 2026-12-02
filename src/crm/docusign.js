// DocuSign eSignature REST API v2.1, server side only.
//
// Authentication: OAuth 2.0 JWT Grant ("service integration"), the method
// DocuSign recommends for back-end apps acting as one user.
//   https://developers.docusign.com/platform/auth/jwt/jwt-get-token/
// Signing: embedded (captive) recipient view, created on demand and never
// stored, because DocuSign signing URLs are single-use and expire in minutes.
//   https://developers.docusign.com/docs/esign-rest-api/esign101/concepts/embedding/
// Status: DocuSign Connect webhooks (JSON, SIM) with HMAC signatures.
//   https://developers.docusign.com/platform/webhooks/connect/hmac/
//
// Environment variables (never committed):
//   DOCUSIGN_ENV                demo | production
//   DOCUSIGN_INTEGRATION_KEY    the app's integration key (client id)
//   DOCUSIGN_USER_ID            API user (GUID) the app acts as
//   DOCUSIGN_ACCOUNT_ID         API account id (GUID)
//   DOCUSIGN_PRIVATE_KEY        RSA private key for the integration key (PEM; "\n" escapes allowed, or base64 of the PEM)
//   DOCUSIGN_CONNECT_HMAC_KEY   Connect HMAC secret (one or more, comma-separated, for key rotation)

import crypto from 'node:crypto';

const b64url = (b) => Buffer.from(b).toString('base64url');

export function docusignConfig(env) {
  const production = env.DOCUSIGN_ENV === 'production';
  let key = env.DOCUSIGN_PRIVATE_KEY || '';
  if (key && !key.includes('BEGIN')) {
    try { key = Buffer.from(key, 'base64').toString('utf8'); } catch { /* leave as is */ }
  }
  key = key.replace(/\\n/g, '\n');
  const cfg = {
    environment: production ? 'production' : 'demo',
    oauthHost: production ? 'account.docusign.com' : 'account-d.docusign.com',
    integrationKey: env.DOCUSIGN_INTEGRATION_KEY || '',
    userId: env.DOCUSIGN_USER_ID || '',
    accountId: env.DOCUSIGN_ACCOUNT_ID || '',
    privateKey: key,
    hmacKeys: String(env.DOCUSIGN_CONNECT_HMAC_KEY || '').split(',').map((s) => s.trim()).filter(Boolean),
  };
  cfg.missing = [
    !cfg.integrationKey && 'DOCUSIGN_INTEGRATION_KEY',
    !cfg.userId && 'DOCUSIGN_USER_ID',
    !cfg.accountId && 'DOCUSIGN_ACCOUNT_ID',
    !cfg.privateKey.includes('PRIVATE KEY') && 'DOCUSIGN_PRIVATE_KEY',
    !cfg.hmacKeys.length && 'DOCUSIGN_CONNECT_HMAC_KEY',
  ].filter(Boolean);
  cfg.configured = cfg.missing.length === 0;
  return cfg;
}

/** Verify a Connect message: X-DocuSign-Signature-1..n = base64(HMAC-SHA256(key, raw body)). */
export function verifyConnectSignature(rawBody, headers, keys) {
  if (!keys?.length) return false;
  const sigs = [];
  for (let i = 1; i <= 10; i++) {
    const v = headers.get(`x-docusign-signature-${i}`);
    if (v) sigs.push(v.trim());
  }
  if (!sigs.length) return false;
  return keys.some((k) => {
    const expected = crypto.createHmac('sha256', k).update(rawBody).digest();
    return sigs.some((s) => {
      const got = Buffer.from(s, 'base64');
      return got.length === expected.length && crypto.timingSafeEqual(got, expected);
    });
  });
}

export class DocusignError extends Error {
  constructor(message, { status, code, consentUrl } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.consentUrl = consentUrl;
  }
}

export function createDocusign(env, fetchImpl = globalThis.fetch) {
  const cfg = docusignConfig(env);
  let token = null; // { value, exp }
  let base = null; // https://demo.docusign.net/restapi/v2.1/accounts/{id}

  const consentUrl = (redirect) =>
    `https://${cfg.oauthHost}/oauth/auth?response_type=code&scope=${encodeURIComponent('signature impersonation')}&client_id=${encodeURIComponent(cfg.integrationKey)}&redirect_uri=${encodeURIComponent(redirect)}`;

  async function accessToken() {
    if (!cfg.configured) throw new DocusignError(`DocuSign is not configured. Missing: ${cfg.missing.join(', ')}.`, { code: 'not_configured' });
    if (token && token.exp - 300_000 > Date.now()) return token.value;
    const now = Math.floor(Date.now() / 1000);
    const head = b64url(JSON.stringify({ typ: 'JWT', alg: 'RS256' }));
    const claims = b64url(JSON.stringify({ iss: cfg.integrationKey, sub: cfg.userId, aud: cfg.oauthHost, iat: now, exp: now + 3600, scope: 'signature impersonation' }));
    const sig = crypto.createSign('RSA-SHA256').update(`${head}.${claims}`).sign(cfg.privateKey);
    const assertion = `${head}.${claims}.${b64url(sig)}`;
    const res = await fetchImpl(`https://${cfg.oauthHost}/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (data.error === 'consent_required') {
        throw new DocusignError('DocuSign needs a one-time consent from the API user.', { code: 'consent_required', consentUrl: consentUrl(env.SITE_URL ? `${env.SITE_URL}/admin/` : 'https://curbappealfranklin.com/admin/') });
      }
      throw new DocusignError(`DocuSign sign-in failed: ${data.error_description || data.error || res.status}`, { status: res.status, code: data.error });
    }
    token = { value: data.access_token, exp: Date.now() + (data.expires_in || 3600) * 1000 };
    return token.value;
  }

  async function apiBase() {
    if (base) return base;
    const res = await fetchImpl(`https://${cfg.oauthHost}/oauth/userinfo`, { headers: { authorization: `Bearer ${await accessToken()}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new DocusignError(`DocuSign user info failed (${res.status}).`, { status: res.status });
    const acct = (data.accounts || []).find((a) => a.account_id === cfg.accountId);
    if (!acct) throw new DocusignError('The DocuSign API user does not have access to DOCUSIGN_ACCOUNT_ID.', { code: 'account_mismatch' });
    base = `${acct.base_uri}/restapi/v2.1/accounts/${cfg.accountId}`;
    return base;
  }

  async function call(method, path, { body, raw = false } = {}) {
    const res = await fetchImpl(`${await apiBase()}${path}`, {
      method,
      headers: { authorization: `Bearer ${await accessToken()}`, accept: raw ? 'application/pdf' : 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (raw) {
      if (!res.ok) throw new DocusignError(`DocuSign download failed (${res.status}).`, { status: res.status });
      return new Uint8Array(await res.arrayBuffer());
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new DocusignError(`DocuSign ${method} ${path.split('?')[0]} failed: ${data.message || data.errorCode || res.status}`, { status: res.status, code: data.errorCode });
    return data;
  }

  return {
    config: cfg,
    consentUrl,
    accessToken,

    /**
     * Create and send an envelope holding exactly this PDF, for one embedded
     * signer. Tabs are placed on invisible anchor text drawn into the PDF's
     * signature block (\sn1\ signature, \fn1\ full name, \ti1\ title, \ds1\ date).
     */
    async createEnvelope({ pdf, fileName, subject, signer, clientUserId, customFields, webhookUrl }) {
      const anchor = (s, extra = {}) => ({ anchorString: s, anchorUnits: 'pixels', anchorXOffset: '0', anchorYOffset: '0', anchorIgnoreIfNotPresent: 'false', ...extra });
      const body = {
        emailSubject: subject.slice(0, 100),
        status: 'sent',
        documents: [{ documentBase64: Buffer.from(pdf).toString('base64'), name: fileName, fileExtension: 'pdf', documentId: '1' }],
        recipients: {
          signers: [{
            email: signer.email, name: signer.name, recipientId: '1', routingOrder: '1', clientUserId,
            tabs: {
              signHereTabs: [anchor('\\sn1\\', { anchorYOffset: '-6' })],
              fullNameTabs: [anchor('\\fn1\\', { anchorYOffset: '-4' })],
              textTabs: [anchor('\\ti1\\', { anchorYOffset: '-4', tabLabel: 'signer_title', required: 'true', width: '200', value: signer.title || '' })],
              dateSignedTabs: [anchor('\\ds1\\', { anchorYOffset: '-4' })],
            },
          }],
        },
        customFields: { textCustomFields: Object.entries(customFields).map(([name, value]) => ({ name, value: String(value), show: 'false', required: 'false' })) },
        ...(webhookUrl ? {
          eventNotification: {
            url: webhookUrl,
            requireAcknowledgment: 'true',
            loggingEnabled: 'true',
            deliveryMode: 'SIM',
            includeHMAC: 'true',
            events: ['envelope-sent', 'envelope-delivered', 'envelope-completed', 'envelope-declined', 'envelope-voided', 'recipient-completed'],
            eventData: { version: 'restv2.1', format: 'json', includeData: ['custom_fields', 'recipients'] },
          },
        } : {}),
      };
      return call('POST', '/envelopes', { body });
    },

    /** A fresh, single-use embedded signing URL (valid ~5 minutes). Never store it. */
    async signingUrl({ envelopeId, signer, clientUserId, returnUrl }) {
      const data = await call('POST', `/envelopes/${encodeURIComponent(envelopeId)}/views/recipient`, {
        body: { returnUrl, authenticationMethod: 'email', email: signer.email, userName: signer.name, clientUserId },
      });
      return data.url;
    },

    envelope: (envelopeId) => call('GET', `/envelopes/${encodeURIComponent(envelopeId)}`),
    recipients: (envelopeId) => call('GET', `/envelopes/${encodeURIComponent(envelopeId)}/recipients`),
    customFields: (envelopeId) => call('GET', `/envelopes/${encodeURIComponent(envelopeId)}/custom_fields`),
    combinedPdf: (envelopeId) => call('GET', `/envelopes/${encodeURIComponent(envelopeId)}/documents/combined?certificate=false`, { raw: true }),
    certificatePdf: (envelopeId) => call('GET', `/envelopes/${encodeURIComponent(envelopeId)}/documents/certificate`, { raw: true }),
    voidEnvelope: (envelopeId, reason) => call('PUT', `/envelopes/${encodeURIComponent(envelopeId)}`, { body: { status: 'voided', voidedReason: reason.slice(0, 200) } }),
  };
}
