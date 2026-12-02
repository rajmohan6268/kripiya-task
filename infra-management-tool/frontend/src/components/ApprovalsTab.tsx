import { ApprovalMode, ApprovalPolicy, InfraRequest, Persona } from '../api/client';

interface Props {
  pendingApprovals: InfraRequest[];
  policies: ApprovalPolicy[];
  role: Persona;
  onApprove: (id: number) => void;
  onReject: (id: number) => void;
  onUpdatePolicy: (
    id: number,
    patch: {
      mode?: ApprovalMode;
      max_auto_vcpu?: number;
      max_auto_ram_gb?: number;
      enabled?: boolean;
    },
  ) => void;
}

export function ApprovalsTab({
  pendingApprovals,
  policies,
  role,
  onApprove,
  onReject,
  onUpdatePolicy,
}: Props) {
  const isAdmin = role === 'admin';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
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
                      disabled={role === 'requester'}
                      onClick={() => onApprove(r.id)}
                    >
                      Approve
                    </button>
                    <button
                      className="danger"
                      disabled={role === 'requester'}
                      onClick={() => onReject(r.id)}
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

      <div className="card">
        <h3>Environment Approval Policies (Aria-Style Governance)</h3>
        <p style={{ color: '#94a3b8', fontSize: 13 }}>
          {isAdmin
            ? 'Configure auto-approval, threshold-based, or strict manual approval rules per environment.'
            : 'Read-only view of active environment approval rules (Admin role required to modify).'}
        </p>
        <table>
          <thead>
            <tr>
              <th>Environment</th>
              <th>Policy Name</th>
              <th>Rule Mode</th>
              <th>Max Auto vCPU</th>
              <th>Max Auto RAM (GB)</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {policies.map((pol) => (
              <tr key={pol.id}>
                <td>
                  <span className="badge">{pol.environment}</span>
                </td>
                <td>{pol.name}</td>
                <td>
                  <select
                    value={pol.mode}
                    disabled={!isAdmin}
                    onChange={(e) =>
                      onUpdatePolicy(pol.id, { mode: e.target.value as ApprovalMode })
                    }
                  >
                    <option value="auto">auto (always auto-approve)</option>
                    <option value="threshold">threshold (auto up to limit)</option>
                    <option value="manual">manual (always require approver)</option>
                  </select>
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    max={64}
                    style={{ width: 70 }}
                    disabled={!isAdmin || pol.mode !== 'threshold'}
                    value={pol.max_auto_vcpu}
                    onChange={(e) =>
                      onUpdatePolicy(pol.id, { max_auto_vcpu: Number(e.target.value) })
                    }
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    max={256}
                    style={{ width: 70 }}
                    disabled={!isAdmin || pol.mode !== 'threshold'}
                    value={pol.max_auto_ram_gb}
                    onChange={(e) =>
                      onUpdatePolicy(pol.id, { max_auto_ram_gb: Number(e.target.value) })
                    }
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className={pol.enabled ? 'success' : 'secondary'}
                    disabled={!isAdmin}
                    onClick={() => onUpdatePolicy(pol.id, { enabled: !pol.enabled })}
                  >
                    {pol.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
