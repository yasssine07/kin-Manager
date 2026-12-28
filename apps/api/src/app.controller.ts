import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, Res, StreamableFile, UploadedFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import * as path from 'path';
import { Prisma } from '../../../packages/database/generated/client';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
function validTherapistSchedule(schedule:any){return Array.isArray(schedule)&&schedule.length>0&&schedule.every((s:any)=>Number.isInteger(Number(s.weekday))&&Number(s.weekday)>=0&&Number(s.weekday)<=6&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s.startTime)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s.endTime)&&s.startTime<s.endTime)&&new Set(schedule.map((s:any)=>Number(s.weekday))).size===schedule.length;}
function isAppointmentConflict(error:any){
  if(error instanceof Prisma.PrismaClientKnownRequestError&&['P2004','P2034'].includes(error.code))return true;
  const details=`${error?.message||''} ${error?.meta?.message||''}`;
  return details.includes('23P01')||/Appointment_(patient|therapist)_no_overlap/.test(details);
}
import { appointmentDuration, fitsTherapistSchedule, validAppointmentRange } from './appointments';
import { CurrentUser, JwtGuard, PermissionGuard, RequirePermission } from './auth';
import { PrismaService } from './prisma.service';
import { dateRange, optionalDate, pageResponse, paginationWindow, positiveAmount } from './validation';
import { matchesFileSignature } from './file-signatures';
import { decryptMedia, encryptMedia } from './media-encryption';
import { MediaStorageService } from './media-storage.service';

@Controller()
export class StatusController {
  @Get()
  getStatus() {
    return {
      status: 'OK',
      message: 'KineManager API is running',
      timestamp: new Date().toISOString(),
    };
  }
}

@Controller()
@UseGuards(JwtGuard, PermissionGuard)
export class AppController {
  constructor(private db: PrismaService, private media: MediaStorageService = new MediaStorageService()) {}
  private async audit(userId:string,action:string,entityType:string,entityId?:string) { await this.db.auditLog.create({data:{userId,action,entityType,entityId}}); }
  private async removeStoredMedia(keys:string[]){await Promise.all(keys.map(async key=>{try{await this.media.delete(key);}catch{/* Preserve the original database error; orphan cleanup can be retried operationally. */}}));}
  private async validateAppointmentSlot(tx:any,patientId:string,therapistId:string,startAt:Date,endAt:Date,excludeId?:string) {
    const [patient,therapist]=await Promise.all([
      tx.patient.findUnique({where:{id:patientId},select:{id:true,active:true,status:true}}),
      tx.therapist.findUnique({where:{id:therapistId},include:{schedules:{where:{active:true}}}}),
    ]);
    if(!patient||!patient.active||patient.status==='ARCHIVED')throw new BadRequestException('Select an active patient');
    if(!therapist?.active)throw new BadRequestException('Select an active physiotherapist');
    if(!therapist.schedules.length)throw new BadRequestException('This physiotherapist has no working hours configured');
    if(!fitsTherapistSchedule(startAt,endAt,therapist.schedules))throw new BadRequestException('The appointment is outside the physiotherapist’s working hours');
    const where:any={...(excludeId?{id:{not:excludeId}}:{}),status:{not:'CANCELLED'},startAt:{lt:endAt},endAt:{gt:startAt}};
    const therapistConflict=await tx.appointment.findFirst({where:{...where,therapistId}});
    if(therapistConflict)throw new ConflictException('The physiotherapist already has an appointment during this time');
    const patientConflict=await tx.appointment.findFirst({where:{...where,patientId}});
    if(patientConflict)throw new ConflictException('The patient already has an appointment during this time');
  }

