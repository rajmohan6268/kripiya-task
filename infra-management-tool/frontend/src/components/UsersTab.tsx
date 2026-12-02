import { AuthUser, Persona, PortalUser, TeamQuota } from '../api/client';
import { ActionButton } from './ActionButton';

interface Props {
  user: AuthUser | null;
  users: PortalUser[];
  quotas: TeamQuota[];
  newUsername: string;
  setNewUsername: (v: string) => void;
  newName: string;
  setNewName: (v: string) => void;
  newEmail: string;
  setNewEmail: (v: string) => void;
  newTeamId: string;
  setNewTeamId: (v: string) => void;
  newRole: Persona;
  setNewRole: (v: Persona) => void;
  newPassword: string;
  setNewPassword: (v: string) => void;
  busyAction: string | null;
  onCreateUser: (e: React.FormEvent) => void;
  onUserUpdate: (id: string, patch: { role?: Persona; teamId?: string }) => void;
  onDeleteUser: (id: string) => void;
}

export function UsersTab({
  user,
  users,
  quotas,
  newUsername,
  setNewUsername,
  newName,
  setNewName,
  newEmail,
  setNewEmail,
  newTeamId,
  setNewTeamId,
  newRole,
  setNewRole,
  newPassword,
  setNewPassword,
  busyAction,
  onCreateUser,
  onUserUpdate,
  onDeleteUser,
}: Props) {
  if (user?.role !== 'admin') {
    return (
      <div className="card">
        <h3>Admin Access Required</h3>
        <p style={{ color: '#94a3b8' }}>
          Switch persona to <strong>Vikram (infra-admins → admin)</strong> or sign in as an admin
          via LDAP/SAML to manage portal users.
        </p>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <form className="card" onSubmit={onCreateUser}>
        <h3>Create Portal User</h3>
        <div className="form-grid">
          <label>
            Username
            <input
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="jdoe"
              required
            />
          </label>
          <label>
            Full Name
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Jane Doe"
              required
            />
          </label>
          <label>
            Email
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="jane@example.com"
              required
            />
          </label>
          <label>
            Team
            <select value={newTeamId} onChange={(e) => setNewTeamId(e.target.value)}>
              {quotas.map((q) => (
                <option key={q.team_id} value={q.team_id}>
                  {q.team_name} ({q.team_id})
                </option>
              ))}
            </select>
          </label>
          <label>
            Role (SAML/LDAP Group)
            <select value={newRole} onChange={(e) => setNewRole(e.target.value as Persona)}>
              <option value="requester">requester (developers)</option>
              <option value="approver">approver (infra-approvers)</option>
              <option value="admin">admin (infra-admins)</option>
            </select>
          </label>
          <label>
            Initial Password
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
          </label>
        </div>
        <div style={{ marginTop: 14 }}>
          <ActionButton
            type="submit"
            loading={busyAction === 'create-user'}
            loadingText="Creating User..."
          >
            Create User
          </ActionButton>
        </div>
      </form>

      <div className="card">
        <h3>Portal Users ({users.length})</h3>
        <table>
          <thead>
            <tr>
              <th>Username</th>
              <th>Name</th>
              <th>Email</th>
              <th>Team</th>
              <th>Role</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.username}</td>
                <td>{u.name}</td>
                <td>{u.email}</td>
                <td>
                  <select
                    value={u.team_id}
                    disabled={busyAction === `update-user-${u.id}` || busyAction === `delete-user-${u.id}`}
                    onChange={(e) => onUserUpdate(u.id, { teamId: e.target.value })}
                  >
                    {quotas.map((q) => (
                      <option key={q.team_id} value={q.team_id}>
                        {q.team_id}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    value={u.role}
                    disabled={busyAction === `update-user-${u.id}` || busyAction === `delete-user-${u.id}`}
                    onChange={(e) => onUserUpdate(u.id, { role: e.target.value as Persona })}
                  >
                    <option value="requester">requester</option>
                    <option value="approver">approver</option>
                    <option value="admin">admin</option>
                  </select>
                </td>
                <td>
                  <ActionButton
                    className="danger"
                    loading={busyAction === `delete-user-${u.id}`}
                    loadingText="Deleting..."
                    disabled={u.id === user.id || busyAction === `update-user-${u.id}`}
                    onClick={() => onDeleteUser(u.id)}
                  >
                    Delete
                  </ActionButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
