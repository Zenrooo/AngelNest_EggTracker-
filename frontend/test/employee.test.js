import test from 'node:test';
import assert from 'node:assert/strict';
import {canManageEmployees,employeeErrors,employeePatch,employeeMatches,changesEmployeeAccess} from '../src/employees.js';
const valid={fname:'José',mname:'',lname:'Dela Cruz',contact_no:'',position:'Farm Worker',status:'Inactive'};

test('employee administration navigation is limited to the recognized manager role',()=>{
 assert.equal(canManageEmployees('Farm Manager'),true);
 for(const role of ['Farm Worker','Inventory Staff','Sales Staff','Accountant','Administrator',null])assert.equal(canManageEmployees(role),false);
});
test('employee fields match name, role, status and mobile constraints',()=>{
 assert.deepEqual(employeeErrors(valid),{});
 assert.deepEqual(employeeErrors({...valid,contact_no:'09000000000',mname:'Middle'}),{});
 for(const [key,value] of [['fname',''],['lname','x'.repeat(21)],['mname',' '],['fname','Bad\u0000name'],['position','Production Staff'],['status','active'],['contact_no','09123']])
  assert.ok(employeeErrors({...valid,[key]:value})[key]);
});
test('employee PATCH preserves omitted fields and explicitly clears optional values',()=>{
 const original={...valid,mname:'Middle',contact_no:'09000000000',employee_id:'EMP-0002'};
 assert.deepEqual(employeePatch(original,{fname:' José '}),{});
 assert.deepEqual(employeePatch(original,{lname:'Correction'}),{lname:'Correction'});
 assert.deepEqual(employeePatch(original,{mname:'',contact_no:''}),{mname:null,contact_no:null});
 assert.equal(changesEmployeeAccess({fname:'Correction'}),false);
 assert.equal(changesEmployeeAccess({position:'Sales Staff'}),true);
 assert.equal(changesEmployeeAccess({status:'Inactive'}),true);
});
test('loaded employee filtering matches ID, full name, role and status without inventing records',()=>{
 const row={...valid,employee_id:'EMP-0002'};
 for(const query of ['EMP-0002','josé dela','farm worker','inactive',''])assert.equal(employeeMatches(row,query),true);
 assert.equal(employeeMatches(row,'missing'),false);
});

