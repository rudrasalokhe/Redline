import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { StorageModule } from '../uploads/storage.module';
import { ClientApproveDto, ClientCommentDto, ClientPinDto } from './sharing.dto';
import { SharingService } from './sharing.service';
@Controller('assets')
@UseGuards(JwtAuthGuard)
class ShareController {
  constructor(private readonly sharing: SharingService) {}
  @Post(':id/share') share(@Param('id', ParseUUIDPipe) id: string, @Req() req: { user: { id: string } }) { return this.sharing.share(id, req.user.id); }
}
@Controller('review')
class PublicReviewController {
  constructor(private readonly sharing: SharingService) {}
  @Get(':token') review(@Param('token') token: string) { return this.sharing.review(token); }
  @Post(':token/pins') pin(@Param('token') token: string, @Body() dto: ClientPinDto) { return this.sharing.pin(token, dto); }
  @Post(':token/comments') comment(@Param('token') token: string, @Body() dto: ClientCommentDto) { return this.sharing.comment(token, dto); }
  @Post(':token/approve') approve(@Param('token') token: string, @Body() dto: ClientApproveDto) { return this.sharing.approve(token, dto); }
}
@Module({ imports: [AuthModule, StorageModule], controllers: [ShareController, PublicReviewController], providers: [SharingService] })
export class SharingModule {}
