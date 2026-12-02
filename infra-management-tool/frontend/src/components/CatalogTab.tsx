import { ApprovalPolicy, CatalogBlueprint } from '../api/client';
import { ActionButton } from './ActionButton';

interface Props {
  blueprints: CatalogBlueprint[];
  policies: ApprovalPolicy[];
  selectedBlueprint: CatalogBlueprint | null;
  onSelectBlueprint: (bp: CatalogBlueprint) => void;
  vmName: string;
  setVmName: (v: string) => void;
  environment: 'dev' | 'staging' | 'prod';
  setEnvironment: (v: 'dev' | 'staging' | 'prod') => void;
  os: string;
  setOs: (v: string) => void;
  vcpu: number;
  setVcpu: (v: number) => void;
  ramGb: number;
  setRamGb: (v: number) => void;
  diskGb: number;
  setDiskGb: (v: number) => void;
  leaseHours: number | null;
  setLeaseHours: (v: number | null) => void;
  busyAction: string | null;
  onSubmit: (e: React.FormEvent) => void;
}

function estimateMonthlyCost(target: string, vcpu: number, ramGb: number, diskGb: number): number {
  const rateMultiplier = target === 'aws' ? 1.45 : 0.65;
  return Math.round((vcpu * 12 + ramGb * 4 + diskGb * 0.12) * rateMultiplier);
}

function previewApprovalStatus(
  policies: ApprovalPolicy[],
  environment: string,
  vcpu: number,
  ramGb: number,
): { autoApproved: boolean; label: string } {
  const pol = policies.find((p) => p.environment === environment);
  if (!pol || !pol.enabled || pol.mode === 'auto') {
    return { autoApproved: true, label: 'Auto-approved immediately' };
  }
  if (pol.mode === 'manual') {
    return { autoApproved: false, label: `Requires ${pol.approver_role} sign-off` };
  }
  const withinLimit = vcpu <= pol.max_auto_vcpu && ramGb <= pol.max_auto_ram_gb;
  return withinLimit
    ? {
        autoApproved: true,
        label: `Auto-approved (within ${pol.max_auto_vcpu} vCPU / ${pol.max_auto_ram_gb} GB limit)`,
      }
    : {
        autoApproved: false,
        label: `Requires ${pol.approver_role} sign-off (exceeds ${pol.max_auto_vcpu} vCPU / ${pol.max_auto_ram_gb} GB)`,
      };
}

export function CatalogTab({
  blueprints,
  policies,
  selectedBlueprint,
  onSelectBlueprint,
  vmName,
  setVmName,
  environment,
  setEnvironment,
  os,
  setOs,
  vcpu,
  setVcpu,
  ramGb,
  setRamGb,
  diskGb,
  setDiskGb,
  leaseHours,
  setLeaseHours,
  busyAction,
  onSubmit,
}: Props) {
  const isSubmitting = busyAction === 'submit-request';
  const estimatedCost = selectedBlueprint
    ? estimateMonthlyCost(selectedBlueprint.target, vcpu, ramGb, diskGb)
    : 0;
  const policyPreview = previewApprovalStatus(policies, environment, vcpu, ramGb);

  return (
    <div>
      <div className="grid">
        {blueprints.map((bp) => (
          <div
            key={bp.id}
            className="card"
            style={{ borderColor: selectedBlueprint?.id === bp.id ? '#3b82f6' : undefined }}
          >
            <span className="badge">{bp.target}</span>
            <h3 style={{ marginTop: 10 }}>{bp.name}</h3>
            <p style={{ color: '#94a3b8', fontSize: 13 }}>{bp.description}</p>
            <p style={{ fontSize: 13 }}>
              Default: {bp.default_vcpu} vCPU · {bp.default_ram_gb} GB RAM · {bp.default_disk_gb} GB Disk
            </p>
            <button onClick={() => onSelectBlueprint(bp)}>
              {selectedBlueprint?.id === bp.id ? 'Selected' : 'Select Blueprint'}
            </button>
          </div>
        ))}
      </div>

      {selectedBlueprint && (
        <form className="card" style={{ marginTop: 20 }} onSubmit={onSubmit}>
          <h3>Request: {selectedBlueprint.name}</h3>
          <div className="form-grid">
            <label>
              VM Hostname
              <input value={vmName} onChange={(e) => setVmName(e.target.value)} required />
            </label>
            <label>
              Environment
              <select
                value={environment}
                onChange={(e) => setEnvironment(e.target.value as 'dev' | 'staging' | 'prod')}
              >
                <option value="dev">dev</option>
                <option value="staging">staging</option>
                <option value="prod">prod</option>
              </select>
            </label>
            <label>
              Operating System
              <select value={os} onChange={(e) => setOs(e.target.value)}>
                {selectedBlueprint.os_options.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            <label>
              vCPU
              <input
                type="number"
                min={1}
                max={64}
                value={vcpu}
                onChange={(e) => setVcpu(Number(e.target.value))}
              />
            </label>
            <label>
              RAM (GB)
              <input
                type="number"
                min={1}
                max={256}
                value={ramGb}
                onChange={(e) => setRamGb(Number(e.target.value))}
              />
            </label>
            <label>
              Disk (GB)
              <input
                type="number"
                min={10}
                max={2000}
                value={diskGb}
                onChange={(e) => setDiskGb(Number(e.target.value))}
              />
            </label>
            <label>
              Lease / TTL
              <select
                value={leaseHours === null ? 'never' : String(leaseHours)}
                onChange={(e) =>
                  setLeaseHours(e.target.value === 'never' ? null : Number(e.target.value))
                }
              >
                <option value="1">1 hour (Demo Auto-Reclaim)</option>
                <option value="24">24 hours</option>
                <option value="168">7 days (Default Dev/Staging)</option>
                <option value="720">30 days</option>
                <option value="never">Never (Default Prod)</option>
              </select>
            </label>
          </div>

          <div
            style={{
              marginTop: 16,
              padding: '10px 12px',
              background: '#0f172a',
              borderRadius: 8,
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: 12,
              fontSize: 13,
            }}
          >
            <div>
              <strong>Estimated Cost:</strong> ${estimatedCost}/mo ({selectedBlueprint.target.toUpperCase()})
            </div>
            <div>
              <strong>Policy Gate:</strong>{' '}
              <span className={`badge ${policyPreview.autoApproved ? 'COMPLETED' : 'PENDING_APPROVAL'}`}>
                {policyPreview.label}
              </span>
            </div>
          </div>

          <div style={{ marginTop: 16 }}>
            <ActionButton
              type="submit"
              loading={isSubmitting}
              loadingText="Generating HCL & Submitting..."
            >
              Generate HCL &amp; Submit Request
            </ActionButton>
          </div>
        </form>
      )}
    </div>
  );
}
