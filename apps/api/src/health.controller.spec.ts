import { HealthController } from './health.controller';

describe('API health checks', () => {
  it('returns liveness without querying the database', () => {
    const db:any={$queryRaw:jest.fn()};
    const controller=new HealthController(db);
    expect(controller.live()).toEqual({status:'ok'});
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('reports readiness only after PostgreSQL answers', async () => {
    const db:any={$queryRaw:jest.fn().mockResolvedValue([{ '?column?':1 }])};
    const controller=new HealthController(db);
    await expect(controller.ready()).resolves.toEqual({status:'ready'});
    expect(db.$queryRaw).toHaveBeenCalledTimes(1);
    db.$queryRaw.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(controller.ready()).rejects.toThrow('database unavailable');
  });
});
