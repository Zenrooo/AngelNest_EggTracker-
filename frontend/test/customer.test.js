import test from 'node:test';
import assert from 'node:assert/strict';
import { canViewCustomers, canManageCustomers, customerErrors, customerPatch, saleLines, accountErrors } from '../src/customers.js';

test('customer navigation and management permissions match the backend contract', () => {
  for (const role of ['Farm Manager', 'Sales Staff']) {
    assert.equal(canViewCustomers(role), true);
    assert.equal(canManageCustomers(role), true);
  }
  assert.equal(canViewCustomers('Accountant'), true);
  assert.equal(canManageCustomers('Accountant'), false);
  for (const role of ['Farm Worker', 'Inventory Staff', 'Unknown']) {
    assert.equal(canViewCustomers(role), false);
    assert.equal(canManageCustomers(role), false);
  }
});
test('customer forms accept international names and optional contacts while rejecting invalid inputs', () => {
  assert.deepEqual(customerErrors({customer_name:'  José Dela Cruz  ',contact_no:''}), {});
  assert.deepEqual(customerErrors({customer_name:'Customer',contact_no:'09000000000'}), {});
  for (const customer_name of ['', ' ', 'a'.repeat(51), 'Bad\u0000name'])
    assert.ok(customerErrors({customer_name,contact_no:''}).customer_name);
  for (const contact_no of ['123','09abc','090000000000',' 09000000000'])
    assert.ok(customerErrors({customer_name:'Customer',contact_no}).contact_no);
});
test('customer corrections send only changed fields and clear contact explicitly', () => {
  const original={customer_id:'CUS-0001',customer_name:'Customer',contact_no:'09000000000'};
  assert.deepEqual(customerPatch(original,{customer_name:'  Customer ',contact_no:'09000000000'}), {});
  assert.deepEqual(customerPatch(original,{customer_name:'Correction',contact_no:'09000000000'}), {customer_name:'Correction'});
  assert.deepEqual(customerPatch(original,{customer_name:'Customer',contact_no:''}), {contact_no:null});
});

test('saleLines lists each egg size and quantity of a sale', () => {
  assert.equal(saleLines([{ size_id: 'S', quantity: 20 }, { size_id: 'M', quantity: 30 }]), 'S × 20, M × 30');
  assert.equal(saleLines(undefined), '');
});

test('accountErrors requires a valid email and a 10 to 72 character password', () => {
  assert.deepEqual(accountErrors({ email: 'a@b.ph', password: 'long-enough-1' }), {});
  assert.ok(accountErrors({ email: 'nope', password: 'long-enough-1' }).email);
  assert.ok(accountErrors({ email: 'a@b.ph', password: 'short' }).password);
  assert.ok(accountErrors({ email: 'a@b.ph', password: 'x'.repeat(73) }).password);
});
