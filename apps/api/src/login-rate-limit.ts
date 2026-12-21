import { createHmac } from 'crypto';

export type RateLimitDecision={allowed:boolean;retryAfterSeconds:number};
type RateLimitStore={loginRateLimit:{upsert(args:any):Promise<{attempts:number}>;deleteMany(args:any):Promise<unknown>}};

/** Shared fixed-window limiter. PostgreSQL upsert makes increments atomic across API instances. */
export class DatabaseRateLimiter {
  private operations=0;

  constructor(private readonly store:RateLimitStore,private readonly limit=10,private readonly windowMs=60_000,private readonly secret=process.env.JWT_SECRET||'local-development-rate-limit-key'){}

  async consume(identifier:string,now=Date.now()):Promise<RateLimitDecision>{
    const windowStart=Math.floor(now/this.windowMs)*this.windowMs;
    const id=createHmac('sha256',this.secret).update(identifier).update(':').update(String(windowStart)).digest('hex');
    const bucket=await this.store.loginRateLimit.upsert({
      where:{id},
      create:{id,attempts:1,expiresAt:new Date(windowStart+this.windowMs*2)},
      update:{attempts:{increment:1}},
    });
    this.operations++;
    if(this.operations%128===0){try{await this.store.loginRateLimit.deleteMany({where:{expiresAt:{lt:new Date(now)}}});}catch{/* Cleanup is best-effort; the next login still uses the shared counter. */}}
    return bucket.attempts<=this.limit
      ?{allowed:true,retryAfterSeconds:0}
      :{allowed:false,retryAfterSeconds:Math.max(1,Math.ceil((windowStart+this.windowMs-now)/1000))};
  }
}
