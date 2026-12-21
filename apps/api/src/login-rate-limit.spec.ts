import { DatabaseRateLimiter } from './login-rate-limit';

function createStore(){
  const buckets=new Map<string,number>();
  const store:any={loginRateLimit:{
    upsert:jest.fn(async({where,create}:any)=>{const attempts=(buckets.get(where.id)||0)+1;buckets.set(where.id,attempts);return {attempts};}),
    deleteMany:jest.fn().mockResolvedValue({count:0}),
  }};
  return {store,buckets};
}

describe('database-backed login rate limiter', () => {
  it('allows the configured number of attempts then blocks the next one', async () => {
    const {store}=createStore(),limiter=new DatabaseRateLimiter(store,2,1_000,'test-key');
    await expect(limiter.consume('ip-a',100)).resolves.toEqual({allowed:true,retryAfterSeconds:0});
    await expect(limiter.consume('ip-a',200)).resolves.toEqual({allowed:true,retryAfterSeconds:0});
    await expect(limiter.consume('ip-a',300)).resolves.toEqual({allowed:false,retryAfterSeconds:1});
  });

  it('separates clients and fixed windows without storing raw IP addresses', async () => {
    const {store}=createStore(),limiter=new DatabaseRateLimiter(store,1,1_000,'test-key');
    await limiter.consume('192.0.2.10',100);
    await limiter.consume('192.0.2.11',100);
    await limiter.consume('192.0.2.10',1_101);
    const ids=store.loginRateLimit.upsert.mock.calls.map(([args]:any[])=>args.where.id as string);
    expect(new Set(ids).size).toBe(3);
    expect(ids.every((id:string)=>/^[a-f0-9]{64}$/.test(id))).toBe(true);
    expect(JSON.stringify(ids)).not.toContain('192.0.2.10');
  });

  it('periodically removes expired shared buckets', async () => {
    const {store}=createStore(),limiter=new DatabaseRateLimiter(store,10,60_000,'test-key');
    for(let i=0;i<128;i++)await limiter.consume(`ip-${i}`,1_000);
    expect(store.loginRateLimit.deleteMany).toHaveBeenCalledWith({where:{expiresAt:{lt:new Date(1_000)}}});
  });
});
