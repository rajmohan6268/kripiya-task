const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3200';

export type Persona = 'requester' | 'approver' | 'admin';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  teamId: string;
  groups: string[];
  role: Persona;
  authSource?: 'saml-mock' | 'saml' | 'ldap';
}

export interface CatalogBlueprint {
  id: string;
  name: string;
  target: string;
  description: string;
  default_vcpu: number;
  default_ram_gb: number;
  default_disk_gb: number;
  os_options: string[];
  requires_approval_in_prod: boolean;
}

export interface TeamQuota {
  team_id: string;
  team_name: string;
  max_vms: number;
  used_vms: number;
  max_vcpu: number;
  used_vcpu: number;
  max_ram_gb: number;
  used_ram_gb: number;
  max_disk_gb: number;
  used_disk_gb: number;
}

export interface InfraRequest {
  id: number;
  blueprint_id: string;
  team_id: string;
  requester_email: string;
  vm_name: string;
  environment: string;
  target: string;
  vcpu: number;
  ram_gb: number;
  disk_gb: number;
  os: string;
  status: string;
  generated_hcl: string | null;
  gitlab_pipeline_id: string | null;
  awx_job_id: string | null;
  provisioned_ip: string | null;
  lease_hours: number | null;
  expires_at: string | null;
  rejection_reason: string | null;
  created_at: string;
}

export interface RequestEvent {
  id: number;
  stage: string;
  status: string;
  message: string;
  created_at: string;
}

export interface PortalUser {
  id: string;
  username: string;
  name: string;
  email: string;
  team_id: string;
  groups: string[];
  role: Persona;
}

export interface AuditLogEntry {
  id: number;
  actor_email: string;
  actor_role: string;
  action: string;
  resource_type: string;
  resource_id: string;
  created_at: string;
}

export type ApprovalMode = 'auto' | 'threshold' | 'manual';

export interface ApprovalPolicy {
  id: number;
  name: string;
  environment: string;
  mode: ApprovalMode;
  max_auto_vcpu: number;
  max_auto_ram_gb: number;
  approver_role: string;
  enabled: boolean;
}

const FIELD_LABELS: Record<string, string> = {
  username: 'Username',
  name: 'Full Name',
  email: 'Email address',
  password: 'Password',
  vmName: 'VM Hostname',
  vcpu: 'vCPU',
  ramGb: 'RAM (GB)',
  diskGb: 'Disk (GB)',
  max_vms: 'Max VMs',
  max_vcpu: 'Max vCPU',
  max_ram_gb: 'Max RAM (GB)',
  max_disk_gb: 'Max Disk (GB)',
  team_id: 'Team ID',
  team_name: 'Team Name',
};

function formatIssue(issue: { path?: Array<string | number>; message?: string }): string {
  const rawField = issue.path?.[0] ? String(issue.path[0]) : '';
  const label = FIELD_LABELS[rawField] ?? rawField;
  const msg = (issue.message ?? 'Invalid value')
    .replace(/^String must contain at least (\d+) character\(s\)$/, 'must be at least $1 characters')
    .replace(/^String must contain at most (\d+) character\(s\)$/, 'must be at most $1 characters')
    .replace(/^Invalid email$/, 'must be a valid email address');
  return label ? `${label} ${msg}.` : `${msg}.`;
}