  @Get('roles') @RequirePermission('users.manage')
  roles() { return this.db.role.findMany({select:{id:true,name:true},orderBy:{name:'asc'}}); }
  @Get('permissions') @RequirePermission('users.manage')
  permissionCatalog() { return this.db.permission.findMany({select:{key:true,label:true},orderBy:{key:'asc'}}); }
  @Get('users') @RequirePermission('users.manage')
  async users(@Query('page') page?:string,@Query('limit') limit?:string) { const window=paginationWindow(page,limit,100);const rows=await this.db.user.findMany({select:{id:true,email:true,firstName:true,lastName:true,active:true,photoMimeType:true,createdAt:true,role:{select:{id:true,name:true,permissions:{select:{permission:{select:{key:true}}}}}},permissions:{select:{allowed:true,permission:{select:{key:true}}}},therapist:{select:{id:true,specialty:true,active:true}}},orderBy:[{lastName:'asc'},{id:'asc'}],take:window?window.take+1:500,skip:window?.skip??0});return window?pageResponse(rows,window):rows; }
  @Get('users/:id') @RequirePermission('users.manage')
  async userProfile(@Param('id') id:string) { const user=await this.db.user.findUnique({where:{id},select:{id:true,email:true,firstName:true,lastName:true,active:true,photoMimeType:true,createdAt:true,updatedAt:true,role:{select:{id:true,name:true,permissions:{select:{permission:{select:{key:true,label:true}}}}}},permissions:{select:{allowed:true,permission:{select:{key:true,label:true}}}},therapist:{select:{id:true,employeeId:true,firstName:true,lastName:true,specialty:true,phone:true,active:true,archivedAt:true,schedules:{orderBy:{weekday:'asc'}}}}}});if(!user)throw new NotFoundException('User not found');return user; }
  @Get('audit') @RequirePermission('users.manage')
  async auditLogs(@Query('page') page?:string,@Query('limit') limit?:string) { const window=paginationWindow(page,limit,100);const rows=await this.db.auditLog.findMany({take:window?window.take+1:200,skip:window?.skip??0,orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,action:true,entityType:true,entityId:true,createdAt:true,user:{select:{firstName:true,lastName:true,email:true}}}});return window?pageResponse(rows,window):rows; }
  @Post('users') @RequirePermission('users.manage')
  async createUser(@Body() b:any,@CurrentUser() u:any) {
    if(typeof b.password!=='string'||b.password.length<12) throw new BadRequestException('Password must contain at least 12 characters');
    if(typeof b.email!=='string'||!/^\S+@\S+\.\S+$/.test(b.email)||typeof b.firstName!=='string'||!b.firstName.trim()||typeof b.lastName!=='string'||!b.lastName.trim())throw new BadRequestException('Valid email, first name and last name are required');
    const role=await this.db.role.findUnique({where:{id:b.roleId}}); if(!role)throw new BadRequestException('Role not found');
    if(role.name==='PHYSIOTHERAPIST')throw new BadRequestException('Create physiotherapists from the dedicated team registration wizard.');
    const passwordHash=await bcrypt.hash(b.password,12);
    const result=await this.db.$transaction(async tx=>{
      const user=await tx.user.create({data:{email:b.email.toLowerCase().trim(),firstName:b.firstName,lastName:b.lastName,passwordHash,roleId:role.id}});
      if(role.name==='PHYSIOTHERAPIST') await tx.therapist.create({data:{userId:user.id,employeeId:`PHY-${randomUUID().slice(0,10).toUpperCase()}`,firstName:user.firstName,lastName:user.lastName,specialty:b.specialty,phone:b.phone}});
      return tx.user.findUniqueOrThrow({where:{id:user.id},select:{id:true,email:true,firstName:true,lastName:true,active:true,role:{select:{name:true}},therapist:true}});
    });
    await this.audit(u.id,'CREATE','User',result.id); return result;
  }
  @Patch('users/:id') @RequirePermission('users.manage')
  async updateUser(@Param('id') id:string,@Body() b:any,@CurrentUser() u:any) {
    if(b.active!==undefined&&typeof b.active!=='boolean')throw new BadRequestException('Active must be a boolean');
    for(const key of ['firstName','lastName'])if(b[key]!==undefined&&(typeof b[key]!=='string'||!b[key].trim()||b[key].trim().length>120))throw new BadRequestException(`${key} is required and must be at most 120 characters`);
    if(b.phone!==undefined&&(typeof b.phone!=='string'||b.phone.length>40||b.phone&&!/^\+?[0-9 ()-]{6,24}$/.test(b.phone)))throw new BadRequestException('Enter a valid phone number');
    if(b.specialty!==undefined&&(typeof b.specialty!=='string'||b.specialty.trim().length>160))throw new BadRequestException('Specialty must be at most 160 characters');
    const existing=await this.db.user.findUnique({where:{id},select:{id:true,active:true,role:{select:{name:true}},therapist:{select:{id:true}}}});if(!existing)throw new NotFoundException('User not found');
    if(id===u.id&&(b.active===false||b.roleId))throw new BadRequestException('You cannot deactivate or change the role of your own account');
    let nextRole:any=undefined;
    if(b.roleId!==undefined){if(typeof b.roleId!=='string')throw new BadRequestException('Role is invalid');nextRole=await this.db.role.findUnique({where:{id:b.roleId},select:{id:true,name:true}});if(!nextRole)throw new BadRequestException('Role not found');if((nextRole.name==='PHYSIOTHERAPIST')!==Boolean(existing.therapist))throw new BadRequestException('Physiotherapist accounts must be managed from the team page');}
    const deactivatingAdmin=existing.role.name==='ADMINISTRATOR'&&(b.active===false||nextRole&&nextRole.name!=='ADMINISTRATOR');
    if(deactivatingAdmin){const remaining=await this.db.user.count({where:{active:true,role:{name:'ADMINISTRATOR'},id:{not:id}}});if(!remaining)throw new BadRequestException('At least one active administrator account must remain');}
    if((b.phone!==undefined||b.specialty!==undefined)&&!existing.therapist)throw new BadRequestException('Professional information is available for physiotherapist accounts only');
    const user=await this.db.$transaction(async tx=>{const updated=await tx.user.update({where:{id},data:{active:b.active,roleId:nextRole?.id,firstName:typeof b.firstName==='string'?b.firstName.trim():undefined,lastName:typeof b.lastName==='string'?b.lastName.trim():undefined},select:{id:true,email:true,firstName:true,lastName:true,active:true,role:{select:{id:true,name:true}}}});if(b.active!==undefined&&existing.therapist)await tx.therapist.update({where:{id:existing.therapist.id},data:{active:b.active}});if(existing.therapist&&(b.firstName!==undefined||b.lastName!==undefined||b.phone!==undefined||b.specialty!==undefined))await tx.therapist.update({where:{id:existing.therapist.id},data:{firstName:typeof b.firstName==='string'?b.firstName.trim():undefined,lastName:typeof b.lastName==='string'?b.lastName.trim():undefined,phone:b.phone===undefined?undefined:b.phone.trim()||null,specialty:b.specialty===undefined?undefined:b.specialty.trim()||null}});if(b.active===false)await tx.authSession.updateMany({where:{userId:id,revokedAt:null},data:{revokedAt:new Date()}});return updated;});
    await this.audit(u.id,'UPDATE','User',id);return user;
  }
  @Get('profile')
  async ownProfile(@CurrentUser() u:any) { const user=await this.db.user.findUnique({where:{id:u.id},select:{id:true,email:true,firstName:true,lastName:true,active:true,photoMimeType:true,createdAt:true,updatedAt:true,role:{select:{name:true}},therapist:{select:{id:true,employeeId:true,firstName:true,lastName:true,specialty:true,phone:true,active:true,schedules:{where:{active:true},orderBy:{weekday:'asc'}}}}}});if(!user)throw new NotFoundException('User not found');return {...user,permissions:u.permissions}; }
  @Patch('profile')
  async updateOwnProfile(@Body() b:any,@CurrentUser() u:any) { for(const key of ['firstName','lastName'])if(typeof b[key]!=='string'||!b[key].trim()||b[key].trim().length>120)throw new BadRequestException(`${key} is required and must be at most 120 characters`);if(b.phone!==undefined&&(typeof b.phone!=='string'||b.phone.length>40||b.phone&&!/^\+?[0-9 ()-]{6,24}$/.test(b.phone)))throw new BadRequestException('Enter a valid phone number');if(b.specialty!==undefined&&(typeof b.specialty!=='string'||b.specialty.trim().length>160))throw new BadRequestException('Specialty must be at most 160 characters');const current=await this.db.user.findUnique({where:{id:u.id},select:{therapist:{select:{id:true}}}});if((b.phone!==undefined||b.specialty!==undefined)&&!current?.therapist)throw new BadRequestException('Professional information is available for physiotherapist accounts only');const user=await this.db.$transaction(async tx=>{const updated=await tx.user.update({where:{id:u.id},data:{firstName:b.firstName.trim(),lastName:b.lastName.trim()},select:{id:true,email:true,firstName:true,lastName:true,role:{select:{name:true}}}});if(current?.therapist)await tx.therapist.update({where:{id:current.therapist.id},data:{phone:b.phone===undefined?undefined:b.phone.trim()||null,specialty:b.specialty===undefined?undefined:b.specialty.trim()||null,firstName:b.firstName.trim(),lastName:b.lastName.trim()}});return updated;});await this.audit(u.id,'UPDATE','User',u.id);return user; }
  @Post('profile/photo')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:10*1024*1024},fileFilter:(_req,file,cb)=>{const ok=['image/jpeg','image/png','image/webp'].includes(file.mimetype);cb(ok?null:new BadRequestException('Photo must be JPEG, PNG or WEBP'),ok);}}))
  async uploadOwnProfilePhoto(@UploadedFile() file:any,@CurrentUser() u:any){return this.saveUserPhoto(u.id,file,u.id);}
  @Post('users/:id/photo') @RequirePermission('users.manage')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:10*1024*1024},fileFilter:(_req,file,cb)=>{const ok=['image/jpeg','image/png','image/webp'].includes(file.mimetype);cb(ok?null:new BadRequestException('Photo must be JPEG, PNG or WEBP'),ok);}}))
  async uploadUserPhoto(@Param('id') id:string,@UploadedFile() file:any,@CurrentUser() u:any){return this.saveUserPhoto(id,file,u.id);}
  private async saveUserPhoto(id:string,file:any,actorId:string){if(!file)throw new BadRequestException('Choose a JPEG, PNG or WEBP photo');if(!matchesFileSignature(file.mimetype,file.buffer))throw new BadRequestException('Photo contents do not match the declared media type');const user=await this.db.user.findUnique({where:{id},select:{id:true,photoStorageKey:true}});if(!user)throw new NotFoundException('User not found');const storageKey=randomUUID(),objectKey=`users/${id}/${storageKey}`;await this.media.put(objectKey,encryptMedia(file.buffer));let changed;try{changed=await this.db.user.updateMany({where:{id,photoStorageKey:user.photoStorageKey},data:{photoStorageKey:storageKey,photoMimeType:file.mimetype}});}catch(error){await this.removeStoredMedia([objectKey]);throw error;}if(!changed.count){await this.removeStoredMedia([objectKey]);throw new ConflictException('Profile photo changed during upload; retry the upload');}if(user.photoStorageKey)await this.removeStoredMedia([`users/${id}/${path.basename(user.photoStorageKey)}`]);await this.audit(actorId,'UPLOAD','UserPhoto',id);return {ok:true};}
  @Get('profile/photo')
  async ownProfilePhoto(@CurrentUser() u:any,@Res({passthrough:true}) response:any){return this.readUserPhoto(u.id,response);}
  @Get('users/:id/photo') @RequirePermission('users.manage')
  async userPhoto(@Param('id') id:string,@Res({passthrough:true}) response:any){return this.readUserPhoto(id,response);}
  private async readUserPhoto(id:string,response:any){const user=await this.db.user.findUnique({where:{id},select:{photoStorageKey:true,photoMimeType:true}});if(!user?.photoStorageKey)throw new NotFoundException('Profile photo not found');try{response.set({'Content-Type':user.photoMimeType||'image/jpeg','Content-Disposition':'inline','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});return new StreamableFile(decryptMedia(await this.media.get(`users/${id}/${path.basename(user.photoStorageKey)}`)));}catch{throw new NotFoundException('Stored profile photo not found');}}
  @Patch('users/:id/permissions') @RequirePermission('users.manage')
  async setUserPermissions(@Param('id') id:string,@Body() b:any,@CurrentUser() u:any) {
    if(!await this.db.user.findUnique({where:{id},select:{id:true}}))throw new NotFoundException('User not found');
    if(!Array.isArray(b.permissions)||b.permissions.some((x:any)=>!x||typeof x.key!=='string'||typeof x.allowed!=='boolean'))throw new BadRequestException('Permissions must be a list of keys and allowed values');
    const known=await this.db.permission.findMany({where:{key:{in:b.permissions.map((x:any)=>x.key)}},select:{id:true,key:true}});
    if(known.length!==new Set(b.permissions.map((x:any)=>x.key)).size)throw new BadRequestException('Unknown or duplicate permission key');
    await this.db.$transaction(async tx=>{
      await tx.userPermission.deleteMany({where:{userId:id}});
      for(const item of b.permissions){const permission=known.find(p=>p.key===item.key)!;await tx.userPermission.create({data:{userId:id,permissionId:permission.id,allowed:item.allowed}});}
    });
    await this.audit(u.id,'UPDATE_PERMISSIONS','User',id);return {ok:true};
  }

  @Get('patients') @RequirePermission('patients.read')
  async patients(@Query('q') q='',@Query('therapistId') therapistId?:string,@Query('from') from?:string,@Query('to') to?:string,@Query('status') status='ACTIVE',@Query('page') page?:string,@Query('limit') limit?:string) {
    const window=paginationWindow(page,limit,100);
    const range=dateRange(from,to,'Patient creation date',true);
    const query=q.trim();
    const nameParts=query.split(/\s+/).filter(Boolean);
    const where:Prisma.PatientWhereInput={...(status==='ALL'?{}:{status}),...(therapistId?{assignedTherapistId:therapistId}:{}),...(range.from||range.to?{createdAt:{...(range.from?{gte:range.from}:{}),...(range.to?{lte:range.to}:{})}}:{}),...(query?{OR:[{id:{contains:query,mode:'insensitive'}},{firstName:{contains:query,mode:'insensitive'}},{lastName:{contains:query,mode:'insensitive'}},{phone:{contains:query}},{secondaryPhone:{contains:query}},{patientCode:{contains:query,mode:'insensitive'}},{AND:nameParts.map(part=>({OR:[{firstName:{contains:part,mode:'insensitive' as const}},{lastName:{contains:part,mode:'insensitive' as const}}]}))}]}:{})};
    const rows=await this.db.patient.findMany({where,select:{id:true,patientCode:true,firstName:true,lastName:true,photoMimeType:true,dateOfBirth:true,gender:true,phone:true,email:true,address:true,referringPhysician:true,status:true,active:true,createdAt:true,updatedAt:true,assignedTherapist:{select:{id:true,firstName:true,lastName:true,specialty:true}}},orderBy:[{lastName:'asc'},{id:'asc'}],take:window?window.take+1:500,skip:window?.skip??0});return window?pageResponse(rows,window):rows;
  }
  @Get('patients/duplicates') @RequirePermission('patients.read')
  async patientDuplicates(@Query('firstName') firstName='',@Query('lastName') lastName='',@Query('phone') phone='',@Query('dateOfBirth') dateOfBirth?:string) {
    const nameMatch=firstName.trim()&&lastName.trim()?{AND:[{firstName:{equals:firstName.trim(),mode:'insensitive' as const}},{lastName:{equals:lastName.trim(),mode:'insensitive' as const}}]}:undefined;
    const where:Prisma.PatientWhereInput={OR:[...(phone.trim()?[{phone:phone.trim()},{secondaryPhone:phone.trim()}]:[]),...(nameMatch?[nameMatch]:[]) ]};
    if(!where.OR?.length)return [];
    const found=await this.db.patient.findMany({where,select:{id:true,patientCode:true,firstName:true,lastName:true,dateOfBirth:true,phone:true,status:true},take:10,orderBy:{createdAt:'desc'}});
    return dateOfBirth?found.filter(p=>!p.dateOfBirth||p.dateOfBirth.toISOString().slice(0,10)===dateOfBirth):found;
  }
  @Get('staff') @RequirePermission('patients.read')
  async patientStaff(){return this.db.user.findMany({where:{active:true,role:{name:{in:['ADMINISTRATOR','RECEPTIONIST']}}},select:{id:true,firstName:true,lastName:true,role:{select:{name:true}}},orderBy:[{lastName:'asc'},{id:'asc'}],take:500});}
  @Post('patients') @RequirePermission('patients.write')
  async createPatient(@Body() b:any,@CurrentUser() u:any) {
    if(typeof b.firstName!=='string'||!b.firstName.trim()||typeof b.lastName!=='string'||!b.lastName.trim())throw new BadRequestException('First and last name are required');
    if(b.email&&!/^\S+@\S+\.\S+$/.test(b.email))throw new BadRequestException('A valid email is required');
    if(b.painLevel!==undefined&&b.painLevel!==''&&(!Number.isInteger(Number(b.painLevel))||Number(b.painLevel)<0||Number(b.painLevel)>10))throw new BadRequestException('Pain level must be between 0 and 10');
    if(b.status&&!['ACTIVE','INACTIVE','ARCHIVED'].includes(b.status))throw new BadRequestException('Invalid patient status');
    if(b.assignedTherapistId&&!await this.db.therapist.findFirst({where:{id:b.assignedTherapistId,active:true},select:{id:true}}))throw new BadRequestException('Active physiotherapist not found');
    if(b.assignedReceptionistId&&!await this.db.user.findFirst({where:{id:b.assignedReceptionistId,active:true,role:{name:{in:['ADMINISTRATOR','RECEPTIONIST']}}},select:{id:true}}))throw new BadRequestException('Active receptionist not found');
    if(b.insuranceType&&!['CNAM','Assurance privée','Paiement personnel','Autre'].includes(b.insuranceType))throw new BadRequestException('Invalid insurance type');if(b.insuranceCoveragePercent!==undefined&&b.insuranceCoveragePercent!==''&&(!Number.isFinite(Number(b.insuranceCoveragePercent))||Number(b.insuranceCoveragePercent)<0||Number(b.insuranceCoveragePercent)>100||Math.abs(Number(b.insuranceCoveragePercent)*100-Math.round(Number(b.insuranceCoveragePercent)*100))>1e-8))throw new BadRequestException('Insurance coverage percentage must be from 0 to 100 with at most two decimals');
    const canWriteMedical=u.permissions.includes('patients.medical.write');
    const code=`PAT-${new Date().getFullYear()}-${randomUUID().slice(0,8).toUpperCase()}`;
    const patient=await this.db.$transaction(async tx=>{
      const p=await tx.patient.create({data:{patientCode:code,firstName:b.firstName.trim(),lastName:b.lastName.trim(),dateOfBirth:optionalDate(b.dateOfBirth,'Date of birth'),gender:b.gender||undefined,cinPassport:b.cinPassport||undefined,phone:b.phone||undefined,secondaryPhone:b.secondaryPhone||undefined,email:b.email||undefined,address:b.address||undefined,city:b.city||undefined,profession:b.profession||undefined,emergencyContact:b.emergencyContact||undefined,emergencyPhone:b.emergencyPhone||undefined,reasonForConsultation:canWriteMedical?b.reasonForConsultation||undefined:undefined,medicalDiagnosis:canWriteMedical?b.medicalDiagnosis||undefined:undefined,medicalHistory:canWriteMedical?b.medicalHistory||undefined:undefined,previousSurgeries:canWriteMedical?b.previousSurgeries||undefined:undefined,chronicDiseases:canWriteMedical?b.chronicDiseases||undefined:undefined,allergies:canWriteMedical?b.allergies||undefined:undefined,currentMedications:canWriteMedical?b.currentMedications||undefined:undefined,notes:canWriteMedical?b.notes||undefined:undefined,referringPhysician:b.referringPhysician||undefined,assignedTherapistId:b.assignedTherapistId||undefined,assignedReceptionistId:b.assignedReceptionistId||u.id,status:b.status||'ACTIVE',active:(b.status||'ACTIVE')==='ACTIVE',registrationConsent:b.registrationConsent===true,administrativeNotes:b.administrativeNotes||undefined,...(u.permissions.includes('insurance.manage')?{insuranceType:b.insuranceType||undefined,insuranceProvider:b.insuranceProvider||undefined,insuranceMembershipNumber:b.insuranceMembershipNumber||undefined,insuranceExpiration:optionalDate(b.insuranceExpiration,'Insurance expiration'),insuranceCoveragePercent:b.insuranceCoveragePercent===''||b.insuranceCoveragePercent===undefined?null:new Prisma.Decimal(b.insuranceCoveragePercent),reimbursementStatus:b.reimbursementStatus||undefined,coverageNotes:b.coverageNotes||undefined}:{})}});
      const hasAssessment=['heightCm','weightKg','affectedBodyArea','painLevel','mobilityAssessment','muscleStrength','functionalLimitations','initialAssessment','treatmentObjectives'].some(k=>b[k]!==undefined&&b[k]!==null&&b[k]!=='');
      if(canWriteMedical&&hasAssessment) await tx.physiotherapyAssessment.create({data:{patientId:p.id,therapistId:b.assignedTherapistId||undefined,heightCm:b.heightCm?new Prisma.Decimal(b.heightCm):undefined,weightKg:b.weightKg?new Prisma.Decimal(b.weightKg):undefined,affectedBodyArea:b.affectedBodyArea||undefined,painLevel:b.painLevel===''?undefined:Number(b.painLevel),mobilityAssessment:b.mobilityAssessment||undefined,muscleStrength:b.muscleStrength||undefined,functionalLimitations:b.functionalLimitations||undefined,initialAssessment:b.initialAssessment||undefined,treatmentObjectives:b.treatmentObjectives||undefined}});
      return p;
    });
    await this.audit(u.id,'CREATE','Patient',patient.id);
    const duplicates=await this.patientDuplicates(b.firstName,b.lastName,b.phone,b.dateOfBirth);
    return {...patient,possibleDuplicates:duplicates.filter((x:any)=>x.id!==patient.id)};
  }
  @Get('patients/:id') @RequirePermission('patients.read')
  async patient(@Param('id') id:string,@CurrentUser() user:any) {
    const medical=user.permissions.includes('patients.medical.read'), finance=user.permissions.includes('finance.read'), insuranceAccess=user.permissions.includes('insurance.manage');
    const documentTypes:any[]=[...(medical?['PRESCRIPTION','MEDICAL_REPORT','IMAGING','OTHER']:[]),...(insuranceAccess?['INSURANCE']:[])];
    const patient=await this.db.patient.findUnique({where:{id},include:{assignedTherapist:{select:{id:true,firstName:true,lastName:true,specialty:true}},assignedReceptionist:{select:{id:true,firstName:true,lastName:true}},appointments:{orderBy:{startAt:'desc'},include:{therapist:{select:{firstName:true,lastName:true}}}},treatmentPlans:medical?{include:{therapist:{select:{firstName:true,lastName:true,specialty:true}},sessions:{orderBy:{sessionDate:'desc'},include:{therapist:{select:{firstName:true,lastName:true}}}}}}:false,assessments:medical?{orderBy:{assessedAt:'desc'},include:{therapist:{select:{firstName:true,lastName:true,specialty:true}}}}:false,progressEntries:medical?{orderBy:{createdAt:'desc'},include:{therapist:{select:{id:true,firstName:true,lastName:true}}}}:false,payments:finance?{orderBy:{paidAt:'desc'},take:100}:false,invoices:finance?{orderBy:{issuedAt:'desc'},take:100,include:{payments:true}}:false,insurance:insuranceAccess||finance?{include:{company:true},orderBy:{createdAt:'desc'}}:false,claims:insuranceAccess?{include:{company:true},orderBy:{createdAt:'desc'}}:false,documents:documentTypes.length?{where:{type:{in:documentTypes}},orderBy:{uploadedAt:'desc'}}:false}});
    if(!patient)return null;
    if(!medical){const {reasonForConsultation,medicalDiagnosis,medicalHistory,previousSurgeries,chronicDiseases,allergies,currentMedications,notes,assessments,treatmentPlans,documents,administrativeNotes,insuranceType,insuranceProvider,insuranceMembershipNumber,insuranceExpiration,insuranceCoveragePercent,reimbursementStatus,coverageNotes,insurance,claims,...safe}=patient;return {...safe,...(user.permissions.includes('patients.write')?{administrativeNotes}:{}),...(insuranceAccess||finance?{insuranceType,insuranceProvider,insuranceMembershipNumber,insuranceExpiration,insuranceCoveragePercent,reimbursementStatus,coverageNotes}:{}),...(insuranceAccess||finance?{insurance}:{}),...(insuranceAccess?{claims}:{}),...(documentTypes.length?{documents}: {})};}
    if(!insuranceAccess&&!finance){const {insuranceType,insuranceProvider,insuranceMembershipNumber,insuranceExpiration,insuranceCoveragePercent,reimbursementStatus,coverageNotes,insurance,claims,...safe}=patient;return safe;}
    return patient;
  }
  @Patch('patients/:id') @RequirePermission('patients.write')
  async updatePatient(@Param('id') id:string,@Body() b:any,@CurrentUser() u:any) {
    if(b.status&&!['ACTIVE','INACTIVE','ARCHIVED'].includes(b.status))throw new BadRequestException('Invalid patient status');
    if(b.painLevel!==undefined&&b.painLevel!==''&&(!Number.isInteger(Number(b.painLevel))||Number(b.painLevel)<0||Number(b.painLevel)>10))throw new BadRequestException('Pain level must be between 0 and 10');
    if(b.assignedTherapistId&&!await this.db.therapist.findFirst({where:{id:b.assignedTherapistId,active:true},select:{id:true}}))throw new BadRequestException('Active physiotherapist not found');
    if(b.assignedReceptionistId&&!await this.db.user.findFirst({where:{id:b.assignedReceptionistId,active:true,role:{name:{in:['ADMINISTRATOR','RECEPTIONIST']}}},select:{id:true}}))throw new BadRequestException('Active receptionist not found');
    if(b.insuranceType&&!['CNAM','Assurance privée','Paiement personnel','Autre'].includes(b.insuranceType))throw new BadRequestException('Invalid insurance type');if(b.insuranceCoveragePercent!==undefined&&b.insuranceCoveragePercent!==''&&(!Number.isFinite(Number(b.insuranceCoveragePercent))||Number(b.insuranceCoveragePercent)<0||Number(b.insuranceCoveragePercent)>100||Math.abs(Number(b.insuranceCoveragePercent)*100-Math.round(Number(b.insuranceCoveragePercent)*100))>1e-8))throw new BadRequestException('Insurance coverage percentage must be from 0 to 100 with at most two decimals');
    const canWriteMedical=u.permissions.includes('patients.medical.write');
    const data:any={firstName:b.firstName,lastName:b.lastName,dateOfBirth:b.dateOfBirth===''?null:optionalDate(b.dateOfBirth,'Date of birth'),gender:b.gender,cinPassport:b.cinPassport,phone:b.phone,secondaryPhone:b.secondaryPhone,email:b.email,address:b.address,city:b.city,profession:b.profession,emergencyContact:b.emergencyContact,emergencyPhone:b.emergencyPhone,referringPhysician:b.referringPhysician,assignedTherapistId:b.assignedTherapistId||null,status:b.status,active:b.status?b.status==='ACTIVE':undefined,assignedReceptionistId:b.assignedReceptionistId||null,registrationConsent:b.registrationConsent,administrativeNotes:b.administrativeNotes,...(u.permissions.includes('insurance.manage')?{insuranceType:b.insuranceType,insuranceProvider:b.insuranceProvider,insuranceMembershipNumber:b.insuranceMembershipNumber,insuranceExpiration:b.insuranceExpiration===''?null:optionalDate(b.insuranceExpiration,'Insurance expiration'),insuranceCoveragePercent:b.insuranceCoveragePercent===''||b.insuranceCoveragePercent===undefined?null:new Prisma.Decimal(b.insuranceCoveragePercent),reimbursementStatus:b.reimbursementStatus,coverageNotes:b.coverageNotes}:{}),...(canWriteMedical?{reasonForConsultation:b.reasonForConsultation,medicalDiagnosis:b.medicalDiagnosis,medicalHistory:b.medicalHistory,previousSurgeries:b.previousSurgeries,chronicDiseases:b.chronicDiseases,allergies:b.allergies,currentMedications:b.currentMedications,notes:b.notes}:{})};
    const p=await this.db.patient.update({where:{id},data});
    if(canWriteMedical&&['heightCm','weightKg','affectedBodyArea','painLevel','mobilityAssessment','muscleStrength','functionalLimitations','initialAssessment','treatmentObjectives'].some(k=>b[k]!==undefined)) await this.db.physiotherapyAssessment.create({data:{patientId:id,therapistId:b.assignedTherapistId||undefined,heightCm:b.heightCm?new Prisma.Decimal(b.heightCm):undefined,weightKg:b.weightKg?new Prisma.Decimal(b.weightKg):undefined,affectedBodyArea:b.affectedBodyArea,painLevel:b.painLevel===''?undefined:b.painLevel===undefined?undefined:Number(b.painLevel),mobilityAssessment:b.mobilityAssessment,muscleStrength:b.muscleStrength,functionalLimitations:b.functionalLimitations,initialAssessment:b.initialAssessment,treatmentObjectives:b.treatmentObjectives}});
    await this.audit(u.id,b.status==='ARCHIVED'?'ARCHIVE':'UPDATE','Patient',id);
    return {id:p.id,patientCode:p.patientCode,status:p.status,active:p.active};
  }
  @Post('patients/:id/documents') @RequirePermission('patients.write')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:10*1024*1024},fileFilter:(_req,file,cb)=>{const accepted=['application/pdf','image/jpeg','image/png','image/webp'];cb(accepted.includes(file.mimetype)?null:new BadRequestException('Only PDF, JPEG, PNG and WEBP files are allowed'),accepted.includes(file.mimetype));}}))
  async uploadPatientDocument(@Param('id') patientId:string,@UploadedFile() file:any,@Query('type') type='OTHER',@CurrentUser() u:any){
    if(!file)throw new BadRequestException('A PDF or image file is required');
    if(!matchesFileSignature(file.mimetype,file.buffer))throw new BadRequestException('File contents do not match the declared media type');
    const allowed=['PRESCRIPTION','MEDICAL_REPORT','IMAGING','INSURANCE','OTHER'];if(!allowed.includes(type))throw new BadRequestException('Invalid document type');
    if(type!=='INSURANCE'&&!u.permissions.includes('patients.medical.write'))throw new ForbiddenException('Medical record permission required');
    if(type==='INSURANCE'&&!u.permissions.includes('insurance.manage'))throw new ForbiddenException('Insurance permission required');
    const patient=await this.db.patient.findUnique({where:{id:patientId},select:{id:true}});if(!patient)throw new NotFoundException('Patient not found');
    const storageKey=`patients/${patientId}/${randomUUID()}`;await this.media.put(storageKey,encryptMedia(file.buffer));
    let document;try{document=await this.db.medicalDocument.create({data:{patientId,type:type as any,fileName:path.basename(file.originalname).slice(0,255),storageKey,mimeType:file.mimetype,sizeBytes:file.size}});}catch(error){await this.removeStoredMedia([storageKey]);throw error;}
    await this.audit(u.id,'UPLOAD','MedicalDocument',document.id);return document;
  }
  @Post('patients/:id/photo') @RequirePermission('patients.write')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:10*1024*1024},fileFilter:(_req,file,cb)=>{const ok=['image/jpeg','image/png','image/webp'].includes(file.mimetype);cb(ok?null:new BadRequestException('Photo must be JPEG, PNG or WEBP'),ok);}}))
  async uploadPatientPhoto(@Param('id') id:string,@UploadedFile() file:any,@CurrentUser() u:any){
    if(!file)throw new BadRequestException('Choose a JPEG, PNG or WEBP photo');
    if(!matchesFileSignature(file.mimetype,file.buffer))throw new BadRequestException('Photo contents do not match the declared media type');
    const patient=await this.db.patient.findUnique({where:{id},select:{id:true,photoStorageKey:true}});if(!patient)throw new NotFoundException('Patient not found');
    const storageKey=`${randomUUID()}`,objectKey=`patients/${id}/${storageKey}`;await this.media.put(objectKey,encryptMedia(file.buffer));
    let changed;try{changed=await this.db.patient.updateMany({where:{id,photoStorageKey:patient.photoStorageKey},data:{photoStorageKey:storageKey,photoMimeType:file.mimetype}});}catch(error){await this.removeStoredMedia([objectKey]);throw error;}if(!changed.count){await this.removeStoredMedia([objectKey]);throw new ConflictException('Patient photo changed during upload; retry the upload');}
    if(patient.photoStorageKey)await this.removeStoredMedia([`patients/${id}/${path.basename(patient.photoStorageKey)}`]);
    await this.audit(u.id,'UPLOAD','PatientPhoto',id);return {ok:true};
  }
  @Get('patients/:id/photo') @RequirePermission('patients.read')
  async patientPhoto(@Param('id') id:string,@Res({passthrough:true}) response:any){
    const patient=await this.db.patient.findUnique({where:{id},select:{photoStorageKey:true,photoMimeType:true}});if(!patient?.photoStorageKey)throw new NotFoundException('Patient photo not found');
    try{response.set({'Content-Type':patient.photoMimeType||'image/jpeg','Content-Disposition':'inline','Cache-Control':'private, no-store'});return new StreamableFile(decryptMedia(await this.media.get(`patients/${id}/${path.basename(patient.photoStorageKey)}`)))}catch{throw new NotFoundException('Stored patient photo not found')}
  }
  @Post('patients/:id/progress') @RequirePermission('patients.medical.write')
  @UseInterceptors(FileFieldsInterceptor([{name:'before',maxCount:1},{name:'after',maxCount:1}],{limits:{fileSize:50*1024*1024},fileFilter:(_req,file,cb)=>{const ok=['image/jpeg','image/png','image/webp','video/mp4','video/webm','video/quicktime'].includes(file.mimetype);cb(ok?null:new BadRequestException('Use JPEG, PNG, WEBP, MP4, WEBM or MOV media'),ok);}}))
  async createPatientProgress(@Param('id') patientId:string,@UploadedFiles() files:any,@Body('description') description:string,@Body('therapistId') therapistId:string,@CurrentUser() u:any){
    const before=files?.before?.[0],after=files?.after?.[0];if(!before&&!after)throw new BadRequestException('Add at least one before or after image/video');if(!description?.trim())throw new BadRequestException('A clinical description is required');
    for(const file of [before,after])if(file&&!matchesFileSignature(file.mimetype,file.buffer))throw new BadRequestException('Progress media contents do not match the declared media type');
    if(!therapistId||!await this.db.therapist.findFirst({where:{id:therapistId,active:true},select:{id:true}}))throw new BadRequestException('Select an active physiotherapist');
    if(!await this.db.patient.findUnique({where:{id:patientId},select:{id:true}}))throw new NotFoundException('Patient not found');
    const savedLocations:string[]=[];
    const store=async(file:any)=>{if(!file)return {};const key=randomUUID(),objectKey=`patients/${patientId}/progress/${key}`;await this.media.put(objectKey,encryptMedia(file.buffer));savedLocations.push(objectKey);return {storageKey:key,fileName:path.basename(file.originalname).slice(0,255),mimeType:file.mimetype}};
    let entry;try{const beforeData=await store(before),afterData=await store(after);entry=await this.db.patientProgress.create({data:{patientId,therapistId,description:description.trim(),beforeStorageKey:(beforeData as any).storageKey,beforeFileName:(beforeData as any).fileName,beforeMimeType:(beforeData as any).mimeType,afterStorageKey:(afterData as any).storageKey,afterFileName:(afterData as any).fileName,afterMimeType:(afterData as any).mimeType},include:{therapist:{select:{id:true,firstName:true,lastName:true}}}});}catch(error){await this.removeStoredMedia(savedLocations);throw error;}
    await this.audit(u.id,'CREATE','PatientProgress',entry.id);return entry;
  }
  @Get('patients/:id/progress/:progressId/:phase') @RequirePermission('patients.medical.read')
  async patientProgressMedia(@Param('id') patientId:string,@Param('progressId') progressId:string,@Param('phase') phase:string,@Res({passthrough:true}) response:any){
    if(!['before','after'].includes(phase))throw new BadRequestException('Invalid media phase');const entry=await this.db.patientProgress.findFirst({where:{id:progressId,patientId}});const key=phase==='before'?entry?.beforeStorageKey:entry?.afterStorageKey;const mime=phase==='before'?entry?.beforeMimeType:entry?.afterMimeType;if(!key||!mime)throw new NotFoundException('Progress media not found');
    try{response.set({'Content-Type':mime,'Content-Disposition':'inline','Cache-Control':'private, no-store'});return new StreamableFile(decryptMedia(await this.media.get(`patients/${patientId}/progress/${path.basename(key)}`)))}catch{throw new NotFoundException('Stored progress media not found')}
  }
  @Get('patients/:id/documents/:documentId') @RequirePermission('patients.read')
  async downloadPatientDocument(@Param('id') patientId:string,@Param('documentId') documentId:string,@CurrentUser() u:any,@Res({passthrough:true}) response:any){
    const document=await this.db.medicalDocument.findFirst({where:{id:documentId,patientId}});if(!document)throw new NotFoundException('Document not found');
    if(document.type!=='INSURANCE'&&!u.permissions.includes('patients.medical.read'))throw new ForbiddenException('Medical record permission required');
    if(document.type==='INSURANCE'&&!u.permissions.includes('insurance.manage'))throw new ForbiddenException('Insurance permission required');
    try{const data=decryptMedia(await this.media.get(document.storageKey));response.set({'Content-Type':document.mimeType,'Content-Disposition':`attachment; filename="${document.fileName.replace(/["\\\r\n]/g,'_')}"`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});return new StreamableFile(data)}catch{throw new NotFoundException('Stored file not found')}
  }
  @Delete('patients/:id/documents/:documentId') @RequirePermission('patients.write')
  async deletePatientDocument(@Param('id') patientId:string,@Param('documentId') documentId:string,@CurrentUser() u:any){
    const document=await this.db.medicalDocument.findFirst({where:{id:documentId,patientId},select:{id:true,type:true,storageKey:true}});if(!document)throw new NotFoundException('Document not found');
    if(document.type==='INSURANCE'&&!u.permissions.includes('insurance.manage'))throw new ForbiddenException('Insurance permission required');
    if(document.type!=='INSURANCE'&&!u.permissions.includes('patients.medical.write'))throw new ForbiddenException('Medical record permission required');
    await this.db.medicalDocument.delete({where:{id:document.id}});await this.removeStoredMedia([document.storageKey]);await this.audit(u.id,'DELETE','MedicalDocument',document.id);return {ok:true};
  }

  @Get('therapists') @RequirePermission('patients.read')
  therapists() { return this.db.therapist.findMany({where:{active:true},include:{user:{select:{id:true,email:true,active:true}},schedules:{where:{active:true},orderBy:{weekday:'asc'}}},orderBy:[{lastName:'asc'},{id:'asc'}],take:500}); }
  @Get('therapists/manage') @RequirePermission('therapists.manage')
  async manageTherapists(@Query('q') q='',@Query('status') status='ALL',@Query('page') page?:string,@Query('limit') limit?:string) { const window=paginationWindow(page,limit,100),query=q.trim();const rows=await this.db.therapist.findMany({where:{...(status==='ALL'?{}:{active:status==='ACTIVE'}),...(query?{OR:[{firstName:{contains:query,mode:'insensitive'}},{lastName:{contains:query,mode:'insensitive'}},{employeeId:{contains:query,mode:'insensitive'}},{phone:{contains:query}},{user:{email:{contains:query,mode:'insensitive'}}}]}:{})},include:{user:{select:{id:true,email:true,active:true}},schedules:{orderBy:{weekday:'asc'}}},orderBy:[{active:'desc'},{lastName:'asc'},{firstName:'asc'},{id:'asc'}],take:window?window.take+1:500,skip:window?.skip??0});return window?pageResponse(rows,window):rows; }
  @Post('therapists/:id/photo') @RequirePermission('therapists.manage')
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:10*1024*1024},fileFilter:(_req,file,cb)=>{const ok=['image/jpeg','image/png','image/webp'].includes(file.mimetype);cb(ok?null:new BadRequestException('Photo must be JPEG, PNG or WEBP'),ok);}}))
  async uploadTherapistPhoto(@Param('id') id:string,@UploadedFile() file:any,@CurrentUser() u:any){
    if(!file)throw new BadRequestException('Choose a JPEG, PNG or WEBP photo');const therapist=await this.db.therapist.findUnique({where:{id},select:{id:true,photoStorageKey:true}});if(!therapist)throw new NotFoundException('Physiotherapist not found');
    if(!matchesFileSignature(file.mimetype,file.buffer))throw new BadRequestException('Photo contents do not match the declared media type');
    const storageKey=randomUUID(),objectKey=`therapists/${id}/${storageKey}`;await this.media.put(objectKey,encryptMedia(file.buffer));let changed;try{changed=await this.db.therapist.updateMany({where:{id,photoStorageKey:therapist.photoStorageKey},data:{photoStorageKey:storageKey,photoMimeType:file.mimetype}});}catch(error){await this.removeStoredMedia([objectKey]);throw error;}if(!changed.count){await this.removeStoredMedia([objectKey]);throw new ConflictException('Physiotherapist photo changed during upload; retry the upload');}if(therapist.photoStorageKey)await this.removeStoredMedia([`therapists/${id}/${path.basename(therapist.photoStorageKey)}`]);await this.audit(u.id,'UPLOAD','TherapistPhoto',id);return {ok:true};
  }
  @Get('therapists/:id/photo') @RequirePermission('therapists.manage')
  async therapistPhoto(@Param('id') id:string,@Res({passthrough:true}) response:any){
    const therapist=await this.db.therapist.findUnique({where:{id},select:{photoStorageKey:true,photoMimeType:true}});if(!therapist?.photoStorageKey)throw new NotFoundException('Physiotherapist photo not found');
    try{response.set({'Content-Type':therapist.photoMimeType||'image/jpeg','Content-Disposition':'inline','Cache-Control':'private, max-age=300'});return new StreamableFile(decryptMedia(await this.media.get(`therapists/${id}/${path.basename(therapist.photoStorageKey)}`)))}catch{throw new NotFoundException('Stored physiotherapist photo not found')}
  }
  @Post('therapists') @RequirePermission('therapists.manage')
  async createTherapist(@Body() b:any,@CurrentUser() u:any) {
    if(typeof b.firstName!=='string'||!b.firstName.trim()||typeof b.lastName!=='string'||!b.lastName.trim()||typeof b.employeeId!=='string'||!b.employeeId.trim()||typeof b.specialty!=='string'||!b.specialty.trim()||typeof b.phone!=='string'||!b.phone.trim())throw new BadRequestException('Full name, employee ID, phone and specialty are required');
    if(typeof b.email!=='string'||!/^\S+@\S+\.\S+$/.test(b.email))throw new BadRequestException('A valid email is required');
    if(typeof b.password!=='string'||b.password.length<12)throw new BadRequestException('Password must contain at least 12 characters');
    if(b.phone&&!/^\+?[0-9 ()-]{6,24}$/.test(b.phone))throw new BadRequestException('Enter a valid phone number');
    if(!validTherapistSchedule(b.schedule))throw new BadRequestException('Add at least one valid work period with a unique weekday');
    const normalizedEmail=b.email.toLowerCase().trim(),role=await this.db.role.findUnique({where:{name:'PHYSIOTHERAPIST'}});if(!role)throw new BadRequestException('Physiotherapist role has not been configured');
    try{const result=await this.db.$transaction(async tx=>{const user=await tx.user.create({data:{email:normalizedEmail,passwordHash:await bcrypt.hash(b.password,12),firstName:b.firstName.trim(),lastName:b.lastName.trim(),roleId:role.id}});return tx.therapist.create({data:{userId:user.id,employeeId:b.employeeId.trim(),firstName:user.firstName,lastName:user.lastName,phone:b.phone?.trim()||undefined,specialty:b.specialty?.trim()||undefined,active:b.active!==false,schedules:{create:b.schedule.map((s:any)=>({weekday:Number(s.weekday),startTime:s.startTime,endTime:s.endTime,active:true}))}},include:{user:{select:{id:true,email:true,active:true}},schedules:{orderBy:{weekday:'asc'}}}});});await this.audit(u.id,'CREATE','Therapist',result.id);return result;}catch(error:any){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')throw new ConflictException('Employee ID or email is already in use');throw error;}
  }
  @Patch('therapists/:id') @RequirePermission('therapists.manage')
  async updateTherapist(@Param('id') id:string,@Body() b:any,@CurrentUser() u:any) {
    const current=await this.db.therapist.findUnique({where:{id},include:{user:true}});if(!current)throw new NotFoundException('Physiotherapist not found');
    if(b.employeeId!==undefined&&(!String(b.employeeId).trim()))throw new BadRequestException('Employee ID is required');
    if(b.firstName!==undefined&&!b.firstName.trim()||b.lastName!==undefined&&!b.lastName.trim()||b.phone!==undefined&&!b.phone.trim()||b.specialty!==undefined&&!b.specialty.trim())throw new BadRequestException('Name, phone and specialty cannot be blank');
    if(b.email!==undefined&&!/^\S+@\S+\.\S+$/.test(b.email))throw new BadRequestException('A valid email is required');
    if(b.password&&b.password.length<12)throw new BadRequestException('Password must contain at least 12 characters');
    if(b.phone&&!/^\+?[0-9 ()-]{6,24}$/.test(b.phone))throw new BadRequestException('Enter a valid phone number');
    if(b.schedule!==undefined&&!validTherapistSchedule(b.schedule))throw new BadRequestException('Add at least one valid work period with a unique weekday');
    const active=b.active===undefined?current.active:b.active===true;const role=(!current.userId&&b.email&&b.password)?await this.db.role.findUnique({where:{name:'PHYSIOTHERAPIST'}}):null;if(!current.userId&&b.email&&b.password&&!role)throw new BadRequestException('Physiotherapist role has not been configured');
    try{const result=await this.db.$transaction(async tx=>{let userId=current.userId;if(userId){const userData:any={...(b.email!==undefined?{email:b.email.toLowerCase().trim()}:{}),...(b.firstName!==undefined?{firstName:b.firstName.trim()}:{}),...(b.lastName!==undefined?{lastName:b.lastName.trim()}:{}),active};if(b.password)userData.passwordHash=await bcrypt.hash(b.password,12);await tx.user.update({where:{id:userId},data:userData});}else if(b.email&&b.password&&role){const user=await tx.user.create({data:{email:b.email.toLowerCase().trim(),passwordHash:await bcrypt.hash(b.password,12),firstName:b.firstName?.trim()||current.firstName,lastName:b.lastName?.trim()||current.lastName,roleId:role.id,active}});userId=user.id;}
      const therapist=await tx.therapist.update({where:{id},data:{employeeId:b.employeeId?.trim(),firstName:b.firstName?.trim(),lastName:b.lastName?.trim(),specialty:b.specialty?.trim(),phone:b.phone?.trim(),active,archivedAt:active?null:new Date(),...(userId?{userId}:{})}});if(b.schedule!==undefined){await tx.therapistSchedule.deleteMany({where:{therapistId:id}});await tx.therapistSchedule.createMany({data:b.schedule.map((s:any)=>({therapistId:id,weekday:Number(s.weekday),startTime:s.startTime,endTime:s.endTime,active:true}))});}return tx.therapist.findUniqueOrThrow({where:{id},include:{user:{select:{id:true,email:true,active:true}},schedules:{orderBy:{weekday:'asc'}}}});});await this.audit(u.id,'UPDATE','Therapist',id);return result;}catch(error:any){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')throw new ConflictException('Employee ID or email is already in use');throw error;}
  }

  @Get('appointments') @RequirePermission('appointments.manage')
  async appointments(@Query('from') from?:string,@Query('to') to?:string,@Query('therapistId') therapistId?:string,@Query('patientId') patientId?:string,@Query('status') status?:string,@Query('page') page?:string,@Query('limit') limit?:string) {
    const allowed=['SCHEDULED','CONFIRMED','COMPLETED','CANCELLED','NO_SHOW'];if(status&&status!=='ALL'&&!allowed.includes(status))throw new BadRequestException('Invalid appointment status');
    const range=dateRange(from,to,'Appointment date'),window=paginationWindow(page,limit,200);const rows=await this.db.appointment.findMany({where:{...(range.from||range.to?{startAt:{...(range.from?{gte:range.from}:{}),...(range.to?{lt:range.to}:{})}}:{}),...(therapistId?{therapistId}:{}),...(patientId?{patientId}:{}),...(status&&status!=='ALL'?{status:status as any}:{})},include:{patient:{select:{id:true,patientCode:true,firstName:true,lastName:true,phone:true}},therapist:{include:{schedules:{where:{active:true},orderBy:{weekday:'asc'}}}}},orderBy:[{startAt:'asc'},{id:'asc'}],take:window?window.take+1:2000,skip:window?.skip??0});return window?pageResponse(rows,window):rows;
  }
  @Get('appointments/:id') @RequirePermission('appointments.manage')
  appointment(@Param('id') id:string){return this.db.appointment.findUnique({where:{id},include:{patient:{select:{id:true,patientCode:true,firstName:true,lastName:true,phone:true}},therapist:{include:{schedules:{where:{active:true},orderBy:{weekday:'asc'}}}},session:true}});}
  @Post('appointments/:id/check-in') @RequirePermission('appointments.manage')
  async checkInAppointment(@Param('id') id:string,@CurrentUser() u:any) {
    let updated:any;
    try{updated=await this.db.$transaction(async(tx:any)=>{
      const appointment=await tx.appointment.findUnique({where:{id}});if(!appointment)throw new NotFoundException('Appointment not found');
      if(['CANCELLED','COMPLETED','NO_SHOW'].includes(appointment.status))throw new BadRequestException('This appointment cannot be checked in');
      if(appointment.checkedInAt)throw new ConflictException('The patient has already checked in for this appointment');
      const checkedInAt=new Date(),changed=await tx.appointment.updateMany({where:{id,status:{in:['SCHEDULED','CONFIRMED']},checkedInAt:null},data:{status:'CONFIRMED',checkedInAt}});
      if(!changed.count)throw new ConflictException('The appointment was checked in by another user');
      const attendance=await tx.attendance.create({data:{patientId:appointment.patientId,appointmentId:id,therapistId:appointment.therapistId,createdById:u.id},include:{patient:true,appointment:true,therapist:true,assignments:true}});
      await tx.attendanceAssignment.create({data:{attendanceId:attendance.id,toTherapistId:appointment.therapistId,changedById:u.id}});
      return attendance;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable})}catch(error:any){if(isAppointmentConflict(error))throw new ConflictException('This appointment already has a presence record');throw error}
    await this.audit(u.id,'CHECK_IN','Appointment',id);return updated;
  }
  @Get('presence') @RequirePermission('appointments.manage')
  async presences(@Query('from') from?:string,@Query('to') to?:string,@Query('patientId') patientId?:string){const range=dateRange(from,to,'Attendance date');return this.db.attendance.findMany({where:{...(patientId?{patientId}:{}),...(range.from||range.to?{arrivedAt:{...(range.from?{gte:range.from}:{}),...(range.to?{lt:range.to}:{})}}:{})},include:{patient:{select:{id:true,patientCode:true,firstName:true,lastName:true}},appointment:{select:{id:true,startAt:true,therapist:{select:{id:true,firstName:true,lastName:true}}}},therapist:{select:{id:true,firstName:true,lastName:true}},assignments:{orderBy:{changedAt:'asc'},include:{fromTherapist:{select:{id:true,firstName:true,lastName:true}},toTherapist:{select:{id:true,firstName:true,lastName:true}},changedBy:{select:{id:true,firstName:true,lastName:true}}}}},orderBy:[{arrivedAt:'desc'},{id:'desc'}],take:500})}
  @Post('presence') @RequirePermission('appointments.manage')
  async createPresence(@Body() b:any,@CurrentUser() u:any){
    if(typeof b.patientId!=='string')throw new BadRequestException('Patient is required');
    if(b.appointmentId!==undefined){if(typeof b.appointmentId!=='string')throw new BadRequestException('Invalid appointment');const appointment=await this.db.appointment.findUnique({where:{id:b.appointmentId},select:{patientId:true}});if(!appointment)throw new NotFoundException('Appointment not found');if(appointment.patientId!==b.patientId)throw new BadRequestException('Appointment does not belong to the selected patient');return this.checkInAppointment(b.appointmentId,u)}
    const patient=await this.db.patient.findUnique({where:{id:b.patientId},select:{id:true,active:true}});if(!patient||!patient.active)throw new NotFoundException('Active patient not found');
    let therapistId:string|null=null;if(b.therapistId!==undefined&&b.therapistId!==null&&b.therapistId!==''){if(typeof b.therapistId!=='string'||!await this.db.therapist.findFirst({where:{id:b.therapistId,active:true},select:{id:true}}))throw new BadRequestException('Active physiotherapist not found');therapistId=b.therapistId}
    const attendance=await this.db.$transaction(async(tx:any)=>{const dayStart=new Date();dayStart.setHours(0,0,0,0);const dayEnd=new Date(dayStart);dayEnd.setDate(dayEnd.getDate()+1);const existing=await tx.attendance.findFirst({where:{patientId:b.patientId,appointmentId:null,arrivedAt:{gte:dayStart,lt:dayEnd}},select:{id:true}});if(existing)throw new ConflictException('The patient arrival is already recorded today');const record=await tx.attendance.create({data:{patientId:b.patientId,therapistId,createdById:u.id},include:{patient:{select:{id:true,patientCode:true,firstName:true,lastName:true}},appointment:true,therapist:{select:{id:true,firstName:true,lastName:true}},assignments:true}});if(therapistId)await tx.attendanceAssignment.create({data:{attendanceId:record.id,toTherapistId:therapistId,changedById:u.id}});return record});await this.audit(u.id,'CHECK_IN','Attendance',attendance.id);return attendance;
  }
  @Patch('presence/:id/assignment') @RequirePermission('appointments.manage')
  async assignPresence(@Param('id') id:string,@Body() b:any,@CurrentUser() u:any){if(b.therapistId!==null&&typeof b.therapistId!=='string')throw new BadRequestException('Physiotherapist assignment must be an ID or null');if(b.therapistId&& !await this.db.therapist.findFirst({where:{id:b.therapistId,active:true},select:{id:true}}))throw new BadRequestException('Active physiotherapist not found');const result=await this.db.$transaction(async(tx:any)=>{const attendance=await tx.attendance.findUnique({where:{id},select:{id:true,therapistId:true}});if(!attendance)throw new NotFoundException('Attendance not found');if(attendance.appointmentId&&b.therapistId!==attendance.therapistId)throw new BadRequestException('A scheduled appointment keeps its originally assigned physiotherapist');if((attendance.therapistId||null)===(b.therapistId||null))return tx.attendance.findUnique({where:{id},include:{patient:true,appointment:true,therapist:true,assignments:true}});const updated=await tx.attendance.update({where:{id},data:{therapistId:b.therapistId||null},include:{patient:true,appointment:true,therapist:true,assignments:true}});await tx.attendanceAssignment.create({data:{attendanceId:id,fromTherapistId:attendance.therapistId,toTherapistId:b.therapistId||null,changedById:u.id}});return updated});await this.audit(u.id,'ASSIGN','Attendance',id);return result}
  @Post('appointments') @RequirePermission('appointments.manage')
  async createAppointment(@Body() b:any,@CurrentUser() u:any) {
    if(typeof b.patientId!=='string'||typeof b.therapistId!=='string')throw new BadRequestException('Patient and physiotherapist are required');
    const startAt=new Date(b.startAt), durationMinutes=Number(b.durationMinutes),endAt=b.endAt?new Date(b.endAt):new Date(startAt.getTime()+durationMinutes*60_000),actualDuration=appointmentDuration(startAt,endAt);
    if(!validAppointmentRange(startAt,endAt)||actualDuration===null||b.durationMinutes!==undefined&&Number(b.durationMinutes)!==actualDuration)throw new BadRequestException('Appointment duration must be 15 to 240 minutes in 15-minute increments');
    const status=b.status||'SCHEDULED';if(!['SCHEDULED','CONFIRMED','COMPLETED','CANCELLED','NO_SHOW'].includes(status))throw new BadRequestException('Invalid appointment status');
    const treatmentType=String(b.treatmentType||b.reason||'').trim();if(!treatmentType)throw new BadRequestException('Treatment type is required');
    let appt;
    try { appt=await this.db.$transaction(async tx=>{
      if(status!=='CANCELLED')await this.validateAppointmentSlot(tx,b.patientId,b.therapistId,startAt,endAt);
      return tx.appointment.create({data:{patientId:b.patientId,therapistId:b.therapistId,startAt,endAt,durationMinutes:actualDuration!,treatmentType,reason:treatmentType,notes:b.notes,status},include:{patient:{select:{id:true,patientCode:true,firstName:true,lastName:true,phone:true}},therapist:true}});
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable}); }
    catch(error:any){if(isAppointmentConflict(error))throw new ConflictException('The patient or physiotherapist already has an appointment during this time');throw error;}
    await this.audit(u.id,'CREATE','Appointment',appt.id); return appt;
  }
  @Patch('appointments/:id') @RequirePermission('appointments.manage')
  async updateAppointment(@Param('id') id:string,@Body() b:any,@CurrentUser() u:any) {
    const old=await this.db.appointment.findUnique({where:{id},include:{session:true}});if(!old)throw new NotFoundException('Appointment not found');
    const patientId=b.patientId||old.patientId,therapistId=b.therapistId||old.therapistId,status=b.status||old.status;
    if(!['SCHEDULED','CONFIRMED','COMPLETED','CANCELLED','NO_SHOW'].includes(status))throw new BadRequestException('Invalid appointment status');
    if(old.status==='COMPLETED'&&status!=='COMPLETED')throw new BadRequestException('A completed appointment cannot be changed to another status');
    const durationMinutes=b.durationMinutes!==undefined?Number(b.durationMinutes):old.durationMinutes;
    const startAt=b.startAt?new Date(b.startAt):old.startAt;
    const endAt=b.endAt?new Date(b.endAt):b.startAt?new Date(startAt.getTime()+durationMinutes*60_000):old.endAt;
    const actualDuration=appointmentDuration(startAt,endAt);if(!validAppointmentRange(startAt,endAt)||actualDuration===null||actualDuration!==durationMinutes)throw new BadRequestException('Appointment duration must be 15 to 240 minutes in 15-minute increments');
    const treatmentType=b.treatmentType!==undefined?String(b.treatmentType).trim():old.treatmentType||old.reason||'';if(!treatmentType)throw new BadRequestException('Treatment type is required');
    const rescheduled=Boolean(b.startAt||b.endAt||b.durationMinutes!==undefined||b.therapistId||b.patientId),needsSlotCheck=status!=='CANCELLED'&&(rescheduled||old.status==='CANCELLED');
    let updated;
    try{updated=await this.db.$transaction(async tx=>{
      if(needsSlotCheck)await this.validateAppointmentSlot(tx,patientId,therapistId,startAt,endAt,id);
      const appointment=await tx.appointment.update({where:{id},data:{patientId,therapistId,startAt,endAt,durationMinutes:actualDuration!,treatmentType,reason:treatmentType,notes:b.notes===undefined?undefined:b.notes,status},include:{patient:{select:{id:true,patientCode:true,firstName:true,lastName:true,phone:true}},therapist:true,session:true}});
      if(status==='COMPLETED'&&!appointment.session){const plan=await tx.treatmentPlan.findFirst({where:{patientId,active:true},orderBy:{createdAt:'desc'}});if(plan)await tx.treatmentSession.create({data:{treatmentPlanId:plan.id,therapistId,appointmentId:id,sessionDate:startAt,completed:true,progressNotes:b.notes||undefined}});}
      if(status==='CANCELLED'&&appointment.session)await tx.treatmentSession.update({where:{id:appointment.session.id},data:{completed:false}});
      return appointment;
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}catch(error:any){if(isAppointmentConflict(error))throw new ConflictException('The patient or physiotherapist already has an appointment during this time');throw error;}
    await this.audit(u.id,status==='CANCELLED'?'CANCEL':status==='COMPLETED'?'COMPLETE':'UPDATE','Appointment',id);return updated;
  }
  @Delete('appointments/:id') @RequirePermission('appointments.manage')
  async deleteAppointment(@Param('id') id:string,@CurrentUser() u:any){const appointment=await this.db.appointment.findUnique({where:{id},include:{session:true}});if(!appointment)throw new NotFoundException('Appointment not found');if(appointment.status==='COMPLETED'||appointment.session)throw new BadRequestException('Completed appointments remain in the patient history; cancel instead of deleting');await this.db.appointment.delete({where:{id}});await this.audit(u.id,'DELETE','Appointment',id);return {ok:true};}

  @Get('treatments') @RequirePermission('treatments.manage')
  async treatments(@Query('page') page?:string,@Query('limit') limit?:string) { const window=paginationWindow(page,limit,100);const rows=await this.db.treatmentPlan.findMany({include:{patient:true,therapist:true,sessions:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:window?window.take+1:100,skip:window?.skip??0});return window?pageResponse(rows,window):rows; }
  @Post('treatments') @RequirePermission('treatments.manage')
  async createTreatment(@Body() b:any,@CurrentUser() u:any) {
    if(typeof b.patientId!=='string')throw new BadRequestException('Patient is required');
    const prescribedSessions=Number(b.prescribedSessions);if(!Number.isInteger(prescribedSessions)||prescribedSessions<1||prescribedSessions>500)throw new BadRequestException('Prescribed sessions must be an integer between 1 and 500');
    const startDate=optionalDate(b.startDate,'Treatment start date');
    for(const [key,max] of [['diagnosis',500],['goals',5000]] as const)if(b[key]!==undefined&&(typeof b[key]!=='string'||b[key].length>max))throw new BadRequestException(`${key} must be text of at most ${max} characters`);
    const patient=await this.db.patient.findUnique({where:{id:b.patientId},select:{id:true,active:true,status:true}});if(!patient||!patient.active||patient.status==='ARCHIVED')throw new BadRequestException('Select an active patient');
    if(b.therapistId&&!await this.db.therapist.findFirst({where:{id:b.therapistId,active:true},select:{id:true}}))throw new BadRequestException('Active physiotherapist not found');
    const x=await this.db.treatmentPlan.create({data:{patientId:b.patientId,therapistId:b.therapistId||undefined,diagnosis:b.diagnosis?.trim()||undefined,goals:b.goals?.trim()||undefined,prescribedSessions,startDate}});await this.audit(u.id,'CREATE','TreatmentPlan',x.id);return x;
  }
  @Post('treatments/:id/sessions') @RequirePermission('patients.medical.write')
  async addSession(@Param('id') id:string,@Body() b:any,@CurrentUser() u:any) {
    if(typeof b.therapistId!=='string')throw new BadRequestException('Physiotherapist is required');
    if(b.completed!==undefined&&typeof b.completed!=='boolean')throw new BadRequestException('Completed must be a boolean');
    if(b.progressNotes!==undefined&&(typeof b.progressNotes!=='string'||b.progressNotes.length>5000))throw new BadRequestException('Session notes must be text of at most 5000 characters');
    const [plan,therapist]=await Promise.all([this.db.treatmentPlan.findUnique({where:{id},select:{id:true,active:true,therapistId:true}}),this.db.therapist.findFirst({where:{id:b.therapistId,active:true},select:{id:true}})]);
    if(!plan)throw new NotFoundException('Treatment plan not found');if(!plan.active)throw new BadRequestException('Cannot add a session to an inactive treatment plan');if(!therapist)throw new BadRequestException('Active physiotherapist not found');if(plan.therapistId&&plan.therapistId!==b.therapistId)throw new BadRequestException('Session physiotherapist does not match the treatment plan');
    const sessionDate=optionalDate(b.sessionDate,'Session date')||new Date();
    const x=await this.db.treatmentSession.create({data:{treatmentPlanId:id,therapistId:b.therapistId,sessionDate,progressNotes:b.progressNotes?.trim()||undefined,completed:b.completed===true}});await this.audit(u.id,'CREATE','TreatmentSession',x.id);return x;
  }

  @Get('payments') @RequirePermission('finance.read')
  async payments(@Query('page') page?:string,@Query('limit') limit?:string) { const window=paginationWindow(page,limit,100);const rows=await this.db.payment.findMany({include:{patient:true,invoice:true},orderBy:[{paidAt:'desc'},{id:'desc'}],take:window?window.take+1:200,skip:window?.skip??0});return window?pageResponse(rows,window):rows; }
  @Post('payments') @RequirePermission('finance.manage')
  async createPayment(@Body() b:any,@CurrentUser() u:any) {
    if(typeof b.patientId!=='string'||!['CASH','BANK_TRANSFER','CARD','INSURANCE','OTHER'].includes(b.method))throw new BadRequestException('Patient and valid payment method are required');if(b.method==='INSURANCE'&&!b.invoiceId)throw new BadRequestException('Insurance reimbursements must be linked to an invoice');
    const amount=positiveAmount(b.amount,'Payment amount');
    for(const [key,max] of [['reference',255],['description',1000]] as const)if(b[key]!==undefined&&(typeof b[key]!=='string'||b[key].length>max))throw new BadRequestException(`${key} must be text of at most ${max} characters`);
    let p;
    if(b.invoiceId){
      try{p=await this.db.$transaction(async tx=>{
        const invoice=await tx.invoice.findUnique({where:{id:b.invoiceId},include:{payments:true}});if(!invoice)throw new NotFoundException('Invoice not found');if(invoice.patientId!==b.patientId)throw new BadRequestException('Invoice does not belong to the selected patient');
        const paidForShare=invoice.payments.filter((payment:any)=>b.method==='INSURANCE'?payment.method==='INSURANCE':payment.method!=='INSURANCE').reduce((sum:number,payment:any)=>sum+Number(payment.amount),0);const limit=Number(b.method==='INSURANCE'?invoice.insuranceShare:invoice.patientShare);const remaining=limit-paidForShare;if(amount>remaining+0.0005)throw new BadRequestException(b.method==='INSURANCE'?'Payment exceeds the outstanding insurance share':'Payment exceeds the outstanding patient share');
        return tx.payment.create({data:{patientId:b.patientId,invoiceId:b.invoiceId,amount:new Prisma.Decimal(amount),method:b.method,reference:b.reference?.trim()||undefined,description:b.description?.trim()||undefined}});
      },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});}
      catch(error:any){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2034')throw new ConflictException('Invoice balance changed during payment; refresh and try again');throw error;}
    }else{
      if(!await this.db.patient.findUnique({where:{id:b.patientId},select:{id:true}}))throw new NotFoundException('Patient not found');
      p=await this.db.payment.create({data:{patientId:b.patientId,amount:new Prisma.Decimal(amount),method:b.method,reference:b.reference?.trim()||undefined,description:b.description?.trim()||undefined}});
    }
    await this.audit(u.id,'CREATE','Payment',p.id);return p;
  }
  @Get('invoices') @RequirePermission('finance.read')
  async invoices() { return (await this.db.invoice.findMany({include:{patient:true,payments:true},orderBy:{issuedAt:'desc'},take:500})).map(i=>{const patientPaid=i.payments.filter((p:any)=>p.method!=='INSURANCE').reduce((sum:number,p:any)=>sum+Number(p.amount),0),insurancePaid=i.payments.filter((p:any)=>p.method==='INSURANCE').reduce((sum:number,p:any)=>sum+Number(p.amount),0);return {...i,paid:patientPaid+insurancePaid,patientPaid,insurancePaid,patientBalance:Math.max(0,Number(i.patientShare)-patientPaid),insuranceBalance:Math.max(0,Number(i.insuranceShare)-insurancePaid)}}); }
  @Get('invoices/:id') @RequirePermission('finance.read')
  invoice(@Param('id') id:string) { return this.db.invoice.findUnique({where:{id},include:{patient:true,payments:{orderBy:{paidAt:'asc'}}}}); }
  @Post('invoices') @RequirePermission('finance.manage')
  async createInvoice(@Body() b:any,@CurrentUser() u:any) { if(typeof b.patientId!=='string')throw new BadRequestException('Patient is required');const total=positiveAmount(b.total,'Invoice total'),dueAt=optionalDate(b.dueAt,'Due date');const patient=await this.db.patient.findUnique({where:{id:b.patientId},select:{id:true,insuranceProvider:true,insuranceMembershipNumber:true,insuranceCoveragePercent:true,insurance:{orderBy:{createdAt:'desc'},take:1,select:{policyNumber:true}}}});if(!patient)throw new BadRequestException('Patient not found');const percent=patient.insuranceProvider||patient.insuranceMembershipNumber||patient.insurance?.[0]?.policyNumber?Number(patient.insuranceCoveragePercent||0):0;if(percent<0||percent>100)throw new BadRequestException('Patient insurance coverage percentage is invalid');const insurer=Math.round(total*percent*10)/1000,patientShare=Math.round((total-insurer)*1000)/1000;const i=await this.db.invoice.create({data:{number:`INV-${new Date().getFullYear()}-${randomUUID().slice(0,8).toUpperCase()}`,patientId:b.patientId,total:new Prisma.Decimal(total),coveragePercent:new Prisma.Decimal(percent),insuranceShare:new Prisma.Decimal(insurer),patientShare:new Prisma.Decimal(patientShare),dueAt}});await this.audit(u.id,'CREATE','Invoice',i.id);return i; }
  @Post('invoices/:id/payments') @RequirePermission('finance.manage')
  async payInvoice(@Param('id') id:string,@Body() b:any,@CurrentUser() u:any) { const amount=positiveAmount(b.amount,'Payment amount');if(!['CASH','BANK_TRANSFER','CARD','INSURANCE','OTHER'].includes(b.method))throw new BadRequestException('Valid payment method is required');let result;try{result=await this.db.$transaction(async tx=>{const invoice=await tx.invoice.findUnique({where:{id},include:{payments:true}});if(!invoice)throw new NotFoundException('Invoice not found');const paidForShare=invoice.payments.filter((payment:any)=>b.method==='INSURANCE'?payment.method==='INSURANCE':payment.method!=='INSURANCE').reduce((sum:number,payment:any)=>sum+Number(payment.amount),0);const limit=Number(b.method==='INSURANCE'?invoice.insuranceShare:invoice.patientShare);const remaining=limit-paidForShare;if(amount>remaining+0.0005)throw new BadRequestException(b.method==='INSURANCE'?'Payment exceeds the outstanding insurance share':'Payment exceeds the outstanding patient share');return tx.payment.create({data:{patientId:invoice.patientId,invoiceId:id,amount:new Prisma.Decimal(amount),method:b.method,reference:typeof b.reference==='string'?b.reference.trim().slice(0,255):undefined}})},{isolationLevel:Prisma.TransactionIsolationLevel.Serializable})}catch(error:any){if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2034')throw new ConflictException('Invoice balance changed during payment; refresh and try again');throw error}await this.audit(u.id,'CREATE','Payment',result.id);return result; }
  @Get('expenses') @RequirePermission('finance.read')
  expenses() { return this.db.expense.findMany({orderBy:{incurredAt:'desc'},take:200}); }
  @Post('expenses') @RequirePermission('finance.manage')
  async createExpense(@Body() b:any,@CurrentUser() u:any) { const category=typeof b.category==='string'?b.category.trim():'';const description=typeof b.description==='string'?b.description.trim():'';if(!category||category.length>120||!description||description.length>2000)throw new BadRequestException('Expense category and description are required and must be within their length limits');const amount=positiveAmount(b.amount,'Expense amount'),incurredAt=optionalDate(b.incurredAt,'Expense date');const x=await this.db.expense.create({data:{category,description,amount:new Prisma.Decimal(amount),incurredAt}}); await this.audit(u.id,'CREATE','Expense',x.id); return x; }
  @Get('insurance/claims') @RequirePermission('insurance.manage')
  async claims(@Query('page') page?:string,@Query('limit') limit?:string) { const window=paginationWindow(page,limit,100);const rows=await this.db.insuranceClaim.findMany({include:{patient:true,company:true,documents:true},orderBy:[{createdAt:'desc'},{id:'desc'}],take:window?window.take+1:200,skip:window?.skip??0});return window?pageResponse(rows,window):rows; }
  @Get('insurance/companies') @RequirePermission('insurance.manage')
  insuranceCompanies() { return this.db.insuranceCompany.findMany({where:{active:true},orderBy:[{name:'asc'},{id:'asc'}],take:500}); }
  @Patch('insurance/claims/:id') @RequirePermission('insurance.manage')
  async updateClaim(@Param('id') id:string,@Body() b:any,@CurrentUser() u:any) { const current=await this.db.insuranceClaim.findUnique({where:{id}});if(!current)throw new NotFoundException('Insurance claim not found');const transitions:any={DRAFT:['SUBMITTED'],SUBMITTED:['UNDER_REVIEW','APPROVED','REJECTED'],UNDER_REVIEW:['APPROVED','REJECTED'],APPROVED:['PAID'],REJECTED:[],PAID:[]};if(b.status!==undefined&&b.status!==current.status&&!transitions[current.status]?.includes(b.status))throw new BadRequestException('Invalid insurance claim status transition');const reimbursed=b.reimbursed===undefined?undefined:Number(b.reimbursed);if(reimbursed!==undefined&&(!Number.isFinite(reimbursed)||reimbursed<0||reimbursed>Number(current.amount)||Math.abs(reimbursed*1000-Math.round(reimbursed*1000))>1e-7))throw new BadRequestException('Reimbursed amount must be between zero and the claim amount with at most three decimals');const x=await this.db.insuranceClaim.update({where:{id},data:{status:b.status,reimbursed:reimbursed===undefined?undefined:new Prisma.Decimal(reimbursed),notes:b.notes===undefined?undefined:typeof b.notes==='string'?b.notes.trim().slice(0,2000):'',submittedAt:b.status==='SUBMITTED'?new Date():undefined,resolvedAt:['APPROVED','REJECTED','PAID'].includes(b.status)?new Date():undefined}}); await this.audit(u.id,'UPDATE','InsuranceClaim',id); return x; }

  @Get('dashboard') @RequirePermission('reports.read')
  async dashboard(@CurrentUser() user:any) {
    const now=new Date(), start=new Date(now.getFullYear(),now.getMonth(),1), tomorrow=new Date(now); tomorrow.setDate(now.getDate()+1); tomorrow.setHours(0,0,0,0);
    const [patients,therapists,todayAppointments,completedSessions,revenue,outstandingClaims,openInvoiceCount]=await Promise.all([
      this.db.patient.count({where:{active:true}}),this.db.therapist.count({where:{active:true}}),this.db.appointment.count({where:{startAt:{gte:new Date(now.getFullYear(),now.getMonth(),now.getDate()),lt:tomorrow},status:{not:'CANCELLED'}}}),
      this.db.treatmentSession.count({where:{completed:true,sessionDate:{gte:start}}}),this.db.payment.aggregate({where:{paidAt:{gte:start}},_sum:{amount:true}}),this.db.insuranceClaim.count({where:{status:{in:['SUBMITTED','UNDER_REVIEW','APPROVED']}}}),
      this.db.$queryRaw<Array<{count:number}>>(Prisma.sql`SELECT COUNT(*)::int AS count FROM (SELECT i.id FROM "Invoice" i LEFT JOIN "Payment" p ON p."invoiceId" = i.id GROUP BY i.id HAVING i.total - COALESCE(SUM(p.amount), 0) > 0.0005) AS open_invoices`)
    ]);
    return {patients,therapists,todayAppointments,completedSessions,monthlyRevenue:user.permissions.includes('finance.read')?revenue._sum.amount||0:null,outstandingClaims:user.permissions.includes('insurance.manage')?outstandingClaims:null,outstandingPayments:user.permissions.includes('finance.read')?openInvoiceCount[0]?.count||0:null};
  }

  @Get('reports/financial.csv') @RequirePermission('finance.read')
  async financialReport() {
    const [payments,expenses]=await Promise.all([this.db.payment.findMany({include:{patient:true},orderBy:{paidAt:'asc'}}),this.db.expense.findMany({orderBy:{incurredAt:'asc'}})]);
    const quote=(v:any)=>{let text=String(v??'');if(typeof v==='string'&&/^[\s]*[=+@-]/.test(text))text=`'${text}`;return `"${text.replace(/"/g,'""')}"`;};
    const lines=['type,date,party,description,method,amount,currency',...payments.map(p=>['income',p.paidAt.toISOString(),`${p.patient.firstName} ${p.patient.lastName}`,p.description,p.method,p.amount,'TND'].map(quote).join(',')),...expenses.map(e=>['expense',e.incurredAt.toISOString(),e.category,e.description,'',-Number(e.amount),'TND'].map(quote).join(','))];
    return {filename:`financial-report-${new Date().toISOString().slice(0,10)}.csv`,content:lines.join('\r\n')};
  }

  @Get('finance/summary') @RequirePermission('finance.read')
  async financeSummary(@Query('from') from?:string,@Query('to') to?:string) {
    const range=dateRange(from,to,'Finance summary');if(!range.from||!range.to)throw new BadRequestException('Finance summary requires a start and end date');
    if(range.to.getTime()-range.from.getTime()>370*24*60*60*1000)throw new BadRequestException('Finance summary range cannot exceed 370 days');
    const timeZone=process.env.CLINIC_TIME_ZONE||'Europe/Paris';
    const [paymentMonths,expenseMonths,invoiceBalances]=await Promise.all([
      this.db.$queryRaw<Array<{month:string;amount:string}>>(Prisma.sql`SELECT to_char(date_trunc('month', "paidAt" AT TIME ZONE ${timeZone}), 'YYYY-MM') AS month, COALESCE(SUM(amount),0)::text AS amount FROM "Payment" WHERE "paidAt">=${range.from} AND "paidAt"<${range.to} GROUP BY 1 ORDER BY 1`),
      this.db.$queryRaw<Array<{month:string;amount:string}>>(Prisma.sql`SELECT to_char(date_trunc('month', "incurredAt" AT TIME ZONE ${timeZone}), 'YYYY-MM') AS month, COALESCE(SUM(amount),0)::text AS amount FROM "Expense" WHERE "incurredAt">=${range.from} AND "incurredAt"<${range.to} GROUP BY 1 ORDER BY 1`),
      this.db.$queryRaw<Array<{receivables:string;overdue:number}>>(Prisma.sql`WITH balances AS (SELECT i.id, i."dueAt", i.total-COALESCE(SUM(p.amount),0) AS remaining FROM "Invoice" i LEFT JOIN "Payment" p ON p."invoiceId"=i.id GROUP BY i.id, i."dueAt", i.total) SELECT COALESCE(SUM(GREATEST(remaining,0)),0)::text AS receivables, COUNT(*) FILTER (WHERE "dueAt"<CURRENT_DATE AND remaining>0.0005)::int AS overdue FROM balances`)
    ]);
    return {paymentMonths,expenseMonths,receivables:invoiceBalances[0]?.receivables||'0',overdueInvoices:invoiceBalances[0]?.overdue||0};
  }
}
