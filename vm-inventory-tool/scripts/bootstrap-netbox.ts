import { getConfig } from '../src/config/env';
import { PROVIDERS } from '../src/domain/normalized-vm';
import { NetBoxClient } from '../src/sync/netbox.client';

interface CustomFieldSpec {
  name: string;
  label: string;
  type: 'text' | 'datetime';
  object_types: string[];
  filter_logic: 'exact' | 'loose';
}

const CUSTOM_FIELDS: CustomFieldSpec[] = [
  {
    name: 'external_id',
    label: 'External ID',
    type: 'text',
    object_types: ['virtualization.virtualmachine'],
    filter_logic: 'exact',
  },
  {
    name: 'provider',
    label: 'Cloud / Hypervisor Provider',
    type: 'text',
    object_types: ['virtualization.virtualmachine'],
    filter_logic: 'exact',
  },
  {
    name: 'owner',
    label: 'Owner / Team',
    type: 'text',
    object_types: ['virtualization.virtualmachine'],
    filter_logic: 'exact',
  },
  {
    name: 'source_checksum',
    label: 'Source Checksum',
    type: 'text',
    object_types: ['virtualization.virtualmachine'],
    filter_logic: 'exact',
  },
  {
    name: 'last_synced_at',
    label: 'Last Synced At',
    type: 'datetime',
    object_types: ['virtualization.virtualmachine'],
    filter_logic: 'loose',
  },
];

async function ensureCustomFields(netboxUrl: string, token: string): Promise<void> {
  const baseUrl = netboxUrl.replace(/\/$/, '');

  for (const field of CUSTOM_FIELDS) {
    const checkRes = await fetch(
      `${baseUrl}/api/extras/custom-fields/?name=${encodeURIComponent(field.name)}`,
      { headers: { Authorization: `Token ${token}`, Accept: 'application/json' } },
    );
    if (!checkRes.ok) {
      throw new Error(`Failed querying custom field ${field.name}: ${checkRes.status}`);
    }
    const existing = (await checkRes.json()) as { count: number };
    if (existing.count > 0) {
      console.log(`[bootstrap] Custom field '${field.name}' already exists`);
      continue;
    }

    const createRes = await fetch(`${baseUrl}/api/extras/custom-fields/`, {
      method: 'POST',
      headers: {
        Authorization: `Token ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(field),
    });
    if (!createRes.ok) {
      const body = await createRes.text();
      throw new Error(`Failed creating custom field ${field.name}: ${createRes.status} ${body}`);
    }
    console.log(`[bootstrap] Created custom field '${field.name}'`);
  }
}

async function main(): Promise<void> {
  const config = getConfig();
  const netbox = new NetBoxClient(config.NETBOX_URL, config.NETBOX_TOKEN);

  console.log(`[bootstrap] Seeding NetBox at ${config.NETBOX_URL}...`);
  await ensureCustomFields(config.NETBOX_URL, config.NETBOX_TOKEN);

  await netbox.ensureTag('managed-by-inventory-sync', 'managed-by-inventory-sync', '00bcd4');
  await netbox.ensureTag('orphaned', 'orphaned', 'f44336');
  await netbox.ensureTag('drifted', 'drifted', 'ff9800');

  for (const provider of PROVIDERS) {
    await netbox.ensureClusterType(provider);
  }

  console.log('[bootstrap] NetBox bootstrap complete.');
}

main().catch((err) => {
  console.error('[bootstrap] Failed:', err);
  process.exit(1);
});