async function apiFetch<T>(
  path: string,
  persona: Persona,
  init?: RequestInit,
  token?: string | null,
): Promise<T> {
  const headers: Record<string, string> = {
    'x-demo-user': persona,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      ...headers,
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    if (Array.isArray(data.issues) && data.issues.length > 0) {
      const details = data.issues.map(formatIssue).join(' ');
      throw new Error(details);
    }
    throw new Error(data.message ?? data.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  ldapLogin: (username: string, password: string) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/ldap/login', 'requester', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  samlCallback: (samlResponse: string) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/saml/callback', 'requester', {
      method: 'POST',
      body: JSON.stringify({ samlResponse }),
    }),
  logout: (p: Persona, token?: string | null) =>
    apiFetch<{ ok: boolean }>('/api/auth/logout', p, { method: 'POST' }, token),
  getMe: (p: Persona, token?: string | null) => apiFetch<AuthUser>('/api/me', p, undefined, token),
  getCatalog: (p: Persona, token?: string | null) =>
    apiFetch<{ blueprints: CatalogBlueprint[] }>('/api/catalog', p, undefined, token),
  getQuotas: (p: Persona, token?: string | null) =>
    apiFetch<{ quotas: TeamQuota[] }>('/api/quotas', p, undefined, token),
  createTeam: (
    p: Persona,
    body: {
      team_id: string;
      team_name: string;
      max_vms: number;
      max_vcpu: number;
      max_ram_gb: number;
      max_disk_gb: number;
    },
    token?: string | null,
  ) =>
    apiFetch<{ team: TeamQuota }>(
      '/api/teams',
      p,
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),
  updateQuota: (
    p: Persona,
    teamId: string,
    body: {
      team_name?: string;
      max_vms?: number;
      max_vcpu?: number;
      max_ram_gb?: number;
      max_disk_gb?: number;
    },
    token?: string | null,
  ) =>
    apiFetch<{ quota: TeamQuota }>(
      `/api/quotas/${teamId}`,
      p,
      { method: 'PATCH', body: JSON.stringify(body) },
      token,
    ),
  deleteTeam: (p: Persona, teamId: string, token?: string | null) =>
    apiFetch(`/api/teams/${teamId}`, p, { method: 'DELETE' }, token),
  getRequests: (p: Persona, token?: string | null, limit = 25, offset = 0) =>
    apiFetch<{ requests: InfraRequest[]; total: number }>(
      `/api/requests?limit=${limit}&offset=${offset}`,
      p,
      undefined,
      token,
    ),
  listAuditLogs: (p: Persona, token?: string | null) =>
    apiFetch<{ logs: AuditLogEntry[] }>('/api/audit-logs', p, undefined, token),
  listApprovalPolicies: (p: Persona, token?: string | null) =>
    apiFetch<{ policies: ApprovalPolicy[] }>('/api/approval-policies', p, undefined, token),
  updateApprovalPolicy: (
    p: Persona,
    id: number,
    body: {
      mode?: ApprovalMode;
      max_auto_vcpu?: number;
      max_auto_ram_gb?: number;
      enabled?: boolean;
    },
    token?: string | null,
  ) =>
    apiFetch<{ policy: ApprovalPolicy }>(
      `/api/approval-policies/${id}`,
      p,
      { method: 'PATCH', body: JSON.stringify(body) },
      token,
    ),
  getRequestDetail: (p: Persona, id: number, token?: string | null) =>
    apiFetch<{ request: InfraRequest; events: RequestEvent[] }>(
      `/api/requests/${id}`,
      p,
      undefined,
      token,
    ),
  createRequest: (
    p: Persona,
    body: {
      blueprintId: string;
      vmName: string;
      environment: 'dev' | 'staging' | 'prod';
      vcpu: number;
      ramGb: number;
      diskGb: number;
      os: string;
      leaseHours: number | null;
    },
    token?: string | null,
  ) =>
    apiFetch<{ request: InfraRequest }>(
      '/api/requests',
      p,
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),
  approveRequest: (p: Persona, id: number, token?: string | null) =>
    apiFetch(`/api/requests/${id}/approve`, p, { method: 'POST' }, token),
  rejectRequest: (p: Persona, id: number, reason: string, token?: string | null) =>
    apiFetch(
      `/api/requests/${id}/reject`,
      p,
      { method: 'POST', body: JSON.stringify({ reason }) },
      token,
    ),
  destroyRequest: (p: Persona, id: number, token?: string | null) =>
    apiFetch(`/api/requests/${id}/destroy`, p, { method: 'POST' }, token),
  renewLease: (p: Persona, id: number, hours = 72, token?: string | null) =>
    apiFetch<{ request: InfraRequest }>(
      `/api/requests/${id}/renew`,
      p,
      { method: 'POST', body: JSON.stringify({ hours }) },
      token,
    ),
  listUsers: (p: Persona, token?: string | null) =>
    apiFetch<{ users: PortalUser[] }>('/api/users', p, undefined, token),
  createUser: (
    p: Persona,
    body: {
      username: string;
      name: string;
      email: string;
      teamId: string;
      role: Persona;
      password?: string;
    },
    token?: string | null,
  ) =>
    apiFetch<{ user: PortalUser }>(
      '/api/users',
      p,
      { method: 'POST', body: JSON.stringify(body) },
      token,
    ),
  updateUser: (
    p: Persona,
    id: string,
    body: { name?: string; teamId?: string; role?: Persona },
    token?: string | null,
  ) =>
    apiFetch<{ user: PortalUser }>(
      `/api/users/${id}`,
      p,
      { method: 'PATCH', body: JSON.stringify(body) },
      token,
    ),
  deleteUser: (p: Persona, id: string, token?: string | null) =>
    apiFetch(`/api/users/${id}`, p, { method: 'DELETE' }, token),
};
