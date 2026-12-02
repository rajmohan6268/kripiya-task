import { InfraRequest, Persona } from '../api/client';

interface Props {
  pendingApprovals: InfraRequest[];
  role: Persona;
  onApprove: (id: number) => void;
  onReject: (id: number) => void;
}

export function ApprovalsTab({ pendingApprovals, role, onApprove, onReject }: Props) {
  return (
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
  );
}
