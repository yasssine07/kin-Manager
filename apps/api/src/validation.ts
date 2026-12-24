import { ArgumentMetadata, BadRequestException, PipeTransform } from '@nestjs/common';

export class RequestBodyObjectPipe implements PipeTransform {
  transform(value:unknown,metadata:ArgumentMetadata):unknown{
    if(metadata.type==='body'&&metadata.data===undefined&&(!value||typeof value!=='object'||Array.isArray(value)))throw new BadRequestException('Request body must be an object');
    return value;
  }
}

export function positiveAmount(value:unknown,label='Amount'):number{
  const amount=typeof value==='number'?value:typeof value==='string'&&value.trim()?Number(value):Number.NaN;
  if(!Number.isFinite(amount)||amount<=0||amount>999_999_999_999.999||Math.abs(amount*1000-Math.round(amount*1000))>1e-7){
    throw new BadRequestException(`${label} must be positive and have at most three decimal places`);
  }
  return amount;
}

export function optionalDate(value:unknown,label:string):Date|undefined{
  if(value===undefined||value===null||value==='')return undefined;
  if(typeof value==='string'){
    const parts=/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value);
    if(parts){const [year,month,day]=parts.slice(1).map(Number),calendarDate=new Date(Date.UTC(year,month-1,day));if(calendarDate.getUTCFullYear()!==year||calendarDate.getUTCMonth()!==month-1||calendarDate.getUTCDate()!==day)throw new BadRequestException(`${label} must be a valid date`);}
  }
  const date=new Date(value as string|number|Date);
  if(Number.isNaN(date.getTime()))throw new BadRequestException(`${label} must be a valid date`);
  return date;
}

export function dateRange(from:unknown,to:unknown,label='Date range',inclusiveEndOfDay=false):{from?:Date;to?:Date}{
  const start=optionalDate(from,`${label} start`);
  const endValue=inclusiveEndOfDay&&typeof to==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(to)?`${to}T23:59:59.999Z`:to;
  const end=optionalDate(endValue,`${label} end`);
  if(start&&end&&start>end)throw new BadRequestException(`${label} start must be before its end`);
  return {from:start,to:end};
}

export function paginationWindow(pageValue?:string,limitValue?:string,maximum=100):{page:number;take:number;skip:number}|undefined{
  if(pageValue===undefined&&limitValue===undefined)return undefined;
  const page=pageValue===undefined?1:Number(pageValue),requested=limitValue===undefined?50:Number(limitValue);
  if(!Number.isSafeInteger(page)||page<1)throw new BadRequestException('Page must be a positive integer');
  if(!Number.isSafeInteger(requested)||requested<1)throw new BadRequestException('Page size must be a positive integer');
  if(!Number.isSafeInteger(maximum)||maximum<1)throw new Error('Pagination maximum must be a positive integer');
  const take=Math.min(requested,maximum);
  const skip=(page-1)*take;
  if(!Number.isSafeInteger(skip))throw new BadRequestException('Page is too large');
  return {page,take,skip};
}

export function pageResponse<T>(rows:T[],window:{page:number;take:number;skip:number}){
  return {items:rows.slice(0,window.take),hasMore:rows.length>window.take};
}
