import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import { AwxClient } from '../integrations/awx.client';
import { GitLabClient } from '../integrations/gitlab.client';
import { RequestRepository } from '../persistence/request.repository';
import { QuotaService } from '../quotas/quota.service';

export interface ProvisionJobData {
  requestId: number;
  action: 'provision' | 'destroy';
}

export const PROVISION_QUEUE_NAME = 'infra-provisioning';

export function createRedisConnection(redisUrl: string): IORedis {
  return new IORedis(redisUrl, { maxRetriesPerRequest: null });
}

export function createProvisionQueue(connection: IORedis): Queue<ProvisionJobData> {
  return new Queue<ProvisionJobData>(PROVISION_QUEUE_NAME, { connection });
}

export function createProvisionWorker(deps: {
  connection: IORedis;
  repository: RequestRepository;
  quotaService: QuotaService;
  gitlab: GitLabClient;
  awx: AwxClient;
}): Worker<ProvisionJobData> {
  const { connection, repository, quotaService, gitlab, awx } = deps;

  return new Worker<ProvisionJobData>(
    PROVISION_QUEUE_NAME,
    async (job) => {
      const { requestId, action } = job.data;
      const req = await repository.getRequest(requestId);
      if (!req) return;

      if (action === 'destroy') {
        try {
          await repository.updateStatus(requestId, { status: 'DESTROYING' });
          await repository.addEvent(
            requestId,
            'gitlab_destroy',
            'running',
            'Triggering GitLab Terraform destroy pipeline...',
          );
          await gitlab.runTerraformPipeline({
            requestId,
            vmName: req.vm_name,
            target: req.target,
            action: 'destroy',
            hcl: req.generated_hcl ?? '',
          });
          await quotaService.release({
            teamId: req.team_id,
            vcpu: req.vcpu,
            ramGb: req.ram_gb,
            diskGb: req.disk_gb,
          });
          await repository.updateStatus(requestId, { status: 'DESTROYED' });
          await repository.addEvent(
            requestId,
            'destroy_complete',
            'succeeded',
            'Infrastructure destroyed and team quota released.',
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          await repository.updateStatus(requestId, { status: 'FAILED' });
          await repository.addEvent(requestId, 'destroy_failed', 'failed', msg);
        }
        return;
      }

      try {
        await repository.updateStatus(requestId, { status: 'PROVISIONING' });
        await repository.addEvent(
          requestId,
          'gitlab_ci',
          'running',
          `Triggering GitLab CI Terraform pipeline for ${req.target.toUpperCase()}...`,
        );

        const pipeline = await gitlab.runTerraformPipeline({
          requestId,
          vmName: req.vm_name,
          target: req.target,
          action: 'apply',
          hcl: req.generated_hcl ?? '',
        });

        await repository.updateStatus(requestId, {
          status: 'CONFIGURING',
          gitlab_pipeline_id: pipeline.pipelineId,
          gitlab_pipeline_url: pipeline.pipelineUrl,
          provisioned_ip: pipeline.provisionedIp,
        });
        await repository.addEvent(
          requestId,
          'gitlab_ci',
          'succeeded',
          `Terraform apply succeeded (Pipeline ${pipeline.pipelineId}, IP ${pipeline.provisionedIp}).`,
        );

        await repository.addEvent(
          requestId,
          'awx_job',
          'running',
          `Launching AWX post-provisioning playbook on ${pipeline.provisionedIp}...`,
        );
        const awxJob = await awx.runPostProvisionJob({
          requestId,
          vmName: req.vm_name,
          targetIp: pipeline.provisionedIp,
          os: req.os,
          environment: req.environment,
        });

        await repository.updateStatus(requestId, {
          status: 'COMPLETED',
          awx_job_id: awxJob.jobId,
          awx_job_url: awxJob.jobUrl,
        });
        await repository.addEvent(
          requestId,
          'awx_job',
          'succeeded',
          `AWX job ${awxJob.jobId} completed. Resource is ready.`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await repository.updateStatus(requestId, { status: 'FAILED' });
        await repository.addEvent(requestId, 'orchestration', 'failed', msg);
        await quotaService.release({
          teamId: req.team_id,
          vcpu: req.vcpu,
          ramGb: req.ram_gb,
          diskGb: req.disk_gb,
        });
      }
    },
    { connection, concurrency: 3 },
  );
}
