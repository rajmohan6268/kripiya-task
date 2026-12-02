import { useState } from 'react';
import { InfraRequest, RequestEvent } from '../api/client';
import { ActionButton } from './ActionButton';

interface Props {
  requests: InfraRequest[];
  selectedReq: { request: InfraRequest; events: RequestEvent[] } | null;
  busyAction: string | null;
  onInspect: (id: number) => void;
  onDestroy: (id: number) => void;
  onRenew: (id: number) => void;
}

function downloadHcl(vmName: string, hcl: string) {
  const blob = new Blob([hcl], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${vmName}-main.tf`;
  a.click();
  URL.revokeObjectURL(url);
}

export function RequestsTab({
  requests,
  selectedReq,
  busyAction,
  onInspect,
  onDestroy,
  onRenew,
}: Props) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [envFilter, setEnvFilter] = useState('ALL');

  const filtered = requests.filter((r) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      r.vm_name.toLowerCase().includes(q) ||
      (r.provisioned_ip ?? '').toLowerCase().includes(q) ||
      r.target.toLowerCase().includes(q);
    const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;
    const matchesEnv = envFilter === 'ALL' || r.environment === envFilter;
    return matchesSearch && matchesStatus && matchesEnv;
  });

  return (
    <div className="grid" style={{ gridTemplateColumns: selectedReq ? '1fr 1fr' : '1fr' }}>
      <div className="card">
        <h3>Provisioning Requests ({filtered.length})</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search VM, IP, or target..."
            style={{ flex: 1, minWidth: 160 }}
          />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="ALL">All Statuses</option>
            <option value="PENDING_APPROVAL">PENDING_APPROVAL</option>
            <option value="PROVISIONING">PROVISIONING</option>
            <option value="CONFIGURING">CONFIGURING</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="FAILED">FAILED</option>
            <option value="DESTROYED">DESTROYED</option>
          </select>
          <select value={envFilter} onChange={(e) => setEnvFilter(e.target.value)}>
            <option value="ALL">All Envs</option>
            <option value="dev">dev</option>
            <option value="staging">staging</option>
            <option value="prod">prod</option>
          </select>
        </div>

        <table>
          <thead>
            <tr>
              <th>ID</th>
              <th>VM</th>
              <th>Target</th>
              <th>Env</th>
              <th>Status</th>
              <th>IP</th>
              <th>Expires</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id}>
                <td>#{r.id}</td>
                <td>{r.vm_name}</td>
                <td>{r.target}</td>
                <td>{r.environment}</td>
                <td>
                  <span className={`badge ${r.status}`}>{r.status}</span>
                </td>
                <td>{r.provisioned_ip ?? '—'}</td>
                <td style={{ fontSize: 12 }}>
                  {r.expires_at ? new Date(r.expires_at).toLocaleString() : 'Never'}
                </td>
                <td style={{ display: 'flex', gap: 6 }}>
                  <ActionButton
                    className="secondary"
                    loading={busyAction === `inspect-${r.id}`}
                    loadingText="Loading..."
                    onClick={() => onInspect(r.id)}
                  >
                    Inspect
                  </ActionButton>
                  {r.status === 'COMPLETED' && r.expires_at && (
                    <ActionButton
                      className="secondary"
                      loading={busyAction === `renew-${r.id}`}
                      loadingText="Renewing..."
                      disabled={busyAction === `destroy-${r.id}`}
                      onClick={() => onRenew(r.id)}
                    >
                      Renew (+72h)
                    </ActionButton>
                  )}
                  {r.status === 'COMPLETED' && (
                    <ActionButton
                      className="danger"
                      loading={busyAction === `destroy-${r.id}`}
                      loadingText="Destroying..."
                      disabled={busyAction === `renew-${r.id}`}
                      onClick={() => onDestroy(r.id)}
                    >
                      Destroy
                    </ActionButton>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedReq && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0 }}>
              Request #{selectedReq.request.id} — {selectedReq.request.vm_name}
            </h3>
            {selectedReq.request.generated_hcl && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  downloadHcl(
                    selectedReq.request.vm_name,
                    selectedReq.request.generated_hcl ?? '',
                  )
                }
              >
                Download main.tf
              </button>
            )}
          </div>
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
  );
}
