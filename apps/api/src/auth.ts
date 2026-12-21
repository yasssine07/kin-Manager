import { Body, CanActivate, Controller, createParamDecorator, ExecutionContext, ForbiddenException, HttpException, HttpStatus, Injectable, Post, UnauthorizedException, UseGuards, SetMetadata, Get, Req, Res } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { IsEmail, IsString, MinLength } from 'class-validator';
import * as bcrypt from 'bcrypt';
import { PrismaService } from './prisma.service';
import { DatabaseRateLimiter } from './login-rate-limit';

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user);
function requestToken(request:any){
  const authorization=request.headers.authorization||'';
  if(authorization.startsWith('Bearer '))return authorization.slice(7);
  const cookie=String(request.headers.cookie||'').split(';').map((part:string)=>part.trim()).find((part:string)=>part.startsWith('km_session='));
  if(!cookie)return '';
  try{return decodeURIComponent(cookie.slice('km_session='.length))}catch{return ''}
}
@Injectable()
export class JwtGuard implements CanActivate {
  constructor(private jwt: JwtService, private prisma: PrismaService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const token=requestToken(req);
    if (!token) throw new UnauthorizedException();
    const usesCookie=!String(req.headers.authorization||'').startsWith('Bearer ');
    if(usesCookie&&!['GET','HEAD','OPTIONS'].includes(String(req.method).toUpperCase())){
      const expectedOrigin=new URL(process.env.WEB_ORIGIN||'http://localhost:3000').origin;
      if(req.headers.origin!==expectedOrigin)throw new ForbiddenException('Request origin is not allowed');
    }
    try {
      const payload = await this.jwt.verifyAsync(token);
      const session = payload.sid ? await this.prisma.authSession.findUnique({where:{id:payload.sid}}) : null;
      if (!session || session.revokedAt || session.expiresAt <= new Date()) throw new UnauthorizedException();
      const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, include: { role: { include: { permissions: { include: { permission: true } } } }, permissions:{include:{permission:true}} } });
      if (!user?.active) throw new UnauthorizedException();
      const direct=new Map(user.permissions.map((p)=>[p.permission.key,p.allowed]));
      const permissions=new Set(user.role.permissions.map((p)=>p.permission.key).filter((key)=>direct.get(key)!==false));
      for(const [key,allowed] of direct)if(allowed)permissions.add(key);
      req.user = { id: user.id, email: user.email, role: user.role.name, permissions:[...permissions], sessionId: session.id };
      return true;
    } catch { throw new UnauthorizedException('Invalid or expired session'); }
  }
}

@Injectable()
export class PermissionGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const required = Reflect.getMetadata('permission', ctx.getHandler());
    if (!required || req.user?.permissions.includes(required)) return true;
    throw new ForbiddenException('Permission required');
  }
}

export const RequirePermission = (permission: string) => SetMetadata('permission', permission);

function sessionCookieOptions(){
  const sameSite=(process.env.COOKIE_SAME_SITE||'lax').toLowerCase();
  if(!['lax','strict','none'].includes(sameSite))throw new Error('COOKIE_SAME_SITE must be lax, strict, or none');
  if(process.env.NODE_ENV==='production'&&sameSite==='none'&&process.env.COOKIE_SECURE!=='true')throw new Error('COOKIE_SECURE=true is required when COOKIE_SAME_SITE=none');
  return {httpOnly:true,secure:process.env.NODE_ENV==='production'||process.env.COOKIE_SECURE==='true',sameSite:sameSite as 'lax'|'strict'|'none',path:'/',maxAge:8*60*60*1000};
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(12) password!: string;
}

@Controller('auth')
export class AuthController {
  private readonly loginLimiter:DatabaseRateLimiter;
  constructor(private prisma: PrismaService, private jwt: JwtService) { this.loginLimiter=new DatabaseRateLimiter(prisma as any); }
  @Post('login')
  async login(@Body() body: LoginDto, @Req() request:any, @Res({passthrough:true}) response:any) {
    const decision=await this.loginLimiter.consume(request.ip||request.socket?.remoteAddress||'unknown');
    if(!decision.allowed)throw new HttpException({message:'Too many login attempts. Try again later.',retryAfterSeconds:decision.retryAfterSeconds},HttpStatus.TOO_MANY_REQUESTS);
    const user = await this.prisma.user.findUnique({ where: { email: body.email.toLowerCase().trim() } });
    if (!user || !user.active || !(await bcrypt.compare(body.password, user.passwordHash))) throw new UnauthorizedException('Email or password is incorrect');
    const session = await this.prisma.authSession.create({data:{userId:user.id,expiresAt:new Date(Date.now()+8*60*60*1000)}});
    const accessToken = await this.jwt.signAsync({ sub: user.id, roleId: user.roleId, sid:session.id });
    response.cookie('km_session',accessToken,sessionCookieOptions());
    await this.prisma.auditLog.create({ data: { userId: user.id, action: 'AUTH_LOGIN', entityType: 'User', entityId: user.id } });
    return { user: { id:user.id,email:user.email,firstName:user.firstName,lastName:user.lastName } };
  }
  @UseGuards(JwtGuard)
  @Get('me')
  me(@CurrentUser() user: any) { const {sessionId,...safe}=user; return safe; }
  @UseGuards(JwtGuard)
  @Post('logout')
  async logout(@CurrentUser() user: any, @Res({passthrough:true}) response:any) { await this.prisma.authSession.update({where:{id:user.sessionId},data:{revokedAt:new Date()}});const options=sessionCookieOptions();response.clearCookie('km_session',{httpOnly:options.httpOnly,secure:options.secure,sameSite:options.sameSite,path:options.path});await this.prisma.auditLog.create({data:{userId:user.id,action:'AUTH_LOGOUT',entityType:'User',entityId:user.id}}); return {ok:true}; }
}
