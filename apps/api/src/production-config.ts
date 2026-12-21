export function assertProductionWebOrigin(configuredOrigin: string | undefined): void {
  if (!configuredOrigin) throw new Error('WEB_ORIGIN must be configured in production');
  let origin: URL;
  try { origin = new URL(configuredOrigin); }
  catch { throw new Error('WEB_ORIGIN must be a valid HTTPS origin in production'); }
  if (origin.protocol !== 'https:' || origin.origin !== configuredOrigin || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('WEB_ORIGIN must be a valid HTTPS origin without a path in production');
  }
}
