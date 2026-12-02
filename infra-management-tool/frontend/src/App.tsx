import { useEffect, useState } from 'react';
import {
  api,
  ApprovalMode,
  ApprovalPolicy,
  AuditLogEntry,
  AuthUser,
  CatalogBlueprint,
  InfraRequest,
  Persona,
  PortalUser,
  RequestEvent,
  TeamQuota,
} from './api/client';
import { ActionButton } from './components/ActionButton';
import { ApprovalsTab } from './components/ApprovalsTab';
import { CatalogTab } from './components/CatalogTab';
import { LoginScreen } from './components/LoginScreen';
import { QuotasTab } from './components/QuotasTab';
import { RequestsTab } from './components/RequestsTab';
import { UsersTab } from './components/UsersTab';

type Tab = 'catalog' | 'requests' | 'approvals' | 'quotas' | 'users';

export default function App() {
  const [persona] = useState<Persona>('requester');
  const [token, setToken] = useState<string | null>(() =>
    localStorage.getItem('infra_portal_token'),
  );
  const [ldapUser, setLdapUser] = useState('ananya');
  const [ldapPass, setLdapPass] = useState('password123');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [users, setUsers] = useState<PortalUser[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [policies, setPolicies] = useState<ApprovalPolicy[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newTeamId, setNewTeamId] = useState('platform-dev');
  const [newRole, setNewRole] = useState<Persona>('requester');
  const [newPassword, setNewPassword] = useState('password123');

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
  const [leaseHours, setLeaseHours] = useState<number | null>(168);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(false);
  const [banner, setBanner] = useState<{ type: 'info' | 'error'; text: string } | null>(null);

  async function refreshAll(showLoader = false) {
    if (!token) return;
    if (showLoader) setInitialLoading(true);
    try {
      const [me, cat, q, reqs, polRes] = await Promise.all([
        api.getMe(persona, token),
        api.getCatalog(persona, token),
        api.getQuotas(persona, token),
        api.getRequests(persona, token),
        api.listApprovalPolicies(persona, token),
      ]);
      setUser(me);
      setBlueprints(cat.blueprints);
      setQuotas(q.quotas);
      setRequests(reqs.requests);
      setPolicies(polRes.policies);
      if (me.role === 'admin') {
        const [uRes, aRes] = await Promise.all([
          api.listUsers(persona, token),
          api.listAuditLogs(persona, token),
        ]);
        setUsers(uRes.users);
        setAuditLogs(aRes.logs);
      } else {
        setUsers([]);
        setAuditLogs([]);
      }
      if (!selectedBlueprint && cat.blueprints.length > 0) {
        selectBlueprint(cat.blueprints[0]);
      }
      if (selectedReq) {
        setSelectedReq(await api.getRequestDetail(persona, selectedReq.request.id, token));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.toLowerCase().includes('unauthorized') || message.toLowerCase().includes('logged out')) {
        localStorage.removeItem('infra_portal_token');
        setToken(null);
        setUser(null);
      }
      setBanner({ type: 'error', text: message });
    } finally {
      if (showLoader) setInitialLoading(false);
    }
  }

  useEffect(() => {
    refreshAll(true);
  }, [token]);

  useEffect(() => {
    const hasInFlight = requests.some((r) =>
      ['PROVISIONING', 'CONFIGURING', 'DESTROYING'].includes(r.status),
    );
    if (!hasInFlight) return;
    const timer = setInterval(() => refreshAll(false), 1500);
    return () => clearInterval(timer);
  }, [requests, token, selectedReq?.request.id]);

  function selectBlueprint(bp: CatalogBlueprint) {
    setSelectedBlueprint(bp);
    setVcpu(bp.default_vcpu);
    setRamGb(bp.default_ram_gb);
    setDiskGb(bp.default_disk_gb);
    setOs(bp.os_options[0] ?? 'Ubuntu 24.04 LTS');
  }

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBlueprint || busyAction) return;
    setBanner(null);
    setBusyAction('submit-request');
    try {
      const res = await api.createRequest(
        persona,
        { blueprintId: selectedBlueprint.id, vmName, environment, vcpu, ramGb, diskGb, os, leaseHours },
        token,
      );
      setBanner({
        type: 'info',
        text: `Request #${res.request.id} (${res.request.vm_name}) created with status ${res.request.status}.`,
      });
      setTab('requests');
      setSelectedReq(await api.getRequestDetail(persona, res.request.id, token));
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleInspect(id: number) {
    if (busyAction) return;
    setBusyAction(`inspect-${id}`);
    try {
      setSelectedReq(await api.getRequestDetail(persona, id, token));
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleApprove(id: number) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction(`approve-${id}`);
    try {
      await api.approveRequest(persona, id, token);
      setBanner({ type: 'info', text: `Request #${id} approved and queued for provisioning.` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReject(id: number) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction(`reject-${id}`);
    try {
      await api.rejectRequest(persona, id, 'Does not meet cost/sizing policy', token);
      setBanner({ type: 'info', text: `Request #${id} rejected and quota released.` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDestroy(id: number) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction(`destroy-${id}`);
    try {
      await api.destroyRequest(persona, id, token);
      setBanner({ type: 'info', text: `Destroy pipeline triggered for Request #${id}.` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRenewLease(id: number) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction(`renew-${id}`);
    try {
      await api.renewLease(persona, id, 72, token);
      setBanner({ type: 'info', text: `Lease extended by +72 hours for Request #${id}.` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLdapLogin(e: React.FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBanner(null);
    setBusyAction('login');
    try {
      const res = await api.ldapLogin(ldapUser, ldapPass);
      localStorage.setItem('infra_portal_token', res.token);
      setToken(res.token);
      setBanner({ type: 'info', text: `Signed in via LDAP as ${res.user.name} (role: ${res.user.role}).` });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSamlLogin(email: string, groupDn: string) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction('saml');
    const sampleXml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol"><saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"><saml:Subject><saml:NameID>${email}</saml:NameID></saml:Subject><saml:AttributeStatement><saml:Attribute Name="memberOf"><saml:AttributeValue>${groupDn}</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion></samlp:Response>`;
    try {
      const res = await api.samlCallback(sampleXml);
      localStorage.setItem('infra_portal_token', res.token);
      setToken(res.token);
      setBanner({ type: 'info', text: `Signed in via SAML 2.0 Assertion as ${res.user.email} (role: ${res.user.role}).` });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLogout() {
    if (busyAction) return;
    setBusyAction('logout');
    try {
      await api.logout(persona, token);
    } catch {
      // Ignore if token was already expired
    } finally {
      localStorage.removeItem('infra_portal_token');
      setToken(null);
      setUser(null);
      setBusyAction(null);
      setBanner({ type: 'info', text: 'Signed out and session token revoked.' });
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    if (busyAction) return;
    setBanner(null);
    setBusyAction('create-user');
    try {
      await api.createUser(
        persona,
        { username: newUsername, name: newName, email: newEmail, teamId: newTeamId, role: newRole, password: newPassword },
        token,
      );
      setNewUsername('');
      setNewName('');
      setNewEmail('');
      setBanner({ type: 'info', text: `User '${newUsername}' created.` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUserUpdate(id: string, patch: { role?: Persona; teamId?: string }) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction(`update-user-${id}`);
    try {
      await api.updateUser(persona, id, patch, token);
      setBanner({ type: 'info', text: `Updated user ${id}.` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteUser(id: string) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction(`delete-user-${id}`);
    try {
      await api.deleteUser(persona, id, token);
      setBanner({ type: 'info', text: `Deleted user ${id}.` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUpdatePolicy(
    id: number,
    patch: { mode?: ApprovalMode; max_auto_vcpu?: number; max_auto_ram_gb?: number; enabled?: boolean },
  ) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction(`update-policy-${id}`);
    try {
      const res = await api.updateApprovalPolicy(persona, id, patch, token);
      setBanner({ type: 'info', text: `Updated '${res.policy.environment}' approval policy (${res.policy.mode}).` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCreateTeam(body: {
    team_id: string;
    team_name: string;
    max_vms: number;
    max_vcpu: number;
    max_ram_gb: number;
    max_disk_gb: number;
  }): Promise<boolean> {
    if (busyAction) return false;
    setBanner(null);
    setBusyAction('create-team');
    try {
      await api.createTeam(persona, body, token);
      setBanner({ type: 'info', text: `Team '${body.team_name}' (${body.team_id}) created.` });
      await refreshAll(false);
      return true;
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
      return false;
    } finally {
      setBusyAction(null);
    }
  }

  async function handleUpdateQuota(
    teamId: string,
    patch: {
      team_name?: string;
      max_vms?: number;
      max_vcpu?: number;
      max_ram_gb?: number;
      max_disk_gb?: number;
    },
  ) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction(`update-quota-${teamId}`);
    try {
      await api.updateQuota(persona, teamId, patch, token);
      setBanner({ type: 'info', text: `Updated quota limits for team '${teamId}'.` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDeleteTeam(teamId: string) {
    if (busyAction) return;
    setBanner(null);
    setBusyAction(`delete-team-${teamId}`);
    try {
      await api.deleteTeam(persona, teamId, token);
      setBanner({ type: 'info', text: `Deleted team '${teamId}'.` });
      await refreshAll(false);
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyAction(null);
    }
  }

  const pendingApprovals = requests.filter((r) => r.status === 'PENDING_APPROVAL');

  if (!token) {
    return (
      <LoginScreen
        ldapUser={ldapUser}
        setLdapUser={setLdapUser}
        ldapPass={ldapPass}
        setLdapPass={setLdapPass}
        busyAction={busyAction}
        banner={banner}
        onLdapLogin={handleLdapLogin}
        onSamlLogin={handleSamlLogin}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <h1>InfraPortal — Self-Service Infrastructure</h1>
          <p>Proxmox VE &amp; Public Cloud provisioning via Terraform, GitLab CI, and AWX</p>
        </div>
        <div className="persona-box">
          {user && (
            <span>
              <strong>{user.name}</strong> ({user.authSource})
            </span>
          )}
          {user && <span className="badge">{user.role}</span>}
          <ActionButton
            type="button"
            className="danger"
            loading={busyAction === 'logout'}
            loadingText="Logging out..."
            onClick={handleLogout}
          >
            Logout
          </ActionButton>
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
        <button className={`tab ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
          Users (Admin)
        </button>
      </nav>

      {banner && <div className={`alert ${banner.type}`}>{banner.text}</div>}
      {initialLoading && <div className="alert info">Loading portal data...</div>}

      {tab === 'catalog' && (
        <CatalogTab
          blueprints={blueprints}
          policies={policies}
          selectedBlueprint={selectedBlueprint}
          onSelectBlueprint={selectBlueprint}
          vmName={vmName}
          setVmName={setVmName}
          environment={environment}
          setEnvironment={setEnvironment}
          os={os}
          setOs={setOs}
          vcpu={vcpu}
          setVcpu={setVcpu}
          ramGb={ramGb}
          setRamGb={setRamGb}
          diskGb={diskGb}
          setDiskGb={setDiskGb}
          leaseHours={leaseHours}
          setLeaseHours={setLeaseHours}
          busyAction={busyAction}
          onSubmit={handleSubmitRequest}
        />
      )}

      {tab === 'requests' && (
        <RequestsTab
          requests={requests}
          selectedReq={selectedReq}
          busyAction={busyAction}
          onInspect={handleInspect}
          onDestroy={handleDestroy}
          onRenew={handleRenewLease}
        />
      )}

      {tab === 'approvals' && (
        <ApprovalsTab
          pendingApprovals={pendingApprovals}
          policies={policies}
          role={user?.role ?? persona}
          busyAction={busyAction}
          onApprove={handleApprove}
          onReject={handleReject}
          onUpdatePolicy={handleUpdatePolicy}
        />
      )}

      {tab === 'quotas' && (
        <QuotasTab
          user={user}
          quotas={quotas}
          auditLogs={auditLogs}
          busyAction={busyAction}
          onCreateTeam={handleCreateTeam}
          onUpdateQuota={handleUpdateQuota}
          onDeleteTeam={handleDeleteTeam}
        />
      )}

      {tab === 'users' && (
        <UsersTab
          user={user}
          users={users}
          quotas={quotas}
          newUsername={newUsername}
          setNewUsername={setNewUsername}
          newName={newName}
          setNewName={setNewName}
          newEmail={newEmail}
          setNewEmail={setNewEmail}
          newTeamId={newTeamId}
          setNewTeamId={setNewTeamId}
          newRole={newRole}
          setNewRole={setNewRole}
          newPassword={newPassword}
          setNewPassword={setNewPassword}
          busyAction={busyAction}
          onCreateUser={handleCreateUser}
          onUserUpdate={handleUserUpdate}
          onDeleteUser={handleDeleteUser}
        />
      )}
    </div>
  );
}
