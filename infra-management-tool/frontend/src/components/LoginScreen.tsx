interface Props {
  ldapUser: string;
  setLdapUser: (v: string) => void;
  ldapPass: string;
  setLdapPass: (v: string) => void;
  banner: { type: 'info' | 'error'; text: string } | null;
  onLdapLogin: (e: React.FormEvent) => void;
  onSamlLogin: (email: string, groupDn: string) => void;
}

export function LoginScreen({
  ldapUser,
  setLdapUser,
  ldapPass,
  setLdapPass,
  banner,
  onLdapLogin,
  onSamlLogin,
}: Props) {
  return (
    <div className="app-shell" style={{ maxWidth: 480, marginTop: 48 }}>
      <div className="card">
        <h1 style={{ marginTop: 0, fontSize: 22 }}>InfraPortal Sign In</h1>
        <p style={{ color: '#94a3b8', fontSize: 13, marginBottom: 18 }}>
          Authenticate via LDAP or SAML 2.0 to access the Self-Service Infrastructure Portal.
        </p>

        {banner && <div className={`alert ${banner.type}`}>{banner.text}</div>}

        <form onSubmit={onLdapLogin} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label>
            LDAP Username or Email
            <input
              value={ldapUser}
              onChange={(e) => setLdapUser(e.target.value)}
              placeholder="rajmohan / ananya / vikram"
              required
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={ldapPass}
              onChange={(e) => setLdapPass(e.target.value)}
              placeholder="password123"
              required
            />
          </label>
          <button type="submit">Sign In with LDAP</button>
        </form>

        <hr style={{ borderColor: '#334155', margin: '20px 0' }} />

        <div style={{ fontSize: 13, color: '#94a3b8', marginBottom: 10 }}>
          Or test <strong>SAML 2.0 Assertion</strong> SSO:
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className="secondary"
            onClick={() =>
              onSamlLogin('rajmohan@example.com', 'cn=developers,ou=groups,dc=example,dc=com')
            }
          >
            SAML SSO: Rajmohan (Requester)
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() =>
              onSamlLogin('ananya@example.com', 'cn=infra-approvers,ou=groups,dc=example,dc=com')
            }
          >
            SAML SSO: Ananya (Approver)
          </button>
          <button
            type="button"
            className="secondary"
            onClick={() =>
              onSamlLogin('vikram@example.com', 'cn=infra-admins,ou=groups,dc=example,dc=com')
            }
          >
            SAML SSO: Vikram (Admin)
          </button>
        </div>
      </div>
    </div>
  );
}
