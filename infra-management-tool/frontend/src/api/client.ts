const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3200";

export type Persona = "requester" | "approver" | "admin";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  teamId: string;
  groups: string[];
  role: Persona;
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

async function apiFetch<T>(
  path: string,
  persona: Persona,
  init?: RequestInit,
): Promise<T> {
  const headers: Record<string, string> = {
    "x-demo-user": persona,
  };
  if (init?.body !== undefined) {
    headers["Content-Type"] = "application/json";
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
    throw new Error(
      data.message ?? data.error ?? `Request failed (${res.status})`,
    );
  }
  return data as T;
}

export const api = {
  getMe: (p: Persona) => apiFetch<AuthUser>("/api/me", p),
  getCatalog: (p: Persona) =>
    apiFetch<{ blueprints: CatalogBlueprint[] }>("/api/catalog", p),
  getQuotas: (p: Persona) =>
    apiFetch<{ quotas: TeamQuota[] }>("/api/quotas", p),
  getRequests: (p: Persona) =>
    apiFetch<{ requests: InfraRequest[] }>("/api/requests", p),
  getRequestDetail: (p: Persona, id: number) =>
    apiFetch<{ request: InfraRequest; events: RequestEvent[] }>(
      `/api/requests/${id}`,
      p,
    ),
  createRequest: (
    p: Persona,
    body: {
      blueprintId: string;
      vmName: string;
      environment: "dev" | "staging" | "prod";
      vcpu: number;
      ramGb: number;
      diskGb: number;
      os: string;
    },
  ) =>
    apiFetch<{ request: InfraRequest }>("/api/requests", p, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  approveRequest: (p: Persona, id: number) =>
    apiFetch(`/api/requests/${id}/approve`, p, { method: "POST" }),
  rejectRequest: (p: Persona, id: number, reason: string) =>
    apiFetch(`/api/requests/${id}/reject`, p, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  destroyRequest: (p: Persona, id: number) =>
    apiFetch(`/api/requests/${id}/destroy`, p, { method: "POST" }),
};
