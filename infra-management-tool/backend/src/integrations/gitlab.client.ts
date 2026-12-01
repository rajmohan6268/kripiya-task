import { AppConfig } from '../config/env';

export interface PipelineTriggerInput {
  requestId: number;
  vmName: string;
  target: string;
  action: 'apply' | 'destroy';
  hcl: string;
}

export interface PipelineResult {
  pipelineId: string;
  pipelineUrl: string;
  provisionedIp: string;
}

export class GitLabClient {
  constructor(private readonly config: AppConfig) {}

  async runTerraformPipeline(input: PipelineTriggerInput): Promise<PipelineResult> {
    if (this.config.GITLAB_MODE === 'mock') {
      await new Promise((r) => setTimeout(r, 800));
      const pipelineId = `gl-${1000 + input.requestId}`;
      const lastOctet = 20 + (input.requestId % 200);
      const ip =
        input.target === 'aws' ? `10.10.2.${lastOctet}` : `192.168.50.${lastOctet}`;

      return {
        pipelineId,
        pipelineUrl: `${this.config.GITLAB_URL}/infra/terraform-runner/-/pipelines/${pipelineId}`,
        provisionedIp: ip,
      };
    }

    const { GITLAB_URL, GITLAB_PROJECT_ID, GITLAB_TRIGGER_TOKEN, GITLAB_PRIVATE_TOKEN, GITLAB_REF } =
      this.config;
    if (!GITLAB_PROJECT_ID || !GITLAB_TRIGGER_TOKEN || !GITLAB_PRIVATE_TOKEN) {
      throw new Error(
        'GitLab live mode requires GITLAB_PROJECT_ID, GITLAB_TRIGGER_TOKEN, and GITLAB_PRIVATE_TOKEN',
      );
    }

    const baseUrl = GITLAB_URL.replace(/\/$/, '');
    const triggerRes = await fetch(
      `${baseUrl}/api/v4/projects/${encodeURIComponent(GITLAB_PROJECT_ID)}/trigger/pipeline`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: GITLAB_TRIGGER_TOKEN,
          ref: GITLAB_REF,
          variables: {
            TF_ACTION: input.action,
            VM_NAME: input.vmName,
            TARGET_PROVIDER: input.target,
            GENERATED_HCL_B64: Buffer.from(input.hcl, 'utf8').toString('base64'),
          },
        }),
      },
    );
    if (!triggerRes.ok) {
      throw new Error(`GitLab trigger failed (${triggerRes.status}): ${await triggerRes.text()}`);
    }
    const created = (await triggerRes.json()) as { id: number; web_url: string };

    // Poll pipeline up to ~5 minutes
    for (let attempt = 0; attempt < 60; attempt++) {
      await new Promise((r) => setTimeout(r, 5000));
      const statusRes = await fetch(
        `${baseUrl}/api/v4/projects/${encodeURIComponent(GITLAB_PROJECT_ID)}/pipelines/${created.id}`,
        { headers: { 'PRIVATE-TOKEN': GITLAB_PRIVATE_TOKEN } },
      );
      if (!statusRes.ok) continue;
      const pipeline = (await statusRes.json()) as { status: string };
      if (pipeline.status === 'success') {
        return {
          pipelineId: String(created.id),
          pipelineUrl: created.web_url,
          provisionedIp: '10.0.0.100',
        };
      }
      if (['failed', 'canceled', 'skipped'].includes(pipeline.status)) {
        throw new Error(`GitLab pipeline ${created.id} ended with status '${pipeline.status}'`);
      }
    }

    throw new Error(`GitLab pipeline ${created.id} timed out`);
  }
}
