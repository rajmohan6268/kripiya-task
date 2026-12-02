import { useState } from 'react';
import { AuditLogEntry, AuthUser, TeamQuota } from '../api/client';
import { ActionButton } from './ActionButton';

interface Props {
  user: AuthUser | null;
  quotas: TeamQuota[];
  auditLogs: AuditLogEntry[];
  busyAction: string | null;
  onUpdateQuota: (
    teamId: string,
    patch: { max_vms?: number; max_vcpu?: number; max_ram_gb?: number; max_disk_gb?: number },
  ) => void;
}

export function QuotasTab({ user, quotas, auditLogs, busyAction, onUpdateQuota }: Props) {
  const isAdmin = user?.role === 'admin';
  const [editingTeamId, setEditingTeamId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ max_vms: 6, max_vcpu: 24, max_ram_gb: 64, max_disk_gb: 500 });

  function startEdit(q: TeamQuota) {
    setEditingTeamId(q.team_id);
    setDraft({
      max_vms: q.max_vms,
      max_vcpu: q.max_vcpu,
      max_ram_gb: q.max_ram_gb,
      max_disk_gb: q.max_disk_gb,
    });
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {user && (
        <div className="card">
          <h3>Active SAML / LDAP Session</h3>
          <div style={{ fontSize: 13 }}>
            <div>
              <strong>User:</strong> {user.name} ({user.email}) · <strong>Role:</strong>{' '}
              <span className="badge">{user.role}</span> · <strong>Auth Source:</strong>{' '}
              {user.authSource ?? 'saml'}
            </div>
            <div style={{ color: '#94a3b8', marginTop: 6 }}>
              <strong>Groups:</strong> {user.groups.join(', ')}
            </div>
          </div>
        </div>
      )}

      <div className="grid">
        {quotas.map((q) => (
          <div key={q.team_id} className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>{q.team_name}</h3>
              {isAdmin && editingTeamId !== q.team_id && (
                <button type="button" className="secondary" onClick={() => startEdit(q)}>
                  Edit Limits
                </button>
              )}
            </div>
            <p style={{ fontSize: 13, color: '#94a3b8' }}>Team ID: {q.team_id}</p>

            {editingTeamId === q.team_id ? (
              <div className="form-grid">
                <label>
                  Max VMs
                  <input
                    type="number"
                    min={q.used_vms || 1}
                    value={draft.max_vms}
                    onChange={(e) => setDraft({ ...draft, max_vms: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Max vCPU
                  <input
                    type="number"
                    min={q.used_vcpu || 1}
                    value={draft.max_vcpu}
                    onChange={(e) => setDraft({ ...draft, max_vcpu: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Max RAM (GB)
                  <input
                    type="number"
                    min={q.used_ram_gb || 1}
                    value={draft.max_ram_gb}
                    onChange={(e) => setDraft({ ...draft, max_ram_gb: Number(e.target.value) })}
                  />
                </label>
                <label>
                  Max Disk (GB)
                  <input
                    type="number"
                    min={q.used_disk_gb || 10}
                    value={draft.max_disk_gb}
                    onChange={(e) => setDraft({ ...draft, max_disk_gb: Number(e.target.value) })}
                  />
                </label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                  <ActionButton
                    type="button"
                    className="success"
                    loading={busyAction === `update-quota-${q.team_id}`}
                    loadingText="Saving..."
                    onClick={() => {
                      onUpdateQuota(q.team_id, draft);
                      setEditingTeamId(null);
                    }}
                  >
                    Save
                  </ActionButton>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busyAction === `update-quota-${q.team_id}`}
                    onClick={() => setEditingTeamId(null)}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              [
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
              ))
            )}
          </div>
        ))}
      </div>

      {isAdmin && auditLogs.length > 0 && (
        <div className="card">
          <h3>Immutable Audit Log (Admin)</h3>
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Role</th>
                <th>Action</th>
                <th>Resource</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td>{new Date(log.created_at).toLocaleTimeString()}</td>
                  <td>{log.actor_email}</td>
                  <td>{log.actor_role}</td>
                  <td>{log.action}</td>
                  <td>
                    {log.resource_type}#{log.resource_id}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
