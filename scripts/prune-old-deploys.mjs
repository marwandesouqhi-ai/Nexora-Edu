// Keeps only the newest KEEP versions of each Firebase Hosting site (the new deploy plus two before it,
// so a rollback is always possible), and makes sure the Cloud Functions image repositories keep only the
// newest KEEP images per function.
//
//   node scripts/prune-old-deploys.mjs --site nexora-edu-app            dry run: prints what would be deleted
//   node scripts/prune-old-deploys.mjs --site nexora-edu-app --apply    deletes
//   node scripts/prune-old-deploys.mjs --registry --apply               (re)installs the image cleanup policy
//
// Hosting never loses a version that is live on any channel, however old. Uses Application Default
// Credentials. firebase.json runs this after every hosting deploy; it never fails the deploy.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(join(dirname(fileURLToPath(import.meta.url)), '..', 'functions', 'package.json'));
const { GoogleAuth } = require('google-auth-library');

const PROJECT = 'gen-lang-client-0125290990';
const KEEP = 3;
const REGISTRY_LOCATIONS = ['europe-west2', 'us-central1'];

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const site = args.includes('--site') ? args[args.indexOf('--site') + 1] : null;
const registry = args.includes('--registry');

const client = await new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] }).getClient();
const call = async (url, method = 'GET', data) =>
  (await client.request({ url, method, data, headers: { 'x-goog-user-project': PROJECT } })).data;

async function all(url, key) {
  const out = [];
  let token = '';
  do {
    const page = await call(`${url}${url.includes('?') ? '&' : '?'}pageSize=100${token ? `&pageToken=${token}` : ''}`);
    out.push(...(page[key] || []));
    token = page.nextPageToken || '';
  } while (token);
  return out;
}

async function pruneHosting(siteId) {
  const base = `https://firebasehosting.googleapis.com/v1beta1/projects/${PROJECT}/sites/${siteId}`;
  const [everything, channels] = await Promise.all([all(`${base}/versions`, 'versions'), all(`${base}/channels`, 'channels')]);
  // deleted versions stay in the listing as DELETED until Google purges them; only FINALIZED ones take space
  const versions = everything.filter((v) => v.status === 'FINALIZED');
  const live = new Set(channels.map((c) => c.release?.version?.name).filter(Boolean));
  const newest = [...versions].sort((a, b) => Date.parse(b.createTime) - Date.parse(a.createTime));
  const keep = new Set([...newest.slice(0, KEEP).map((v) => v.name), ...live]);
  const doomed = newest.filter((v) => !keep.has(v.name));
  console.log(`${siteId}: ${versions.length} versions, keeping ${keep.size} (newest ${KEEP} + live), ${doomed.length} to delete${apply ? '' : ' (dry run)'}`);
  if (!apply) return;
  let deleted = 0;
  for (const v of doomed) {
    try {
      await call(`https://firebasehosting.googleapis.com/v1beta1/${v.name}`, 'DELETE');
      deleted += 1;
    } catch (e) {
      console.warn(`  could not delete ${v.name.split('/').pop()}: ${e.response?.data?.error?.message || e.message}`);
    }
  }
  console.log(`${siteId}: deleted ${deleted}`);
}

async function ensureRegistryPolicy() {
  for (const loc of REGISTRY_LOCATIONS) {
    const url = `https://artifactregistry.googleapis.com/v1/projects/${PROJECT}/locations/${loc}/repositories/gcf-artifacts`;
    const repo = await call(url);
    const mb = repo.sizeBytes ? (repo.sizeBytes / 1048576).toFixed(0) : '?';
    console.log(`${loc}/gcf-artifacts: ${mb} MB${apply ? '' : ' (dry run: policy not changed)'}`);
    if (!apply) continue;
    // KEEP wins over DELETE: the newest KEEP images of every function stay, everything older than an hour goes.
    await call(`${url}?updateMask=cleanupPolicies,cleanupPolicyDryRun`, 'PATCH', {
      cleanupPolicyDryRun: false,
      cleanupPolicies: {
        'keep-newest': { id: 'keep-newest', action: 'KEEP', mostRecentVersions: { keepCount: KEEP } },
        'delete-older': { id: 'delete-older', action: 'DELETE', condition: { tagState: 'ANY', olderThan: '3600s' } },
      },
    });
    console.log(`${loc}/gcf-artifacts: cleanup policy installed (keeps the newest ${KEEP} images per function)`);
  }
}

try {
  if (site) await pruneHosting(site);
  if (registry) await ensureRegistryPolicy();
  if (!site && !registry) console.log('nothing to do: pass --site <id> and/or --registry');
} catch (e) {
  // cleanup is best effort: a failure here must not fail a deploy
  console.warn('prune-old-deploys: skipped:', e.response?.data?.error?.message || e.message);
}
