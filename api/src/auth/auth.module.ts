import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { JwtAuthGuard } from './jwt-auth.guard';
@Module({
  imports: [PassportModule, JwtModule.registerAsync({ inject: [ConfigService], useFactory: (config: ConfigService) => {
    const secret = config.getOrThrow<string>('JWT_SECRET');
    if (secret.length < 32) throw new Error('JWT_SECRET must contain at least 32 characters');
    return { secret, signOptions: { expiresIn: '7d', algorithm: 'HS256' } };
  } })],
  controllers: [AuthController], providers: [AuthService, JwtStrategy, JwtAuthGuard], exports: [JwtAuthGuard],
})
export class AuthModule {}
