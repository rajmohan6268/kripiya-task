import { CatalogBlueprint } from '../api/client';

interface Props {
  blueprints: CatalogBlueprint[];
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
  onSubmit: (e: React.FormEvent) => void;
}

export function CatalogTab({
  blueprints,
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
  onSubmit,
}: Props) {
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
                <option value="dev">dev (auto-approved if ≤4 vCPU)</option>
                <option value="staging">staging</option>
                <option value="prod">prod (requires approval)</option>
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
          </div>
          <div style={{ marginTop: 16 }}>
            <button type="submit">Generate HCL &amp; Submit Request</button>
          </div>
        </form>
      )}
    </div>
  );
}
