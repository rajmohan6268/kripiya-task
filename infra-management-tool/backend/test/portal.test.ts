import { describe, expect, it } from "vitest";
import { FastifyRequest } from "fastify";
import {
  evaluateApprovalPolicy,
  requiresManualApproval,
} from "../src/approvals/policy";
import { hashPassword, verifyPassword } from "../src/auth/password";
import {
  mapGroupsToRole,
  parseSamlAssertionXml,
  resolveAuthUser,
  signSessionToken,
  verifySessionToken,
} from "../src/auth/rbac";
import { AppConfig, assertSafeProductionConfig } from "../src/config/env";
import { generateTerraformHcl } from "../src/terraform/hcl.generator";

const mockConfig: AppConfig = {
  PORT: 3200,
  LOG_LEVEL: "silent",
  DATABASE_URL: "postgresql://localhost:5434/test",
  REDIS_URL: "redis://localhost:6381",
  AUTH_MODE: "mock",
  SESSION_SECRET: "test-session-secret",
  SAML_REQUIRE_SIGNATURE: false,
  GITLAB_MODE: "mock",
  GITLAB_URL: "https://gitlab.example.com",
  GITLAB_REF: "main",
  AWX_MODE: "mock",
  AWX_URL: "https://awx.example.com",
  PROXMOX_ENDPOINT: "https://proxmox.example.local:8006/api2/json",
  PROXMOX_NODE: "pve-node-1",
  PROXMOX_STORAGE: "local-lvm",
  AWS_REGION: "us-east-1",
  AWS_SUBNET_ID: "subnet-12345",
};

describe("RBAC, SAML/LDAP Auth, Approval Policy & Terraform HCL Generation", () => {
  it("maps SAML/LDAP groups to portal RBAC roles", () => {
    expect(mapGroupsToRole(["cn=developers,ou=groups,dc=example,dc=com"])).toBe(
      "requester",
    );
    expect(
      mapGroupsToRole(["cn=infra-approvers,ou=groups,dc=example,dc=com"]),
    ).toBe("approver");
    expect(
      mapGroupsToRole(["cn=infra-admins,ou=groups,dc=example,dc=com"]),
    ).toBe("admin");
  });

  it("parses SAML 2.0 XML assertions and signs/verifies session tokens", () => {
    const samlXml = `
      <samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol">
        <saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">
          <saml:Subject><saml:NameID>ananya@example.com</saml:NameID></saml:Subject>
          <saml:AttributeStatement>
            <saml:Attribute Name="memberOf">
              <saml:AttributeValue>cn=infra-approvers,ou=groups,dc=example,dc=com</saml:AttributeValue>
            </saml:Attribute>
          </saml:AttributeStatement>
        </saml:Assertion>
      </samlp:Response>
    `;
    const parsed = parseSamlAssertionXml(samlXml);
    expect(parsed.email).toBe("ananya@example.com");
    expect(mapGroupsToRole(parsed.groups)).toBe("approver");

    const token = signSessionToken(
      {
        id: "saml-ananya",
        name: "ananya",
        email: parsed.email,
        teamId: "platform-dev",
        groups: parsed.groups,
        role: "approver",
        authSource: "saml",
      },
      mockConfig.SESSION_SECRET,
    );
    const verified = verifySessionToken(token, mockConfig.SESSION_SECRET);
    expect(verified?.role).toBe("approver");
    expect(verifySessionToken(token, "wrong-secret")).toBeNull();
  });

  it("disables x-demo-user fallback when AUTH_MODE is ldap", () => {
    const fakeReq = {
      headers: { "x-demo-user": "admin" },
    } as unknown as FastifyRequest;
    expect(resolveAuthUser(fakeReq, mockConfig)?.role).toBe("admin");
    expect(
      resolveAuthUser(fakeReq, { ...mockConfig, AUTH_MODE: "ldap" }),
    ).toBeNull();
  });

  it("hashes and verifies passwords with scrypt and enforces production SESSION_SECRET", () => {
    const hash = hashPassword("super-secret-123");
    expect(hash).toContain(":");
    expect(verifyPassword("super-secret-123", hash)).toBe(true);
    expect(verifyPassword("wrong-password", hash)).toBe(false);

    expect(() =>
      assertSafeProductionConfig({
        ...mockConfig,
        AUTH_MODE: "ldap",
        SESSION_SECRET: "dev-portal-session-secret-change-in-prod",
      }),
    ).toThrow();
  });

  it("enforces manual approval in prod or for large specs and evaluates configurable policies", () => {
    expect(requiresManualApproval("dev", 2, 4, true)).toBe(false);
    expect(requiresManualApproval("prod", 2, 4, true)).toBe(true);
    expect(requiresManualApproval("dev", 8, 16, true)).toBe(true);

    const thresholdPolicy = {
      id: 1,
      name: "Dev Threshold",
      environment: "dev",
      mode: "threshold" as const,
      max_auto_vcpu: 4,
      max_auto_ram_gb: 8,
      approver_role: "approver",
      enabled: true,
    };
    expect(
      evaluateApprovalPolicy(thresholdPolicy, "dev", 2, 4).requiresApproval,
    ).toBe(false);
    expect(
      evaluateApprovalPolicy(thresholdPolicy, "dev", 8, 4).requiresApproval,
    ).toBe(true);
    expect(
      evaluateApprovalPolicy(
        { ...thresholdPolicy, mode: "auto" },
        "prod",
        16,
        64,
      ).requiresApproval,
    ).toBe(false);
    expect(
      evaluateApprovalPolicy(
        { ...thresholdPolicy, mode: "manual" },
        "dev",
        1,
        1,
      ).requiresApproval,
    ).toBe(true);
  });

  it("generates valid Proxmox and AWS Terraform HCL", () => {
    const pveHcl = generateTerraformHcl(
      {
        requestId: 1,
        vmName: "pve-web-01",
        target: "proxmox",
        environment: "dev",
        vcpu: 2,
        ramGb: 4,
        diskGb: 40,
        os: "Ubuntu 24.04 LTS",
        ownerEmail: "rajmohan@example.com",
      },
      mockConfig,
    );
    expect(pveHcl).toContain("proxmox_virtual_environment_vm");
    expect(pveHcl).toContain("cores = 2");
    expect(pveHcl).toContain("dedicated = 4096");

    const awsHcl = generateTerraformHcl(
      {
        requestId: 2,
        vmName: "aws-api-01",
        target: "aws",
        environment: "prod",
        vcpu: 4,
        ramGb: 8,
        diskGb: 80,
        os: "Amazon Linux 2023",
        ownerEmail: "rajmohan@example.com",
      },
      mockConfig,
    );
    expect(awsHcl).toContain('resource "aws_instance"');
    expect(awsHcl).toContain('instance_type = "t3.large"');
  });
});
