import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
export function projectAccess(userId: string): Prisma.ProjectWhereInput {
  return { OR: [{ ownerId: userId }, { members: { some: { userId } } }] };
}
export async function requireProject(tx: Prisma.TransactionClient, projectId: string, userId: string, permission: 'read' | 'write' | 'owner' = 'read') {
  if (permission !== 'read') await tx.project.updateMany({ where: { id: projectId }, data: { writeRevision: { increment: 1 } } });
  const project = await tx.project.findFirst({ where: { id: projectId, ...projectAccess(userId) }, select: { id: true, name: true, ownerId: true, members: { where: { userId }, select: { role: true } } } });
  if (!project) throw new NotFoundException('Project not found');
  const role = project.ownerId === userId ? 'OWNER' : project.members[0].role;
  if ((permission === 'owner' && role !== 'OWNER') || (permission === 'write' && role === 'VIEWER')) throw new ForbiddenException('Your project role does not allow this action');
  return { id: project.id, name: project.name, role };
}
