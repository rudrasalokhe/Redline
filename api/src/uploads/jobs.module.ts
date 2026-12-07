import { Module } from '@nestjs/common';
import { ImageJobs } from './jobs.service';
@Module({ providers: [ImageJobs], exports: [ImageJobs] })
export class JobsModule {}
