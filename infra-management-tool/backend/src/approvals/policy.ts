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
