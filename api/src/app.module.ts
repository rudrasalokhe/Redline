import { Module, Controller, Get } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaService } from './prisma.service';
import { PrismaModule } from './prisma.module';
import { AuthModule } from './auth/auth.module';
import { ProjectsModule } from './projects/projects.module';
import { ReviewModule } from './review/review.module';
import { UploadsModule } from './uploads/uploads.module';
import { SharingModule } from './sharing/sharing.module';
@Controller('health')
class HealthController {
  constructor(private readonly prisma: PrismaService) {}
  @Get() async health() {
    await this.prisma.$runCommandRaw({ ping: 1 });
    return { status: 'ok', database: 'connected' };
  }
}
@Module({ imports: [ConfigModule.forRoot({ isGlobal: true }), PrismaModule, AuthModule, ProjectsModule, ReviewModule, UploadsModule, SharingModule], controllers: [HealthController] })
export class AppModule {}
