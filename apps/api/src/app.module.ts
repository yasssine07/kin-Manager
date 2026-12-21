import { Module } from '@nestjs/common';
import { config as loadEnvironment } from 'dotenv';
import * as path from 'path';
import { JwtModule } from '@nestjs/jwt';
import { AppController, StatusController } from './app.controller';
import { AuthController, JwtGuard, PermissionGuard } from './auth';
import { PrismaService } from './prisma.service';
import { HealthController } from './health.controller';
import { assertMediaEncryptionKey } from './media-encryption';
import { MediaStorageService } from './media-storage.service';

loadEnvironment({path:process.env.DOTENV_CONFIG_PATH||path.resolve(__dirname,'../../../.env')});
const jwtSecret=process.env.JWT_SECRET||'local-development-secret-change-before-deploy';
if(process.env.NODE_ENV==='production'&&(!process.env.JWT_SECRET||process.env.JWT_SECRET.length<32)) throw new Error('JWT_SECRET must be set to at least 32 characters in production');
if(process.env.NODE_ENV==='production')assertMediaEncryptionKey();
if(process.env.NODE_ENV==='production')MediaStorageService.assertProductionConfiguration();

@Module({imports:[JwtModule.register({secret:jwtSecret,signOptions:{expiresIn:(process.env.JWT_EXPIRES_IN||'8h') as any}})],controllers:[AuthController,AppController,StatusController,HealthController],providers:[PrismaService,MediaStorageService,JwtGuard,PermissionGuard]})
export class AppModule {}
