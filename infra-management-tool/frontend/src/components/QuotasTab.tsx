import { AuditLogEntry, AuthUser, TeamQuota } from '../api/client';

interface Props {
  user: AuthUser | null;
  quotas: TeamQuota[];
  auditLogs: AuditLogEntry[];
  ldapUser: string;
  setLdapUser: (v: string) => void;
  ldapPass: string;
  setLdapPass: (v: string) => void;
  token: string | null;
  onLdapLogin: (e: React.FormEvent) => void;
  onSampleSaml: () => void;
  onClearToken: () => void;
}

export function QuotasTab({
  user,
  quotas,
  auditLogs,
  ldapUser,
  setLdapUser,
  ldapPass,
  setLdapPass,
  token,
  onLdapLogin,
  onSampleSaml,
  onClearToken,
}: Props) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <h3>Active SAML / LDAP Session</h3>
        {user && (
          <div style={{ fontSize: 13, marginBottom: 12 }}>
            <div>
              <strong>User:</strong> {user.name} ({user.email}) · <strong>Role:</strong>{' '}
              <span className="badge">{user.role}</span> · <strong>Auth Source:</strong>{' '}
              {user.authSource ?? 'saml-mock'}
            </div>
            <div style={{ color: '#94a3b8', marginTop: 6 }}>
              <strong>Groups:</strong> {user.groups.join(', ')}
            </div>
          </div>
        )}
        <form onSubmit={onLdapLogin} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <input
            value={ldapUser}
            onChange={(e) => setLdapUser(e.target.value)}
            placeholder="LDAP username (rajmohan/ananya/vikram)"
          />
          <input
            type="password"
            value={ldapPass}
            onChange={(e) => setLdapPass(e.target.value)}
            placeholder="Password (password123)"
          />
          <button type="submit">Sign In via LDAP</button>
          <button type="button" className="secondary" onClick={onSampleSaml}>
            Test SAML 2.0 Assertion (Admin)
          </button>
          {token && (
            <button type="button" className="danger" onClick={onClearToken}>
              Clear Bearer Token
            </button>
          )}
        </form>
      </div>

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

      {user?.role === 'admin' && auditLogs.length > 0 && (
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
