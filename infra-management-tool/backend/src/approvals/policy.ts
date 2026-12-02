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
  updated_at?: string;
}

export function requiresManualApproval(
  environment: string,
  vcpu: number,
  ramGb: number,
  requiresApprovalInProd: boolean,
): boolean {
  if (environment.toLowerCase() === 'prod' && requiresApprovalInProd) {
    return true;
  }
  return vcpu > 4 || ramGb > 8;
}

export function evaluateApprovalPolicy(
  policy: ApprovalPolicy | null,
  environment: string,
  vcpu: number,
  ramGb: number,
): { requiresApproval: boolean; reason: string } {
  if (!policy || !policy.enabled) {
    return {
      requiresApproval: false,
      reason: `Auto-approved (no active approval gate for ${environment}).`,
    };
  }

  if (policy.mode === 'auto') {
    return {
      requiresApproval: false,
      reason: `Auto-approved by policy '${policy.name}'.`,
    };
  }

  if (policy.mode === 'manual') {
    return {
      requiresApproval: true,
      reason: `Manual approval required by policy '${policy.name}' (${environment}).`,
    };
  }

  const exceedsThreshold = vcpu > policy.max_auto_vcpu || ramGb > policy.max_auto_ram_gb;
  if (exceedsThreshold) {
    return {
      requiresApproval: true,
      reason: `Exceeds auto-approve threshold (${policy.max_auto_vcpu} vCPU / ${policy.max_auto_ram_gb} GB RAM) in '${policy.name}'.`,
    };
  }

  return {
    requiresApproval: false,
    reason: `Auto-approved within threshold (${policy.max_auto_vcpu} vCPU / ${policy.max_auto_ram_gb} GB RAM) of '${policy.name}'.`,
  };
}
