import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ProjectRole } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { requireProject } from './access';
@Injectable()
export class TeamService {
  constructor(private readonly prisma: PrismaService) {}
  async list(projectId: string, userId: string) {
    await requireProject(this.prisma, projectId, userId);
    const project = await this.prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { owner: { select: { id: true, name: true, email: true, avatarUrl: true } }, members: { orderBy: { createdAt: 'asc' }, select: { role: true, user: { select: { id: true, name: true, email: true, avatarUrl: true } } } } } });
    return [{ ...project.owner, role: 'OWNER' }, ...project.members.map(member => ({ ...member.user, role: member.role }))];
  }
  async add(projectId: string, actorId: string, email: string, role: ProjectRole) {
    return this.prisma.transaction(async tx => {
      await requireProject(tx, projectId, actorId, 'owner');
      const user = await tx.user.findUnique({ where: { email }, select: { id: true, name: true, email: true, avatarUrl: true } });
      if (!user) throw new NotFoundException('No account with this email. Ask your teammate to register first.');
      if (user.id === actorId) throw new BadRequestException('The owner already has full access');
      const prior = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId: user.id } } });
      await tx.projectMember.upsert({ where: { projectId_userId: { projectId, userId: user.id } }, create: { projectId, userId: user.id, role }, update: { role } });
      if (prior?.role !== role) await tx.activityLog.create({ data: { projectId, actorId, type: 'TEAM_UPDATED', metadata: { memberName: user.name, role, operation: prior ? 'changed' : 'added' } } });
      return { ...user, role };
    });
  }
  async change(projectId: string, actorId: string, userId: string, role: ProjectRole) {
    return this.prisma.transaction(async tx => {
      await requireProject(tx, projectId, actorId, 'owner');
      const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } }, include: { user: { select: { name: true } } } });
      if (!member) throw new NotFoundException('Team member not found');
      if (member.role !== role) {
        await tx.projectMember.update({ where: { projectId_userId: { projectId, userId } }, data: { role } });
        await tx.activityLog.create({ data: { projectId, actorId, type: 'TEAM_UPDATED', metadata: { memberName: member.user.name, role, operation: 'changed' } } });
      }
      return { userId, role };
    });
  }
  async remove(projectId: string, actorId: string, userId: string) {
    return this.prisma.transaction(async tx => {
      await requireProject(tx, projectId, actorId, 'owner');
      if (actorId === userId) throw new BadRequestException('The project owner cannot be removed');
      const member = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId } }, include: { user: { select: { name: true } } } });
      if (!member) throw new NotFoundException('Team member not found');
      await tx.projectMember.delete({ where: { projectId_userId: { projectId, userId } } });
      await tx.activityLog.create({ data: { projectId, actorId, type: 'TEAM_UPDATED', metadata: { memberName: member.user.name, operation: 'removed' } } });
      return { removed: true };
    });
  }
}
