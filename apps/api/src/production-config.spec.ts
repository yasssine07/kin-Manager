import { assertProductionWebOrigin } from './production-config';

describe('production web origin configuration', () => {
  it('accepts a canonical HTTPS origin', () => {
    expect(()=>assertProductionWebOrigin('https://clinic.example')).not.toThrow();
  });

  it('rejects missing, insecure, non-canonical and path-based origins', () => {
    for(const value of [undefined,'http://clinic.example','https://clinic.example/','https://clinic.example/app','not a URL']){
      expect(()=>assertProductionWebOrigin(value)).toThrow();
    }
  });
});
