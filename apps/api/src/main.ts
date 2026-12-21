import 'reflect-metadata';
import 'dotenv/config';
import { RequestMethod, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { RequestBodyObjectPipe } from './validation';
import { assertProductionWebOrigin } from './production-config';

async function bootstrap() {
  if(process.env.NODE_ENV==='production')assertProductionWebOrigin(process.env.WEB_ORIGIN);
  const app=await NestFactory.create(AppModule);
  if(process.env.TRUST_PROXY==='true')app.getHttpAdapter().getInstance().set('trust proxy',1);
  app.use((_request:any,response:any,next:()=>void)=>{
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Cache-Control','private, no-store');
    response.setHeader('X-Frame-Options','DENY');
    response.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
    response.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
    if(process.env.NODE_ENV==='production'&&_request.secure)response.setHeader('Strict-Transport-Security','max-age=63072000; includeSubDomains');
    next();
  });
  app.setGlobalPrefix('api',{exclude:[{path:'/',method:RequestMethod.GET}]});
  app.enableCors({origin:process.env.WEB_ORIGIN||'http://localhost:3000',credentials:true});
  app.useGlobalPipes(new RequestBodyObjectPipe(),new ValidationPipe({whitelist:true,transform:true,forbidNonWhitelisted:true}));
  if(process.env.NODE_ENV!=='production'){
    const config=new DocumentBuilder().setTitle('KineManager API').setDescription('Clinic management REST API').setVersion('1.0').addBearerAuth().build();
    SwaggerModule.setup('api/docs',app,SwaggerModule.createDocument(app,config));
  }
  await app.listen(Number(process.env.PORT||process.env.API_PORT)||4000,'0.0.0.0');
}
bootstrap();
