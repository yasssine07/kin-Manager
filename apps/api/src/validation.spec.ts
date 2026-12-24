import { dateRange, pageResponse, paginationWindow, positiveAmount, optionalDate, RequestBodyObjectPipe } from './validation';

describe('request validation helpers', () => {
  it('accepts positive TND amounts with at most three decimals', () => {
    expect(positiveAmount('125.50')).toBe(125.5);
    expect(positiveAmount('1.234')).toBe(1.234);
    expect(() => positiveAmount(0)).toThrow();
    expect(() => positiveAmount(-1)).toThrow();
    expect(() => positiveAmount('NaN')).toThrow();
    expect(() => positiveAmount(1.2345)).toThrow();
    expect(() => positiveAmount(1_000_000_000_000)).toThrow();
  });

  it('accepts omitted dates and rejects invalid dates', () => {
    expect(optionalDate(undefined, 'Date')).toBeUndefined();
    expect(optionalDate('2026-12-21', 'Date')).toBeInstanceOf(Date);
    expect(() => optionalDate('invalid', 'Date')).toThrow();
    expect(() => optionalDate('2026-02-31', 'Date')).toThrow();
  });

  it('rejects malformed or reversed query date ranges and supports inclusive date-only ends', () => {
    expect(() => dateRange('invalid', undefined)).toThrow();
    expect(() => dateRange('2026-12-22', '2026-12-21')).toThrow();
    expect(dateRange('2026-12-21', '2026-12-21', 'Patient date', true).to!.toISOString()).toBe('2026-12-21T23:59:59.999Z');
  });

  it('validates bounded pagination windows and reports whether another page exists', () => {
    expect(paginationWindow()).toBeUndefined();
    expect(paginationWindow('3','500',100)).toEqual({page:3,take:100,skip:200});
    const window=paginationWindow('1','2',10)!;
    expect(pageResponse(['a','b','c'],window)).toEqual({items:['a','b'],hasMore:true});
    expect(pageResponse(['a'],window)).toEqual({items:['a'],hasMore:false});
    expect(()=>paginationWindow('0','50')).toThrow();
    expect(()=>paginationWindow('1','0')).toThrow();
    expect(()=>paginationWindow('1.2','10')).toThrow();
  });

  it('rejects missing, primitive and array request bodies but allows named multipart fields', () => {
    const pipe=new RequestBodyObjectPipe();
    expect(()=>pipe.transform(undefined,{type:'body',metatype:Object})).toThrow();
    expect(()=>pipe.transform(null,{type:'body',metatype:Object})).toThrow();
    expect(()=>pipe.transform([],{type:'body',metatype:Object})).toThrow();
    expect(pipe.transform({field:'ok'},{type:'body',metatype:Object})).toEqual({field:'ok'});
    expect(pipe.transform('description',{type:'body',data:'description',metatype:String})).toBe('description');
  });
});
