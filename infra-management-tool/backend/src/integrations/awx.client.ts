import { AppConfig } from '../config/env';

export interface AwxJobInput {
  requestId: number;
  vmName: string;
  targetIp: string;
  os: string;
  environment: string;
}

export interface AwxJobResult {
  jobId: string;
  jobUrl: string;
}

export class AwxClient {
  constructor(private readonly config: AppConfig) {}

  async runPostProvisionJob(input: AwxJobInput): Promise<AwxJobResult> {
    if (this.config.AWX_MODE === 'mock') {
      await new Promise((r) => setTimeout(r, 700));
      const jobId = `awx-${5000 + input.requestId}`;
      return {
        jobId,
        jobUrl: `${this.config.AWX_URL}/#/jobs/playbook/${jobId}/output`,
      };
    }

    const { AWX_URL, AWX_TOKEN, AWX_JOB_TEMPLATE_ID } = this.config;
    if (!AWX_TOKEN || !AWX_JOB_TEMPLATE_ID) {
      throw new Error('AWX live mode requires AWX_TOKEN and AWX_JOB_TEMPLATE_ID');
    }

    const baseUrl = AWX_URL.replace(/\/$/, '');
    const launchRes = await fetch(
      `${baseUrl}/api/v2/job_templates/${encodeURIComponent(AWX_JOB_TEMPLATE_ID)}/launch/`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${AWX_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          extra_vars: {
            target_host: input.targetIp,
            vm_name: input.vmName,
            os_family: input.os,
            environment: input.environment,
          },
        }),
      },
    );
    if (!launchRes.ok) {
      throw new Error(`AWX launch failed (${launchRes.status}): ${await launchRes.text()}`);
    }
    const launched = (await launchRes.json()) as { id: number; url: string };

    for (let attempt = 0; attempt < 60; attempt++) {
      await new Promise((r) => setTimeout(r, 5000));
      const statusRes = await fetch(`${baseUrl}/api/v2/jobs/${launched.id}/`, {
        headers: { Authorization: `Bearer ${AWX_TOKEN}` },
      });
      if (!statusRes.ok) continue;
      const job = (await statusRes.json()) as { status: string };
      if (job.status === 'successful') {
        return {
          jobId: String(launched.id),
          jobUrl: `${baseUrl}/#/jobs/playbook/${launched.id}/output`,
        };
      }
      if (['failed', 'error', 'canceled'].includes(job.status)) {
        throw new Error(`AWX job ${launched.id} ended with status '${job.status}'`);
      }
    }

    throw new Error(`AWX job ${launched.id} timed out`);
  }
}
