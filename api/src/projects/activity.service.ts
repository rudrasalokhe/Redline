import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { projectAccess } from './access';
@Injectable()
export class ActivityService {
  constructor(private readonly prisma: PrismaService) {}
  async list(projectId: string, ownerId: string, assetId?: string) {
    const project = await this.prisma.project.findFirst({ where: { id: projectId, ...projectAccess(ownerId) }, select: { name: true, assets: { select: { id: true, name: true } } } });
    if (!project) throw new NotFoundException('Project not found');
    if (assetId && !project.assets.some(asset => asset.id === assetId)) throw new NotFoundException('Asset not found in this project');
    const [logs, versions] = await Promise.all([
      this.prisma.activityLog.findMany({ where: { projectId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], include: { actor: { select: { name: true } } } }),
      this.prisma.version.findMany({ where: { asset: { projectId } }, select: { id: true, assetId: true, number: true, pins: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } } } }),
    ]);
    const assets = new Map(project.assets.map(asset => [asset.id, asset]));
    const versionMap = new Map(versions.map(version => [version.id, version]));
    const pinMap = new Map(versions.flatMap(version => version.pins.map((pin, index) => [pin.id, { version, number: index + 1 }] as const)));
    return logs.map(log => {
      const metadata = log.metadata && typeof log.metadata === 'object' && !Array.isArray(log.metadata) ? log.metadata : {};
      const text = (key: string) => typeof metadata[key] === 'string' ? metadata[key] as string : null;
      const pin = pinMap.get(text('pinId') ?? '');
      const version = versionMap.get(text('versionId') ?? '') ?? pin?.version;
      const asset = assets.get(text('assetId') ?? version?.assetId ?? '');
      const target = { assetId: asset?.id ?? null, assetName: asset?.name ?? null, versionId: version?.id ?? null, versionNumber: version?.number ?? null, pinId: text('pinId'), pinNumber: pin?.number ?? null };
      const pinLabel = pin ? `pin #${pin.number}` : 'a pin';
      const onVersion = version ? ` on v${version.number}` : '';
      const actions: Record<string, string> = {
        PROJECT_CREATED: `created project ${project.name}`,
        ASSET_CREATED: `created asset ${asset?.name ?? text('name') ?? 'Untitled'}`,
        VERSION_UPLOADED: `uploaded v${version?.number ?? metadata.number ?? '?'}${version?.number === 1 ? ' (first version)' : ''}`,
        PIN_CREATED: `added ${pinLabel}${onVersion}`,
        COMMENT_CREATED: `commented on ${pinLabel}${onVersion}`,
        PIN_RESOLVED: `resolved ${pinLabel}${onVersion}`,
        PIN_REOPENED: `reopened ${pinLabel}${onVersion}`,
        SHARE_CREATED: 'created a client share link',
        VERSION_APPROVED: `approved v${version?.number ?? metadata.number ?? '?'}`,
        TEAM_UPDATED: metadata.operation === 'removed' ? `removed ${text('memberName') ?? 'a teammate'} from the project` : `${metadata.operation === 'added' ? 'added' : 'changed'} ${text('memberName') ?? 'a teammate'} ${metadata.operation === 'added' ? 'as' : 'to'} ${text('role')?.toLowerCase() ?? 'member'}`,
      };
      return { id: log.id, actor: { name: log.clientName ?? log.actor?.name ?? 'Unknown user', type: log.clientName ? 'client' : 'user' }, action: log.type, description: actions[log.type] ?? 'updated the project', target, time: log.createdAt };
    }).filter(log => !assetId || log.target.assetId === assetId);
  }
}
