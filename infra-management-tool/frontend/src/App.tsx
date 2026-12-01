import { useEffect, useState } from 'react';
import {
  api,
  AuthUser,
  CatalogBlueprint,
  InfraRequest,
  Persona,
  RequestEvent,
  TeamQuota,
} from './api/client';

type Tab = 'catalog' | 'requests' | 'approvals' | 'quotas';

export default function App() {
  const [persona, setPersona] = useState<Persona>('requester');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<Tab>('catalog');
  const [blueprints, setBlueprints] = useState<CatalogBlueprint[]>([]);
  const [quotas, setQuotas] = useState<TeamQuota[]>([]);
  const [requests, setRequests] = useState<InfraRequest[]>([]);
  const [selectedBlueprint, setSelectedBlueprint] = useState<CatalogBlueprint | null>(null);
  const [selectedReq, setSelectedReq] = useState<{
    request: InfraRequest;
    events: RequestEvent[];
  } | null>(null);

  const [vmName, setVmName] = useState('app-node-01');
  const [environment, setEnvironment] = useState<'dev' | 'staging' | 'prod'>('dev');
  const [vcpu, setVcpu] = useState(2);
  const [ramGb, setRamGb] = useState(4);
  const [diskGb, setDiskGb] = useState(40);
  const [os, setOs] = useState('Ubuntu 24.04 LTS');
  const [banner, setBanner] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  async function refreshAll() {
    try {
      const [me, cat, q, reqs] = await Promise.all([
        api.getMe(persona),
        api.getCatalog(persona),
        api.getQuotas(persona),
        api.getRequests(persona),
      ]);
      setUser(me);
      setBlueprints(cat.blueprints);
      setQuotas(q.quotas);
      setRequests(reqs.requests);
      if (!selectedBlueprint && cat.blueprints.length > 0) {
        const bp = cat.blueprints[0];
        setSelectedBlueprint(bp);
        setVcpu(bp.default_vcpu);
        setRamGb(bp.default_ram_gb);
        setDiskGb(bp.default_disk_gb);
        setOs(bp.os_options[0] ?? 'Ubuntu 24.04 LTS');
      }
      if (selectedReq) {
        const detail = await api.getRequestDetail(persona, selectedReq.request.id);
        setSelectedReq(detail);
      }
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }

  useEffect(() => {
    refreshAll();
  }, [persona]);

  useEffect(() => {
    const hasInFlight = requests.some((r) =>
      ['PROVISIONING', 'CONFIGURING', 'DESTROYING'].includes(r.status),
    );
    if (!hasInFlight) return;
    const timer = setInterval(refreshAll, 1500);
    return () => clearInterval(timer);
  }, [requests, persona, selectedReq?.request.id]);

  function selectBlueprint(bp: CatalogBlueprint) {
    setSelectedBlueprint(bp);
    setVcpu(bp.default_vcpu);
    setRamGb(bp.default_ram_gb);
    setDiskGb(bp.default_disk_gb);
    setOs(bp.os_options[0] ?? 'Ubuntu 24.04 LTS');
  }

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBlueprint) return;
    setBanner(null);
    try {
      const res = await api.createRequest(persona, {
        blueprintId: selectedBlueprint.id,
        vmName,
        environment,
        vcpu,
        ramGb,
        diskGb,
        os,
      });
      setBanner({
        type: 'info',
        text: `Request #${res.request.id} (${res.request.vm_name}) created with status ${res.request.status}.`,
      });
      setTab('requests');
      const detail = await api.getRequestDetail(persona, res.request.id);
      setSelectedReq(detail);
      await refreshAll();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }

  async function handleApprove(id: number) {
    setBanner(null);
    try {
      await api.approveRequest(persona, id);
      setBanner({ type: 'info', text: `Request #${id} approved and queued for provisioning.` });
      await refreshAll();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }

  async function handleReject(id: number) {
    setBanner(null);
    try {
      await api.rejectRequest(persona, id, 'Does not meet cost/sizing policy');
      setBanner({ type: 'info', text: `Request #${id} rejected and quota released.` });
      await refreshAll();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }

  async function handleDestroy(id: number) {
    setBanner(null);
    try {
      await api.destroyRequest(persona, id);
      setBanner({ type: 'info', text: `Destroy pipeline triggered for Request #${id}.` });
      await refreshAll();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }

  const pendingApprovals = requests.filter((r) => r.status === 'PENDING_APPROVAL');

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>InfraPortal — Self-Service Infrastructure</h1>
          <p>Proxmox VE &amp; Public Cloud provisioning via Terraform, GitLab CI, and AWX</p>
        </div>
        <div className="persona-box">
          <span>SAML/LDAP Demo Persona:</span>
          <select value={persona} onChange={(e) => setPersona(e.target.value as Persona)}>
            <option value="requester">Rajmohan (developers → requester)</option>
            <option value="approver">Ananya (infra-approvers → approver)</option>
            <option value="admin">Vikram (infra-admins → admin)</option>
          </select>
          {user && <span className="badge">{user.role}</span>}
        </div>
      </header>

      <nav className="tabs">
        <button className={`tab ${tab === 'catalog' ? 'active' : ''}`} onClick={() => setTab('catalog')}>
          Service Catalog
        </button>
        <button className={`tab ${tab === 'requests' ? 'active' : ''}`} onClick={() => setTab('requests')}>
          Requests ({requests.length})
        </button>
        <button className={`tab ${tab === 'approvals' ? 'active' : ''}`} onClick={() => setTab('approvals')}>
          Approvals ({pendingApprovals.length})
        </button>
        <button className={`tab ${tab === 'quotas' ? 'active' : ''}`} onClick={() => setTab('quotas')}>
          Quotas &amp; RBAC
        </button>
      </nav>

      {banner && <div className={`alert ${banner.type}`}>{banner.text}</div>}

      {tab === 'catalog' && (
        <div>
          <div className="grid">
            {blueprints.map((bp) => (
              <div
                key={bp.id}
                className="card"
                style={{
                  borderColor: selectedBlueprint?.id === bp.id ? '#3b82f6' : undefined,
                }}
              >
                <span className="badge">{bp.target}</span>
                <h3 style={{ marginTop: 10 }}>{bp.name}</h3>
                <p style={{ color: '#94a3b8', fontSize: 13 }}>{bp.description}</p>
                <p style={{ fontSize: 13 }}>
                  Default: {bp.default_vcpu} vCPU · {bp.default_ram_gb} GB RAM · {bp.default_disk_gb} GB Disk
                </p>
                <button onClick={() => selectBlueprint(bp)}>
                  {selectedBlueprint?.id === bp.id ? 'Selected' : 'Select Blueprint'}
                </button>
              </div>
            ))}
          </div>

          {selectedBlueprint && (
            <form className="card" style={{ marginTop: 20 }} onSubmit={handleSubmitRequest}>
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
                  <input type="number" min={1} max={64} value={vcpu} onChange={(e) => setVcpu(Number(e.target.value))} />
                </label>
                <label>
                  RAM (GB)
                  <input type="number" min={1} max={256} value={ramGb} onChange={(e) => setRamGb(Number(e.target.value))} />
                </label>
                <label>
                  Disk (GB)
                  <input type="number" min={10} max={2000} value={diskGb} onChange={(e) => setDiskGb(Number(e.target.value))} />
                </label>
              </div>
              <div style={{ marginTop: 16 }}>
                <button type="submit">Generate HCL &amp; Submit Request</button>
              </div>
            </form>
          )}
        </div>
      )}

      {tab === 'requests' && (
        <div className="grid" style={{ gridTemplateColumns: selectedReq ? '1fr 1fr' : '1fr' }}>
          <div className="card">
            <h3>Provisioning Requests</h3>
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>VM</th>
                  <th>Target</th>
                  <th>Env</th>
                  <th>Status</th>
                  <th>IP</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => (
                  <tr key={r.id}>
                    <td>#{r.id}</td>
                    <td>{r.vm_name}</td>
                    <td>{r.target}</td>
                    <td>{r.environment}</td>
                    <td>
                      <span className={`badge ${r.status}`}>{r.status}</span>
                    </td>
                    <td>{r.provisioned_ip ?? '—'}</td>
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="secondary"
                        onClick={async () => setSelectedReq(await api.getRequestDetail(persona, r.id))}
                      >
                        Inspect
                      </button>
                      {r.status === 'COMPLETED' && (
                        <button className="danger" onClick={() => handleDestroy(r.id)}>
                          Destroy
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {selectedReq && (
            <div className="card">
              <h3>
                Request #{selectedReq.request.id} — {selectedReq.request.vm_name}
              </h3>
              <p style={{ fontSize: 13, color: '#94a3b8' }}>
                GitLab Pipeline: {selectedReq.request.gitlab_pipeline_id ?? 'pending'} · AWX Job:{' '}
                {selectedReq.request.awx_job_id ?? 'pending'}
              </p>
              <h4>Execution Timeline</h4>
              <ul style={{ fontSize: 13, paddingLeft: 18 }}>
                {selectedReq.events.map((ev) => (
                  <li key={ev.id} style={{ marginBottom: 6 }}>
                    <strong>[{ev.stage}]</strong> ({ev.status}) — {ev.message}
                  </li>
                ))}
              </ul>
              <h4>Generated Terraform HCL</h4>
              <pre className="hcl">{selectedReq.request.generated_hcl}</pre>
            </div>
          )}
        </div>
      )}

      {tab === 'approvals' && (
        <div className="card">
          <h3>Pending Approvals Queue</h3>
          {pendingApprovals.length === 0 ? (
            <p style={{ color: '#94a3b8' }}>No requests awaiting approval.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Requester</th>
                  <th>VM</th>
                  <th>Spec</th>
                  <th>Env</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {pendingApprovals.map((r) => (
                  <tr key={r.id}>
                    <td>#{r.id}</td>
                    <td>{r.requester_email}</td>
                    <td>{r.vm_name}</td>
                    <td>
                      {r.vcpu} vCPU / {r.ram_gb} GB / {r.disk_gb} GB
                    </td>
                    <td>{r.environment}</td>
                    <td style={{ display: 'flex', gap: 8 }}>
                      <button
                        className="success"
                        disabled={persona === 'requester'}
                        onClick={() => handleApprove(r.id)}
                      >
                        Approve
                      </button>
                      <button
                        className="danger"
                        disabled={persona === 'requester'}
                        onClick={() => handleReject(r.id)}
                      >
                        Reject
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'quotas' && (
        <div className="grid">
          {quotas.map((q) => (
            <div key={q.team_id} className="card">
              <h3>{q.team_name}</h3>
              <p style={{ fontSize: 13, color: '#94a3b8' }}>Team ID: {q.team_id}</p>
              {[
                ['VMs', q.used_vms, q.max_vms],
                ['vCPU', q.used_vcpu, q.max_vcpu],
                ['RAM (GB)', q.used_ram_gb, q.max_ram_gb],
                ['Disk (GB)', q.used_disk_gb, q.max_disk_gb],
              ].map(([label, used, max]) => (
                <div key={String(label)} style={{ marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                    <span>{label}</span>
                    <span>
                      {used} / {max}
                    </span>
                  </div>
                  <div className="progress-track">
                    <div
                      className="progress-fill"
                      style={{ width: `${Math.min(100, (Number(used) / Number(max)) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
