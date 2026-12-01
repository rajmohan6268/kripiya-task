const API_URL = process.env.INVENTORY_API_URL ?? 'http://localhost:3000';

async function postJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { method: 'POST' });
  if (!res.ok) throw new Error(`POST ${path} failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${API_URL}${path}`);
  if (!res.ok) throw new Error(`GET ${path} failed: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

async function main(): Promise<void> {
  console.log('=== 1. Initial Sync (Baseline across all 5 platforms) ===');
  const firstSync = await postJson<{ results: unknown[] }>('/api/sync?scenario=baseline');
  console.log(JSON.stringify(firstSync.results, null, 2));

  console.log('\n=== 2. Idempotency Check (Immediate Re-Sync) ===');
  const secondSync = await postJson<{ results: unknown[] }>('/api/sync?scenario=baseline');
  console.log(JSON.stringify(secondSync.results, null, 2));

  console.log('\n=== 3. Decommission & Orphan Scenario (AWS VM removed from source) ===');
  const decommissionSync = await postJson<{ results: unknown[] }>('/api/sync?scenario=decommission');
  console.log(JSON.stringify(decommissionSync.results, null, 2));

  console.log('\n=== 4. Orphan & Governance Report ===');
  const orphans = await getJson('/api/reports/orphans');
  console.log(JSON.stringify(orphans, null, 2));

  console.log('\n=== 5. Drift Report ===');
  const drift = await getJson('/api/reports/drift');
  console.log(JSON.stringify(drift, null, 2));
}

main().catch((err) => {
  console.error('Demo failed:', err);
  process.exit(1);
});
