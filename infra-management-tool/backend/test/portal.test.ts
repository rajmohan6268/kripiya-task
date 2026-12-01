import { describe, expect, it } from 'vitest';
import { requiresManualApproval } from '../src/approvals/policy';
import { mapGroupsToRole } from '../src/auth/rbac';
import { AppConfig } from '../src/config/env';
import { generateTerraformHcl } from '../src/terraform/hcl.generator';

const mockConfig: AppConfig = {
  PORT: 3200,
  LOG_LEVEL: 'silent',
  DATABASE_URL: 'postgresql://localhost:5434/test',
  REDIS_URL: 'redis://localhost:6381',
  AUTH_MODE: 'mock',
  GITLAB_MODE: 'mock',
  GITLAB_URL: 'https://gitlab.example.com',
  GITLAB_REF: 'main',
  AWX_MODE: 'mock',
  AWX_URL: 'https://awx.example.com',
  PROXMOX_ENDPOINT: 'https://proxmox.example.local:8006/api2/json',
  PROXMOX_NODE: 'pve-node-1',
  PROXMOX_STORAGE: 'local-lvm',
  AWS_REGION: 'us-east-1',
  AWS_SUBNET_ID: 'subnet-12345',
};

describe('RBAC, Approval Policy & Terraform HCL Generation', () => {
  it('maps SAML/LDAP groups to portal RBAC roles', () => {
    expect(mapGroupsToRole(['cn=developers,ou=groups,dc=example,dc=com'])).toBe('requester');
    expect(mapGroupsToRole(['cn=infra-approvers,ou=groups,dc=example,dc=com'])).toBe('approver');
    expect(mapGroupsToRole(['cn=infra-admins,ou=groups,dc=example,dc=com'])).toBe('admin');
  });

  it('enforces manual approval in prod or for large specs', () => {
    expect(requiresManualApproval('dev', 2, 4, true)).toBe(false);
    expect(requiresManualApproval('prod', 2, 4, true)).toBe(true);
    expect(requiresManualApproval('dev', 8, 16, true)).toBe(true);
  });

  it('generates valid Proxmox and AWS Terraform HCL', () => {
    const pveHcl = generateTerraformHcl(
      {
        requestId: 1,
        vmName: 'pve-web-01',
        target: 'proxmox',
        environment: 'dev',
        vcpu: 2,
        ramGb: 4,
        diskGb: 40,
        os: 'Ubuntu 24.04 LTS',
        ownerEmail: 'rajmohan@example.com',
      },
      mockConfig,
    );
    expect(pveHcl).toContain('proxmox_virtual_environment_vm');
    expect(pveHcl).toContain('cores = 2');
    expect(pveHcl).toContain('dedicated = 4096');

    const awsHcl = generateTerraformHcl(
      {
        requestId: 2,
        vmName: 'aws-api-01',
        target: 'aws',
        environment: 'prod',
        vcpu: 4,
        ramGb: 8,
        diskGb: 80,
        os: 'Amazon Linux 2023',
        ownerEmail: 'rajmohan@example.com',
      },
      mockConfig,
    );
    expect(awsHcl).toContain('resource "aws_instance"');
    expect(awsHcl).toContain('instance_type = "t3.large"');
  });
});
