import { Injectable } from '@nestjs/common';
// PROCESSING versions in MongoDB are the durable queue. The separate worker polls
// and atomically leases them, so an external Redis service is unnecessary.
@Injectable()
export class ImageJobs {
  async enqueue(_versionId: string): Promise<void> {}
}
