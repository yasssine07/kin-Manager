import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { JwtGuard, PermissionGuard } from './auth';

function context(request:any,handler=()=>undefined):ExecutionContext{return {switchToHttp:()=>({getRequest:()=>request}),getHandler:()=>handler} as any;}

describe('JWT session guard', () => {
  const originalOrigin=process.env.WEB_ORIGIN;
  afterEach(()=>{if(originalOrigin===undefined)delete process.env.WEB_ORIGIN;else process.env.WEB_ORIGIN=originalOrigin;});

  it('rejects cookie-authenticated mutations without the configured Origin', async () => {
    process.env.WEB_ORIGIN='https://clinic.example';
    const jwt:any={verifyAsync:jest.fn()},db:any={};
    const guard=new JwtGuard(jwt,db);
    await expect(guard.canActivate(context({method:'POST',headers:{cookie:'km_session=token'}}))).rejects.toBeInstanceOf(ForbiddenException);
    expect(jwt.verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects a revoked or expired server-side session', async () => {
    process.env.WEB_ORIGIN='https://clinic.example';
    const jwt:any={verifyAsync:jest.fn().mockResolvedValue({sub:'user-1',sid:'session-1'})};
    const db:any={authSession:{findUnique:jest.fn().mockResolvedValue({id:'session-1',revokedAt:new Date(),expiresAt:new Date(Date.now()+60_000)})}};
    const guard=new JwtGuard(jwt,db);
    await expect(guard.canActivate(context({method:'GET',headers:{cookie:'km_session=token'}}))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(db.authSession.findUnique).toHaveBeenCalledWith({where:{id:'session-1'}});
  });

  it('combines role permissions with explicit user grants and denials', async () => {
    process.env.WEB_ORIGIN='https://clinic.example';
    const jwt:any={verifyAsync:jest.fn().mockResolvedValue({sub:'user-1',sid:'session-1'})};
    const db:any={
      authSession:{findUnique:jest.fn().mockResolvedValue({id:'session-1',revokedAt:null,expiresAt:new Date(Date.now()+60_000)})},
      user:{findUnique:jest.fn().mockResolvedValue({id:'user-1',email:'staff@example.test',active:true,role:{name:'RECEPTIONIST',permissions:[{permission:{key:'patients.read'}},{permission:{key:'finance.read'}}]},permissions:[{permission:{key:'finance.read'},allowed:false},{permission:{key:'appointments.manage'},allowed:true}]})},
    };
    const request:any={method:'GET',headers:{cookie:'km_session=token'}};
    const allowed=await new JwtGuard(jwt,db).canActivate(context(request));
    expect(allowed).toBe(true);
    expect(request.user.permissions).toEqual(expect.arrayContaining(['patients.read','appointments.manage']));
    expect(request.user.permissions).not.toContain('finance.read');
  });

  it('allows and denies route permissions using the resolved user grants', () => {
    const handler=()=>undefined;Reflect.defineMetadata('permission','patients.medical.read',handler);
    const guard=new PermissionGuard();
    expect(guard.canActivate(context({user:{permissions:['patients.medical.read']}},handler))).toBe(true);
    expect(()=>guard.canActivate(context({user:{permissions:['patients.read']}},handler))).toThrow(ForbiddenException);
  });
});
