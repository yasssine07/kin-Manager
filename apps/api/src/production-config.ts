export function assertProductionWebOrigin(configuredOrigin: string | undefined): void {
  if (!configuredOrigin) throw new Error('WEB_ORIGIN must be configured in production');

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(configuredOrigin);
  } catch {
    throw new Error('WEB_ORIGIN must be a valid HTTPS origin in production');
  }

  const isOriginOnly =
    parsedOrigin.protocol === 'https:' &&
    parsedOrigin.origin === configuredOrigin &&
    parsedOrigin.pathname === '/' &&
    !parsedOrigin.search &&
    !parsedOrigin.hash;

  if (!isOriginOnly) {
    throw new Error('WEB_ORIGIN must be a valid HTTPS origin without a path in production');
  }
}
