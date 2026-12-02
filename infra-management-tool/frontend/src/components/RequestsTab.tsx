import { InfraRequest, RequestEvent } from '../api/client';

interface Props {
  requests: InfraRequest[];
  selectedReq: { request: InfraRequest; events: RequestEvent[] } | null;
  onInspect: (id: number) => void;
  onDestroy: (id: number) => void;
}

export function RequestsTab({ requests, selectedReq, onInspect, onDestroy }: Props) {
  return (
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
                  <button className="secondary" onClick={() => onInspect(r.id)}>
                    Inspect
                  </button>
                  {r.status === 'COMPLETED' && (
                    <button className="danger" onClick={() => onDestroy(r.id)}>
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
  );
}
