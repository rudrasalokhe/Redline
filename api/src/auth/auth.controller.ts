import { Body, Controller, HttpCode, Post, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto, RegisterDto, ProfileDto } from './auth.dto';
import { JwtAuthGuard } from './jwt-auth.guard';
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Get('me') @UseGuards(JwtAuthGuard) me(@Req() req: { user: { id: string } }) { return this.auth.profile(req.user.id); }
  @Patch('me') @UseGuards(JwtAuthGuard) update(@Req() req: { user: { id: string } }, @Body() dto: ProfileDto) { return this.auth.updateProfile(req.user.id, dto); }
  @Post('register') register(@Body() dto: RegisterDto) { return this.auth.register(dto); }
  @Post('login') @HttpCode(200) login(@Body() dto: LoginDto) { return this.auth.login(dto); }
}
