import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsOptional, IsUUID, IsString, MaxLength, MinLength, Matches } from 'class-validator';
import { ProjectRole } from '@prisma/client';
import { projectAccess, requireProject } from './access';
import { TeamService } from './team.service';
class RoleDto {
  @IsIn(['EDITOR', 'VIEWER']) role!: ProjectRole;
}
class MemberDto extends RoleDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim().toLowerCase() : value)
  @IsEmail() @MaxLength(254) email!: string;
}
import { ActivityService } from './activity.service';
class ActivityQuery {
  @IsOptional() @IsUUID() assetId?: string;
}
import { PrismaService } from '../prisma.service';
import { AuthModule } from '../auth/auth.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
class NameDto {
  @Transform(({ value }) => typeof value === 'string' ? value.trim() : value)
  @IsString() @MinLength(1) @MaxLength(200) @Matches(/\S/)
  name!: string;
}
type AuthRequest = { user: { id: string } };
@Controller('projects')
@UseGuards(JwtAuthGuard)
class ProjectsController {
  constructor(private readonly prisma: PrismaService, private readonly activity: ActivityService, private readonly team: TeamService) {}
  @Get(':id') detail(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string) { return requireProject(this.prisma, id, req.user.id); }
  @Get(':id/members') members(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string) { return this.team.list(id, req.user.id); }
  @Post(':id/members') addMember(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MemberDto) { return this.team.add(id, req.user.id, dto.email, dto.role); }
  @Patch(':id/members/:userId') changeMember(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string, @Body() dto: RoleDto) { return this.team.change(id, req.user.id, userId, dto.role); }
  @Delete(':id/members/:userId') removeMember(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string) { return this.team.remove(id, req.user.id, userId); }
  @Get(':id/activity') activities(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Query() query: ActivityQuery) { return this.activity.list(id, req.user.id, query.assetId); }
  @Get() async list(@Req() req: AuthRequest) {
    const projects = await this.prisma.project.findMany({ where: projectAccess(req.user.id), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true, name: true, ownerId: true, members: { where: { userId: req.user.id }, select: { role: true } } } });
    return projects.map(({ members, ownerId, ...project }) => ({ ...project, role: ownerId === req.user.id ? 'OWNER' : members[0].role }));
  }
  @Post() create(@Req() req: AuthRequest, @Body() dto: NameDto) {
    return this.prisma.project.create({ data: { name: dto.name, ownerId: req.user.id,
      activities: { create: { actorId: req.user.id, type: 'PROJECT_CREATED', metadata: { name: dto.name } } } } });
  }
  @Get(':id/assets') async assets(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string) {
    await requireProject(this.prisma, id, req.user.id);
    return this.prisma.asset.findMany({ where: { projectId: id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  }
  @Post(':id/assets') async createAsset(@Req() req: AuthRequest, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NameDto) {
    return this.prisma.transaction(async tx => {
      await requireProject(tx, id, req.user.id, 'write');
      const asset = await tx.asset.create({ data: { projectId: id, name: dto.name } });
      await tx.activityLog.create({ data: { projectId: id, actorId: req.user.id, type: 'ASSET_CREATED', metadata: { assetId: asset.id, name: asset.name } } });
      return asset;
    });
  }
}
@Module({ imports: [AuthModule], controllers: [ProjectsController], providers: [ActivityService, TeamService] })
export class ProjectsModule {}
