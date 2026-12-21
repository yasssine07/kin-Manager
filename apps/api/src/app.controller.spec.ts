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

  it('requires an existing appointment for a presence check-in', async () => {
    const db:any={appointment:{findUnique:jest.fn(),updateMany:jest.fn()},auditLog:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.createPresence({patientId:'patient-1',therapistId:'therapist-1'},{id:'admin'})).rejects.toThrow('Select an existing appointment');
    expect(db.appointment.findUnique).not.toHaveBeenCalled();
    expect(db.appointment.updateMany).not.toHaveBeenCalled();
  });

  it('does not record the same appointment arrival twice', async () => {
    const db:any={appointment:{findUnique:jest.fn().mockResolvedValue({id:'appointment-1',status:'CONFIRMED',checkedInAt:new Date()}),updateMany:jest.fn()},auditLog:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.checkInAppointment('appointment-1',{id:'admin'})).rejects.toThrow('already checked in');
    expect(db.appointment.updateMany).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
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

  it('rejects a payment that exceeds the remaining linked invoice balance', async () => {
    const tx:any={invoice:{findUnique:jest.fn().mockResolvedValue({id:'invoice-1',patientId:'patient-1',total:100,payments:[{amount:90}]})},payment:{create:jest.fn()}};
    const db:any={$transaction:jest.fn(async(work:any)=>work(tx)),auditLog:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.createPayment({patientId:'patient-1',invoiceId:'invoice-1',amount:15,method:'CASH'},{id:'admin'})).rejects.toThrow('exceeds the outstanding');
    expect(tx.payment.create).not.toHaveBeenCalled();
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });

  it('rejects a blank insurance company name before writing', async () => {
    const db:any={insuranceCompany:{create:jest.fn()},auditLog:{create:jest.fn()}};
    const controller=new AppController(db);
    await expect(controller.createInsuranceCompany({name:'   '},{id:'admin'})).rejects.toThrow();
    expect(db.insuranceCompany.create).not.toHaveBeenCalled();
  });

  it('maps a PostgreSQL exclusion violation to an HTTP conflict', async () => {
    const db:any={$transaction:jest.fn().mockRejectedValue(new Error('Postgres code 23P01: Appointment_therapist_no_overlap'))};
    const controller=new AppController(db);
    await expect(controller.createAppointment({patientId:'patient-1',therapistId:'therapist-1',startAt:'2035-01-01T10:00:00.000Z',durationMinutes:30,treatmentType:'Physiotherapy'},{id:'admin'})).rejects.toThrow('already has an appointment');
  });
});
