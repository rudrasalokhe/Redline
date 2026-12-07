import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma.service';
import { LoginDto, RegisterDto, ProfileDto } from './auth.dto';
@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}
  profile(id: string) { return this.prisma.user.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, email: true, avatarUrl: true } }); }
  updateProfile(id: string, dto: ProfileDto) { return this.prisma.user.update({ where: { id }, data: { name: dto.name.trim(), avatarUrl: dto.avatarUrl || null }, select: { id: true, name: true, email: true, avatarUrl: true } }); }
  private async token(user: { id: string; email: string; name: string }) {
    return { access_token: await this.jwt.signAsync({ sub: user.id }), user: { id: user.id, email: user.email, name: user.name } };
  }
  async register(dto: RegisterDto) {
    const passwordHash = await bcrypt.hash(dto.password, 12);
    try {
      const user = await this.prisma.user.create({ data: { email: dto.email, name: dto.name, passwordHash } });
      return this.token(user);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ConflictException('Email already registered');
      throw error;
    }
  }
  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user?.passwordHash || !(await bcrypt.compare(dto.password, user.passwordHash))) throw new UnauthorizedException('Invalid email or password');
    return this.token(user);
  }
}
