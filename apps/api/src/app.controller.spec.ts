import { AppController } from './app.controller';

describe('AppController input integrity', () => {
  it('includes inherited and per-user permission overrides in the user list', async () => {
    const users=[{id:'user-1',permissions:[{allowed:false,permission:{key:'patients.read'}}],role:{name:'RECEPTIONIST',permissions:[{permission:{key:'patients.read'}}]}}];
    const db:any={user:{findMany:jest.fn().mockResolvedValue(users)}};
    const controller=new AppController(db);
    await expect(controller.users()).resolves.toEqual(users);
    expect(db.user.findMany).toHaveBeenCalledWith(expect.objectContaining({select:expect.objectContaining({permissions:expect.any(Object),role:expect.objectContaining({select:expect.objectContaining({permissions:expect.any(Object)})})})}));
  });

  it('replaces user permission overrides transactionally and audits the change', async () => {
    const tx:any={userPermission:{deleteMany:jest.fn(),create:jest.fn()}};
    const db:any={user:{findUnique:jest.fn().mockResolvedValue({id:'user-1'})},permission:{findMany:jest.fn().mockResolvedValue([{id:'permission-1',key:'patients.read'}])},$transaction:jest.fn(async(work:any)=>work(tx)),auditLog:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.setUserPermissions('user-1',{permissions:[{key:'patients.read',allowed:false}]},{id:'admin-1'})).resolves.toEqual({ok:true});
    expect(tx.userPermission.deleteMany).toHaveBeenCalledWith({where:{userId:'user-1'}});
    expect(tx.userPermission.create).toHaveBeenCalledWith({data:{userId:'user-1',permissionId:'permission-1',allowed:false}});
    expect(db.auditLog.create).toHaveBeenCalledWith({data:{userId:'admin-1',action:'UPDATE_PERMISSIONS',entityType:'User',entityId:'user-1'}});
  });

  it('returns only a bounded audit page with non-clinical actor and event fields', async () => {
    const db:any={auditLog:{findMany:jest.fn().mockResolvedValue([])}};
    const controller=new AppController(db);
    await expect(controller.auditLogs()).resolves.toEqual([]);
    expect(db.auditLog.findMany).toHaveBeenCalledWith({take:200,skip:0,orderBy:[{createdAt:'desc'},{id:'desc'}],select:{id:true,action:true,entityType:true,entityId:true,createdAt:true,user:{select:{firstName:true,lastName:true,email:true}}}});
  });

  it('returns therapist pages with a continuation marker and a stable order', async () => {
    const db:any={therapist:{findMany:jest.fn().mockResolvedValue([{id:'t1'},{id:'t2'},{id:'t3'}])}};
    const controller=new AppController(db);
    await expect(controller.manageTherapists('', 'ALL','1','2')).resolves.toEqual({items:[{id:'t1'},{id:'t2'}],hasMore:true});
    expect(db.therapist.findMany).toHaveBeenCalledWith(expect.objectContaining({take:3,skip:0,orderBy:[{active:'desc'},{lastName:'asc'},{firstName:'asc'},{id:'asc'}]}));
  });

  it('calculates finance summaries from database aggregates rather than capped lists', async () => {
    const db:any={$queryRaw:jest.fn().mockResolvedValueOnce([{month:'2026-06',amount:'1250.25'}]).mockResolvedValueOnce([{month:'2026-06',amount:'300.00'}]).mockResolvedValueOnce([{receivables:'745.50',overdue:2}])};
    const controller=new AppController(db);
    await expect(controller.financeSummary('2026-06-01T00:00:00.000Z','2026-07-01T00:00:00.000Z')).resolves.toEqual({paymentMonths:[{month:'2026-06',amount:'1250.25'}],expenseMonths:[{month:'2026-06',amount:'300.00'}],receivables:'745.50',overdueInvoices:2});
    expect(db.$queryRaw).toHaveBeenCalledTimes(3);
  });

  it('requires bounded date ranges for finance summaries', async () => {
    const db:any={$queryRaw:jest.fn()};
    const controller=new AppController(db);
    await expect(controller.financeSummary('2025-01-01','2027-01-01')).rejects.toThrow('cannot exceed');
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });

  it('rejects non-positive expenses before writing', async () => {
    const db:any={expense:{create:jest.fn()},auditLog:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.createExpense({category:'Cabinet',description:'Rent',amount:-10},{id:'admin'})).rejects.toThrow();
    expect(db.expense.create).not.toHaveBeenCalled();
  });

  it('rejects an invalid payment amount before querying the patient', async () => {
    const db:any={patient:{findUnique:jest.fn()},payment:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.createPayment({patientId:'patient-1',amount:0,method:'CASH'},{id:'admin'})).rejects.toThrow();
    expect(db.patient.findUnique).not.toHaveBeenCalled();
    expect(db.payment.create).not.toHaveBeenCalled();
  });

  it('rejects illegal insurance claim status transitions', async () => {
    const db:any={insuranceClaim:{findUnique:jest.fn().mockResolvedValue({id:'claim-1',status:'DRAFT',amount:100}),update:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.updateClaim('claim-1',{status:'PAID'},{id:'admin'})).rejects.toThrow();
    expect(db.insuranceClaim.update).not.toHaveBeenCalled();
  });

  it('registers arrival without appointment or physiotherapist and creates no appointment or session', async () => {
    const attendance={id:'attendance-1',patientId:'patient-1',appointmentId:null,therapistId:null,status:'PRESENT'};
    const tx:any={attendance:{findFirst:jest.fn().mockResolvedValue(null),create:jest.fn().mockResolvedValue(attendance)},attendanceAssignment:{create:jest.fn()}};
    const db:any={patient:{findUnique:jest.fn().mockResolvedValue({id:'patient-1',active:true})},$transaction:jest.fn(async(work:any)=>work(tx)),auditLog:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.createPresence({patientId:'patient-1'},{id:'receptionist'})).resolves.toEqual(attendance);
    expect(tx.attendance.create).toHaveBeenCalledWith({data:{patientId:'patient-1',therapistId:null,createdById:'receptionist'},include:expect.any(Object)});
    expect(tx.attendanceAssignment.create).not.toHaveBeenCalled();
    expect(db).not.toHaveProperty('appointment');
    expect(db).not.toHaveProperty('treatmentSession');
  });

  it('keeps the scheduled physiotherapist when checking in an appointment', async () => {
    const appointment={id:'appointment-1',patientId:'patient-1',therapistId:'scheduled-therapist',status:'SCHEDULED',checkedInAt:null};
    const tx:any={appointment:{findUnique:jest.fn().mockResolvedValue(appointment),updateMany:jest.fn().mockResolvedValue({count:1})},attendance:{create:jest.fn().mockResolvedValue({id:'attendance-1'})},attendanceAssignment:{create:jest.fn()}};
    const db:any={appointment:{findUnique:jest.fn().mockResolvedValue({patientId:'patient-1'})},$transaction:jest.fn(async(work:any)=>work(tx)),auditLog:{create:jest.fn()}};const controller=new AppController(db);
    await controller.createPresence({patientId:'patient-1',appointmentId:'appointment-1'},{id:'receptionist'});
    expect(tx.attendance.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({appointmentId:'appointment-1',therapistId:'scheduled-therapist'})}));
    expect(tx.attendanceAssignment.create).toHaveBeenCalledWith({data:{attendanceId:'attendance-1',toTherapistId:'scheduled-therapist',changedById:'receptionist'}});
  });

  it('does not record the same appointment arrival twice', async () => {
    const tx:any={appointment:{findUnique:jest.fn().mockResolvedValue({id:'appointment-1',status:'CONFIRMED',checkedInAt:new Date()}),updateMany:jest.fn()},attendance:{create:jest.fn()},attendanceAssignment:{create:jest.fn()}};
    const db:any={$transaction:jest.fn(async(work:any)=>work(tx)),auditLog:{create:jest.fn()}};const controller=new AppController(db);
    await expect(controller.checkInAppointment('appointment-1',{id:'admin'})).rejects.toThrow('already checked in');
    expect(tx.appointment.updateMany).not.toHaveBeenCalled();expect(tx.attendance.create).not.toHaveBeenCalled();expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('records the history when assigning a therapist to an unassigned arrival', async () => {
    const tx:any={attendance:{findUnique:jest.fn().mockResolvedValue({id:'attendance-1',therapistId:null,appointmentId:null}),update:jest.fn().mockResolvedValue({id:'attendance-1',therapistId:'therapist-1'})},attendanceAssignment:{create:jest.fn()}};
    const db:any={therapist:{findFirst:jest.fn().mockResolvedValue({id:'therapist-1'})},$transaction:jest.fn(async(work:any)=>work(tx)),auditLog:{create:jest.fn()}};const controller=new AppController(db);
    await controller.assignPresence('attendance-1',{therapistId:'therapist-1'},{id:'receptionist'});
    expect(tx.attendanceAssignment.create).toHaveBeenCalledWith({data:{attendanceId:'attendance-1',fromTherapistId:null,toTherapistId:'therapist-1',changedById:'receptionist'}});
  });

  it('rejects treatment plans with invalid session counts before querying data', async () => {
    const db:any={patient:{findUnique:jest.fn()},treatmentPlan:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.createTreatment({patientId:'patient-1',prescribedSessions:0},{id:'admin'})).rejects.toThrow();
    expect(db.patient.findUnique).not.toHaveBeenCalled();
    expect(db.treatmentPlan.create).not.toHaveBeenCalled();
  });

  it('rejects treatment sessions assigned to a different physiotherapist', async () => {
    const db:any={treatmentPlan:{findUnique:jest.fn().mockResolvedValue({id:'plan-1',active:true,therapistId:'therapist-1'})},therapist:{findFirst:jest.fn().mockResolvedValue({id:'therapist-2'})},treatmentSession:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.addSession('plan-1',{therapistId:'therapist-2'},{id:'admin'})).rejects.toThrow('does not match');
    expect(db.treatmentSession.create).not.toHaveBeenCalled();
  });

  it('splits new invoice totals using the patient policy coverage and preserves millieme precision', async () => {
    const db:any={patient:{findUnique:jest.fn().mockResolvedValue({id:'patient-1',insuranceProvider:'CNAM',insuranceMembershipNumber:'POL-1',insuranceCoveragePercent:70})},invoice:{create:jest.fn().mockImplementation(async({data}:any)=>data)},auditLog:{create:jest.fn()}};
    const controller=new AppController(db);const invoice=await controller.createInvoice({patientId:'patient-1',total:38.75},{id:'finance'});
    expect(Number(invoice.insuranceShare)).toBe(27.125);expect(Number(invoice.patientShare)).toBe(11.625);expect(Number(invoice.patientShare)+Number(invoice.insuranceShare)).toBe(Number(invoice.total));
  });

  it('caps insurance reimbursement payments at the invoice insurance share', async () => {
    const tx:any={invoice:{findUnique:jest.fn().mockResolvedValue({id:'invoice-1',patientId:'patient-1',patientShare:60,insuranceShare:40,payments:[{amount:35,method:'INSURANCE'}]})},payment:{create:jest.fn()}};
    const db:any={$transaction:jest.fn(async(work:any)=>work(tx)),auditLog:{create:jest.fn()}};const controller=new AppController(db);
    await expect(controller.createPayment({patientId:'patient-1',invoiceId:'invoice-1',amount:10,method:'INSURANCE'},{id:'finance'})).rejects.toThrow('outstanding insurance share');
    expect(tx.payment.create).not.toHaveBeenCalled();
  });

  it('blocks access to medical images without the medical read permission', async () => {
    const db:any={medicalDocument:{findFirst:jest.fn().mockResolvedValue({id:'doc-1',patientId:'patient-1',type:'IMAGING'})}};const controller=new AppController(db);
    await expect(controller.downloadPatientDocument('patient-1','doc-1',{permissions:[]},{set:jest.fn()})).rejects.toThrow('Medical record permission required');
  });

  it('blocks medical image deletion without the medical write permission', async () => {
    const db:any={medicalDocument:{findFirst:jest.fn().mockResolvedValue({id:'doc-1',type:'IMAGING',storageKey:'patients/patient-1/key'}),delete:jest.fn()}};const controller=new AppController(db);
    await expect(controller.deletePatientDocument('patient-1','doc-1',{id:'receptionist',permissions:[]})).rejects.toThrow('Medical record permission required');
    expect(db.medicalDocument.delete).not.toHaveBeenCalled();
  });

  it('rejects a payment that exceeds the remaining linked invoice balance', async () => {
    const tx:any={invoice:{findUnique:jest.fn().mockResolvedValue({id:'invoice-1',patientId:'patient-1',total:100,patientShare:100,insuranceShare:0,payments:[{amount:90,method:'CASH'}]})},payment:{create:jest.fn()}};
    const db:any={$transaction:jest.fn(async(work:any)=>work(tx)),auditLog:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.createPayment({patientId:'patient-1',invoiceId:'invoice-1',amount:15,method:'CASH'},{id:'admin'})).rejects.toThrow('exceeds the outstanding');
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('maps a PostgreSQL exclusion violation to an HTTP conflict', async () => {
    const db:any={$transaction:jest.fn().mockRejectedValue(new Error('Postgres code 23P01: Appointment_therapist_no_overlap'))};
    const controller=new AppController(db);
    await expect(controller.createAppointment({patientId:'patient-1',therapistId:'therapist-1',startAt:'2035-01-01T10:00:00.000Z',durationMinutes:30,treatmentType:'Physiotherapy'},{id:'admin'})).rejects.toThrow('already has an appointment');
  });
});
