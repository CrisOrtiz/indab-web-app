/**
 * Secrets for the stream server, from Secret Manager (the same ones the Cloud Functions use),
 * read with the VM's own service account through the metadata server: no key file on disk.
 * For a local run, an environment variable of the same name wins.
 */
const METADATA_TOKEN =
  'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

export async function readSecrets(
  project: string,
  names: readonly string[],
  fetcher: typeof fetch = fetch,
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const missing = names.filter((n) => {
    const env = process.env[n];
    if (env) out[n] = env;
    return !env;
  });
  if (!missing.length) return out;
  const tokenRes = await fetcher(METADATA_TOKEN, { headers: { 'Metadata-Flavor': 'Google' } });
  if (!tokenRes.ok) throw new Error(`No metadata token (${tokenRes.status}).`);
  const { access_token: token } = (await tokenRes.json()) as { access_token: string };
  for (const name of missing) {
    const url = `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/${name}/versions/latest:access`;
    const res = await fetcher(url, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`Secret ${name} not readable (${res.status}).`);
    const body = (await res.json()) as { payload?: { data?: string } };
    out[name] = Buffer.from(body.payload?.data ?? '', 'base64')
      .toString('utf8')
      .trim();
  }
  return out;
}
