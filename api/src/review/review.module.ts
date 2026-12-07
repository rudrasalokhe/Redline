import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CommentDto, CompareDto, CreatePinDto, CreateVersionDto, UpdatePinDto } from './review.dto';
import { ReviewService } from './review.service';
import { JobsModule } from '../uploads/jobs.module';
import { StorageModule } from '../uploads/storage.module';
type AuthRequest = { user: { id: string } };
@Controller()
@UseGuards(JwtAuthGuard)
class ReviewController {
  constructor(private readonly review: ReviewService) {}
  @Get('assets/:id') asset(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest) { return this.review.asset(id, req.user.id); }
  @Get('assets/:id/versions') versions(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest) { return this.review.versions(id, req.user.id); }
  @Get('assets/:id/compare') compare(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest, @Query() query: CompareDto) { return this.review.compare(id, req.user.id, query.a, query.b); }
  @Post('assets/:id/versions') version(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest, @Body() dto: CreateVersionDto) { return this.review.createVersion(id, req.user.id, dto); }
  @Get('versions/:id/pins') pins(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest) { return this.review.pins(id, req.user.id); }
  @Post('versions/:id/pins') pin(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest, @Body() dto: CreatePinDto) { return this.review.createPin(id, req.user.id, dto); }
  @Post('pins/:id/comments') comment(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest, @Body() dto: CommentDto) { return this.review.comment(id, req.user.id, dto); }
  @Patch('pins/:id') resolve(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthRequest, @Body() dto: UpdatePinDto) { return this.review.resolve(id, req.user.id, dto.resolved); }
}
@Module({ imports: [AuthModule, JobsModule, StorageModule], controllers: [ReviewController], providers: [ReviewService] })
export class ReviewModule {}
