// The environment variables the app reads, in one place for both functions.
const KEYS = [
  'ADMIN_EMAIL', 'ADMIN_PASSWORD', 'SESSION_SECRET', 'SITE_URL',
  'RESEND_API_KEY', 'EMAIL_FROM', 'ANTHROPIC_API_KEY',
  'DOCUSIGN_ENV', 'DOCUSIGN_INTEGRATION_KEY', 'DOCUSIGN_USER_ID', 'DOCUSIGN_ACCOUNT_ID', 'DOCUSIGN_PRIVATE_KEY', 'DOCUSIGN_CONNECT_HMAC_KEY',
];
export const appEnv = () => Object.fromEntries(KEYS.map((k) => [k, Netlify.env.get(k)]));
