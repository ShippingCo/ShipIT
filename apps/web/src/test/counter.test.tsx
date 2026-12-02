import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from '../App';
import { createScopeController } from '../operator/scope';
import { scopedApi } from '../data-access/scoped-api';
import { createBookingWorkflow } from '../booking/workflow';
import { receiptDto } from '../data-access/receipts';
import { quoteDto, taxDto } from '../data-access/commercial';
import { customerDto } from '../data-access/customers';
import * as f from './counter-fixture';
type Call={path:string;options:RequestInit};
let savedEntries:Record<string,unknown>[]=[];
let calls:Call[], override:((c:Call)=>Promise<Response>|undefined)|undefined;
const posts=(part:string)=>calls.filter(c=>c.path.startsWith(part)&&c.options.method==='POST');
const body=(c:Call)=>JSON.parse(c.options.body as string);
const key=(c:Call)=>(c.options.headers as Record<string,string>)['Idempotency-Key'];
beforeEach(()=>{
 window.location.hash='/business/new-booking';calls=[];override=undefined;savedEntries=[];vi.stubEnv('VITE_DATA_MODE','production');
 vi.stubGlobal('fetch',vi.fn(async(path:string,options:RequestInit={})=>{
  const c={path,options};calls.push(c);const result=override?.(c);if(result)return result;
  if(path==='/auth/bootstrap')return f.json({csrf_token:'synthetic-csrf'});
  if(path.startsWith('/api/v1/operator-context'))return f.json({...f.context,active_franchise_id:path.includes(f.B)?f.B:f.A});
  if(path.includes('/customers'))return f.json(options.method==='GET'&&path.includes('?')?{items:[f.customer],page:{has_more:false,next_cursor:null}}:f.customer,options.method==='POST'?201:200);
  if(path.startsWith('/api/v1/customer-account-choices'))return f.json({items:[],next_cursor:null});
  if(path.includes('/pricing/services'))return f.json({items:[],page:{has_more:false,next_cursor:null}});
  if(path.includes('/tax/settings'))return f.json({id:f.id(82),mode:'courier18',supplier_state:'27',version:1});
  if(path.includes('/pricing/versions'))return f.json(f.rateCard);
  if(path.startsWith('/api/v1/pricing/quote'))return f.json(f.quote);
  if(path.startsWith('/api/v1/tax/intents'))return f.json(f.intent);
  if(path.startsWith('/api/v1/tax/calculations'))return f.json(f.tax);
  if(path.startsWith('/api/v1/parcels'))return f.json({items:[{...f.booking.parcels[0],version:1,custody:'awaiting_intake',booking_id:f.bookingId,confirmed_at:f.now,sender:{...f.customer,source_customer_id:f.customerId,source_customer_version:1},recipient:{name:null,phone_normalized:null,phone_display:null,address:'Synthetic destination'}}],page:{next_cursor:null,has_more:false}});
  if(path.includes('/receipt'))return f.json(f.receipt);
  if(path.includes('/payments'))return f.json(options.method==='GET'?f.balance:{payment:f.balance,entry:{...body(c),id:f.id(16),kind:'collection',reversal_of:null,reason_code:null,version:1,occurred_at:f.now}},options.method==='POST'?201:200);
  if(path.includes('/attachments'))return f.json({items:[]});
  if(path.startsWith('/api/v1/bookings/entries?')){if(options.method==='POST'){const entry={id:f.id(300+savedEntries.length),state:'confirmed',organization_id:f.org,franchise_id:f.A,confirmed_at:f.now,data:body(c)};savedEntries.push(entry);return f.json(entry,201);}return f.json({items:savedEntries});}
  if(path.startsWith('/api/v1/bookings?'))return f.json(f.booking,201);
  if(path==='/auth/logout')return f.json({ok:true});
  throw new Error('Unexpected synthetic endpoint');
 }));
});
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.restoreAllMocks();});
const fill=(label:string,value:string)=>fireEvent.change(screen.getByLabelText(label,{exact:true}),{target:{value}});
async function start(){render(<App/>);await screen.findByRole('heading',{name:'New booking',level:1});}
function core(paid=false){fill('Customer name',f.customer.name);fill('WhatsApp number',f.customer.phone_display);fill('Delivery address','21 Fictional Street');fill('Destination city','SYN DEST');fill('Docket number','00123-A');fill('Weight (kg)','0.999');chooseService();fill('Freight ₹','125.51');fill('Packing ₹','2.49');if(!paid)fireEvent.click(screen.getByRole('button',{name:'To Pay'}));}
// Nothing is priced until a service is chosen (R-19): a pre-selected tier is a tier sold by
// accident, so the counter now makes the operator say which one — and so must the test.
const chooseService=()=>{const card=screen.queryByRole('radio',{name:/Standard/});if(card)fireEvent.click(card);else fill('Service','standard');};
async function calculate(){await waitFor(()=>expect(summary().getByText('₹151.04')).toBeVisible());}
async function entered(paid=false){await start();core(paid);await calculate();}
const summary=()=>within(screen.getByRole('complementary',{name:'Booking summary'}));
const save=()=>fireEvent.click(screen.getByRole('button',{name:/^Save booking/}));
const payBy=(label:string)=>fireEvent.click(screen.getByRole('button',{name:label}));
// A form that cannot become a booking names its button differently, before it is pressed.
const saveDraft=()=>fireEvent.click(screen.getByRole('button',{name:'Save as draft'}));
async function recalculate(){await calculate();}
function addPackage(number:number){fireEvent.click(screen.getByRole('button',{name:'Add package'}));fill('Parcel '+number+' docket number','SYN-PACK-'+number);fill('Package '+number+' · Weight (kg)','0.5');fireEvent.click(screen.getAllByRole('button',{name:'Use receiver from parcel 1'}).at(-1)!);}

describe('production counter API composition',{timeout:20000},()=>{
 it('keeps a blank form as a named draft, never as a confirmed booking',async()=>{
  await start();fill('Weight (kg)','');
  // The main button always means a booking; keeping a draft is its own, quieter action.
  expect(screen.getByRole('button',{name:'Save booking'})).toBeVisible();
  expect(screen.getByRole('button',{name:'Save as draft'})).toBeVisible();
  saveDraft();await screen.findByRole('heading',{name:'Draft saved'});
  expect(posts('/api/v1/bookings/entries?')).toHaveLength(1);
  expect(body(posts('/api/v1/bookings/entries?')[0]).fields).toMatchObject({name:'',phone:'',docket:'',weight:'',override:'',packing:''});
  expect(posts('/api/v1/bookings?')).toHaveLength(0);
  expect(posts('/api/v1/pricing/quote')).toHaveLength(0);
  expect(screen.getByRole('status')).toHaveTextContent('not a booking yet');
 });
 it('saves partial confirmed details without requiring freight, phone or destination',async()=>{
  await start();fill('Customer name','Partial sender');fill('Delivery address','Partial address');fill('Packing ₹','39');saveDraft();
  await screen.findByRole('heading',{name:'Draft saved'});
  expect(body(posts('/api/v1/bookings/entries?')[0]).fields).toMatchObject({name:'Partial sender',recipientAddress:'Partial address',phone:'',destination:'',packing:'3900',override:''});
 });
 it('retries an uncertain optional save with the same key and unchanged fields',async()=>{
  let fail=true;override=c=>c.path.startsWith('/api/v1/bookings/entries?')&&c.options.method==='POST'&&fail?Promise.reject(new TypeError('offline')):undefined;
  await start();fill('Customer name','Retained entry');saveDraft();await screen.findByText(/Outcome uncertain/);
  const first=posts('/api/v1/bookings/entries?')[0];expect(screen.getByLabelText('Customer name')).toBeDisabled();
  fail=false;fireEvent.click(screen.getByRole('button',{name:'Retry same booking'}));await screen.findByRole('heading',{name:'Draft saved'});
  const second=posts('/api/v1/bookings/entries?')[1];expect(key(second)).toBe(key(first));expect(body(second)).toEqual(body(first));expect(savedEntries).toHaveLength(1);
 });
 it('keeps one page in working order, sender then delivery then parcel then charges, with no separate steps',async()=>{
  // The order follows the conversation at the counter: who is sending, where it is going,
  // what it is, what it costs. The city and the delivery address sit together because they
  // answer the same question; freight leads packing because it is the larger figure.
  await start();
  expect(Array.from(document.querySelectorAll('.booking-layout .tf-label')).filter(e=>!e.closest('details')).map(e=>e.textContent)).toEqual(['WhatsApp number','Customer name','Destination city','Delivery address','Docket number','Weight (kg)','Length (cm)','Width (cm)','Height (cm)','Declared goods value ₹','Add to lot','Service','Freight ₹','Packing ₹']);
  for(const name of ['Customer','Delivery','Parcel','Charges','Booking summary'])expect(screen.getByRole('heading',{name})).toBeVisible();
  // A new booking starts with the cursor in the first field.
  expect(screen.getByLabelText('WhatsApp number')).toHaveFocus();
  for(const name of ['Photo','Video','Voice note','Add package','Save as draft','Discard this draft'])expect(screen.getByRole('button',{name})).toBeVisible();
  expect(screen.queryByRole('button',{name:'Create customer'})).toBeNull();expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByLabelText('Weight (kg)')).toHaveValue('1');expect(screen.getByRole('button',{name:'Cash now'})).toHaveAttribute('aria-pressed','true');
 });
 it('looks up repeat customers on phone blur and only fills the selected customer',async()=>{
  await start();fill('WhatsApp number',f.customer.phone_display);fireEvent.blur(screen.getByLabelText('WhatsApp number'));
  const recall=await screen.findByRole('button',{name:/Synthetic Sender.*fill it in/});expect(screen.getByLabelText('Customer name')).toHaveValue('');fireEvent.click(recall);
  expect(screen.getByLabelText('Customer name')).toHaveValue(f.customer.name);expect(posts('/api/v1/bookings?')).toHaveLength(0);
 });
 it('creates a new customer once when save is retried after a rejected booking',async()=>{
  let reject=true;override=c=>c.path.includes('/customers?')?Promise.resolve(f.json({items:[],page:{has_more:false,next_cursor:null}})):c.path.startsWith('/api/v1/bookings?')&&reject?Promise.resolve(f.json({error:{code:'VERSION_CONFLICT'}},409)):undefined;
  await entered();save();await screen.findByRole('alert');expect(posts(`/api/v1/organizations/${f.org}/franchises/${f.A}/customers`)).toHaveLength(1);
  reject=false;save();await screen.findByRole('heading',{name:'Booking saved'});expect(posts(`/api/v1/organizations/${f.org}/franchises/${f.A}/customers`)).toHaveLength(1);
 });
 it('asks which customer a reused phone belongs to instead of silently keeping a draft',async()=>{
  // A saved customer with this phone under a different name is not a reason to stop booking.
  await start();core();fill('Customer name','Another sender');save();
  const dialog=within(await screen.findByRole('dialog',{name:'Is this the same customer?'}));
  expect(posts('/api/v1/bookings/entries?')).toHaveLength(0);
  expect(posts(`/api/v1/organizations/${f.org}/franchises/${f.A}/customers`)).toHaveLength(0);
  expect(screen.queryByRole('heading',{name:'Draft saved'})).toBeNull();
  expect(dialog.getByText(f.customer.name)).toBeVisible();
  expect(dialog.getByText('Another sender')).toBeVisible();
  // Choosing the saved customer carries the same booking through to a real booking.
  fireEvent.click(dialog.getByText(f.customer.name).closest('button')!);
  await screen.findByRole('heading',{name:'Booking saved'});
  expect(posts('/api/v1/bookings?')).toHaveLength(1);
  expect(posts('/api/v1/bookings/entries?')).toHaveLength(0);
 });
 it('can keep the typed name as a new customer instead',async()=>{
  await start();core();fill('Customer name','Another sender');save();
  const dialog=within(await screen.findByRole('dialog',{name:'Is this the same customer?'}));
  fireEvent.click(dialog.getByText(/A different person/).closest('button')!);
  await screen.findByRole('heading',{name:'Booking saved'});
  expect(body(posts(`/api/v1/organizations/${f.org}/franchises/${f.A}/customers`)[0]).name).toBe('Another sender');
  expect(posts('/api/v1/bookings?')).toHaveLength(1);
 });
 it('never lets the customer question end in another draft',async()=>{
  // Reaching this dialog means Save booking was pressed on a complete form. A draft escape
  // here let a reopened draft loop straight back into another draft, forever.
  await start();core();fill('Customer name','Another sender');save();
  const dialog=within(await screen.findByRole('dialog',{name:'Is this the same customer?'}));
  expect(dialog.queryByRole('button',{name:/draft/i})).toBeNull();
  expect(posts('/api/v1/bookings/entries?')).toHaveLength(0);
  // Leaving the question unanswered returns to the form with everything still typed.
  fireEvent.click(dialog.getByRole('button',{name:'Keep editing'}));
  await waitFor(()=>expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByLabelText('Customer name')).toHaveValue('Another sender');
  expect(posts('/api/v1/bookings/entries?')).toHaveLength(0);
 });
 it('does not ask about a saved customer whose name differs only by case or spacing',async()=>{
  await start();core();fill('Customer name','  '+f.customer.name.toUpperCase()+' ');save();
  await screen.findByRole('heading',{name:'Booking saved'});
  expect(screen.queryByRole('dialog',{name:'Is this the same customer?'})).toBeNull();
  expect(posts('/api/v1/bookings?')).toHaveLength(1);
 });
 it('does not treat failed customer lookup as a new customer',async()=>{
  await entered();override=c=>c.path.includes('/customers?')?Promise.reject(new TypeError('offline')):undefined;
  save();await screen.findByText(/Customer lookup could not finish/);expect(posts('/api/v1/bookings?')).toHaveLength(0);expect(posts('/api/v1/bookings/entries?')).toHaveLength(0);
 });
 it('loads an explicitly selected customer through the current scope and never creates a replacement',async()=>{
  window.location.hash='/business/new-booking?customer_id='+f.customerId;render(<App/>);await waitFor(()=>expect(screen.getByLabelText('Customer name')).toHaveValue(f.customer.name));
  expect(calls.some(c=>c.path===`/api/v1/organizations/${f.org}/franchises/${f.A}/customers/${f.customerId}`)).toBe(true);expect(posts(`/api/v1/organizations/${f.org}/franchises/${f.A}/customers`)).toHaveLength(0);
 });
 it('does not request an invalid customer link or substitute a customer when it fails',async()=>{
  window.location.hash='/business/new-booking?customer_id=invalid';render(<App/>);await screen.findByText(/selected customer could not be loaded/i);expect(calls.some(c=>c.path.includes('/customers/invalid'))).toBe(false);expect(posts('/api/v1/bookings?')).toHaveLength(0);
 });
 it('allows any destination and service when no rate card exists',async()=>{
  override=c=>c.path.includes('/pricing/versions')?Promise.resolve(f.json({error:{code:'NO_RATE'}},422)):c.path.startsWith('/api/v1/pricing/quote')?Promise.resolve(f.json({...f.quote,rate_version_id:null,rate_version_number:0,rule_id:null})):c.path.startsWith('/api/v1/bookings?')?Promise.resolve(f.json({...f.booking,parcels:[{...f.booking.parcels[0],weight_grams:6500}]},201)):undefined;
  render(<App/>);await screen.findByRole('heading',{name:'New booking',level:1});core();
  fill('Destination city','New City');fill('Service','express');fill('Weight (kg)','6.5');save();
  await screen.findByRole('heading',{name:'Booking saved'});
  expect(body(posts('/api/v1/pricing/quote').at(-1)!)).toMatchObject({destination_key:'NEW_CITY',service:'express',weight_grams:6500,charges:{freight_paise:12551,packing_paise:249}});
  expect(document.body.textContent).not.toMatch(/Set up booking rates|No configured rate|publish.*before you can book/);
 });
 it('saves from the single booking page with exact kg conversion and a reviewed quote',async()=>{
  await entered();expect(body(posts('/api/v1/pricing/quote').at(-1)!)).toMatchObject({weight_grams:999});save();await screen.findByRole('heading',{name:'Booking saved'});expect(posts('/api/v1/bookings?')).toHaveLength(1);
  expect(body(posts('/api/v1/bookings?')[0])).toMatchObject({customer_id:f.customerId,tax_calculation_id:f.tax.id,parcels:[{weight_grams:999,docket:'00123-A',recipient:{address:'21 Fictional Street'}}]});expect(body(posts('/api/v1/bookings?')[0]).parcels[0]).not.toHaveProperty('details');
  expect(posts(`/api/v1/bookings/${f.bookingId}/payments`)).toHaveLength(0);expect(screen.getByText('To Pay: no collection was recorded.')).toBeVisible();
 });
 it('saves declared goods value without making up structured delivery or contents facts',async()=>{
  await entered();fill('Declared goods value ₹','1000.01');save();await screen.findByRole('heading',{name:'Booking saved'});expect(body(posts('/api/v1/bookings?')[0]).parcels[0].details).toEqual({declared_value_paise:100001});
 });
 it('preserves an unassessed decimal entry without inventing a calculated charge',async()=>{
  await entered();fill('Freight ₹','12.345');saveDraft();await screen.findByRole('heading',{name:'Draft saved'});
  expect(body(posts('/api/v1/bookings/entries?')[0]).fields.override).toBe('invalid-decimal:12.345');expect(posts('/api/v1/bookings?')).toHaveLength(0);
 });
 it('continues converting valid packing and freight to exact paise',async()=>{
  await entered();fill('Packing ₹','3.01');await recalculate();expect(body(posts('/api/v1/pricing/quote').at(-1)!)).toMatchObject({charges:{freight_paise:12551,packing_paise:301}});
 });
 it('payment choices and implicit form submission never confirm a booking',async()=>{
  await entered();fireEvent.click(screen.getByRole('button',{name:'Cash now'}));fireEvent.submit(screen.getByRole('form',{name:'New booking'}));expect(posts('/api/v1/bookings?')).toHaveLength(0);expect(screen.getByRole('button',{name:/^Save booking/})).toHaveAttribute('type','button');
 });
 it('prints only after saving and does not recreate a booking when printing is cancelled',async()=>{
  const print=vi.spyOn(window,'print').mockImplementation(()=>{});await entered();expect(print).not.toHaveBeenCalled();save();await screen.findByRole('heading',{name:'Booking saved'});fireEvent.click(screen.getByRole('button',{name:'Print booking receipt'}));await waitFor(()=>expect(print).toHaveBeenCalledTimes(1));fireEvent.click(screen.getByRole('button',{name:'Print booking receipt'}));await waitFor(()=>expect(print).toHaveBeenCalledTimes(2));expect(posts('/api/v1/bookings?')).toHaveLength(1);
 });
 it('saves three dockets in one booking and cancels all three from the saved screen',async()=>{
  await entered();addPackage(2);addPackage(3);await recalculate();
  const parcels=[f.booking.parcels[0],...[2,3].map(number=>({...f.booking.parcels[0],id:f.id(80+number),docket:'SYN-PACK-'+number,weight_grams:500}))];const cancelPath='/api/v1/bookings/'+f.bookingId+'/cancellation';
  override=c=>c.path.startsWith('/api/v1/bookings?')?Promise.resolve(f.json({...f.booking,parcels},201)):c.path.startsWith(cancelPath)?Promise.resolve(f.json(c.options.method==='POST'?{id:f.id(95),booking_id:f.bookingId,parcel_count:3,outstanding_paise:'0',reversed_paise:'13400',refunded_paise:'0',refunds:[],cancelled_at:f.now}:{booking_id:f.bookingId,parcel_count:3,outstanding_paise:'13400',reversed_paise:'13400',refund_paise:'0',refunds:[],financial_version:1,payment_version:0,blocked_reason:null})):undefined;
  save();await screen.findByRole('heading',{name:'Booking saved'});expect(body(posts('/api/v1/bookings?')[0]).parcels.map(p=>p.docket)).toEqual(['00123-A','SYN-PACK-2','SYN-PACK-3']);expect(body(posts('/api/v1/pricing/quote').at(-1)!).weight_grams).toBe(1999);
  fireEvent.click(screen.getByRole('button',{name:'Cancel saved booking'}));await screen.findByText('Why is it being cancelled?');fireEvent.click(screen.getByRole('button',{name:'Keep booking'}));expect(posts(cancelPath)).toHaveLength(0);fireEvent.click(screen.getByRole('button',{name:'Cancel saved booking'}));const dialog=await screen.findByRole('dialog');await within(dialog).findByText(/will be cancelled right away/);fireEvent.click(within(dialog).getByRole('button',{name:'Something else'}));fill('Reason for cancellation','Sender withdrew all packages');fireEvent.click(within(dialog).getByRole('button',{name:'Cancel booking'}));fireEvent.click(within(dialog).getByRole('button',{name:'Yes, cancel booking'}));await screen.findByText('3 parcels cancelled.');expect(body(posts(cancelPath)[0]!)).toEqual({reason:'Sender withdrew all packages',expected_financial_version:1,expected_payment_version:0});fireEvent.click(screen.getByRole('button',{name:'Done'}));expect(screen.getByRole('heading',{name:'Booking cancelled',level:1})).toBeVisible();expect(posts(cancelPath)).toHaveLength(1);
 });
 it('records entered duplicate dockets without creating conflicting dispatch parcels',async()=>{
  await entered();addPackage(2);fill('Parcel 2 docket number','00123-a');saveDraft();await screen.findByRole('heading',{name:'Draft saved'});
  expect(posts('/api/v1/bookings?')).toHaveLength(0);expect(body(posts('/api/v1/bookings/entries?')[0]).additional_parcels[0].docket).toBe('00123-a');
 });
 it('copies a chosen earlier receiver only on request and confirms replacements without changing parcel contents',async()=>{
  await entered();addPackage(2);fill('Parcel 2 recipient address','Second address');addPackage(3);fill('Copy receiver for parcel 3 from','2');fireEvent.click(screen.getByRole('button',{name:'Use receiver from parcel 2'}));fireEvent.click(screen.getByRole('button',{name:'Cancel'}));expect(screen.getByLabelText('Parcel 3 recipient address')).toHaveValue('21 Fictional Street');fireEvent.click(screen.getByRole('button',{name:'Use receiver from parcel 2'}));fireEvent.click(screen.getByRole('button',{name:'Replace receiver'}));expect(screen.getByLabelText('Parcel 3 recipient address')).toHaveValue('Second address');expect(screen.getByLabelText('Parcel 3 docket number')).toHaveValue('SYN-PACK-3');
 });
 it('double click and lost commit acknowledgement retain identical path/body/key with one displayed result',async()=>{
  await entered();const slow=f.deferred<Response>();let first=true;override=c=>c.path.startsWith('/api/v1/bookings?')&&first?(first=false,slow.promise):undefined;const button=screen.getByRole('button',{name:'Save booking'});fireEvent.click(button);fireEvent.click(button);await waitFor(()=>expect(posts('/api/v1/bookings?')).toHaveLength(1));await act(async()=>slow.resolve(f.json({error:{code:'TEMPORARILY_UNAVAILABLE'}},503)));await screen.findByRole('button',{name:'Retry same booking'});expect(screen.getByLabelText('Customer name')).toBeDisabled();expect(sessionStorage.getItem(sessionStorage.key(0)!)!).not.toMatch(/Synthetic|Street|parcels|tax_intent/);fireEvent.click(screen.getByRole('button',{name:'Retry same booking'}));await screen.findByRole('heading',{name:'Booking saved'});const[a,b]=posts('/api/v1/bookings?');expect([a.path,a.options.body,key(a)]).toEqual([b.path,b.options.body,key(b)]);expect(sessionStorage.length).toBe(0);
 });
 it('network outage preserves draft and never fabricates a receipt or local booking',async()=>{
  await entered();override=c=>c.path.startsWith('/api/v1/bookings?')?Promise.reject(new TypeError('offline')):undefined;save();await screen.findByRole('button',{name:'Retry same booking'});expect(screen.getByLabelText('Delivery address')).toHaveValue('21 Fictional Street');expect(screen.queryByRole('heading',{name:'Booking saved'})).toBeNull();expect(calls.some(c=>c.path.includes('/receipt'))).toBe(false);expect(localStorage.length).toBe(0);
 });
 it('rejects stale/forged commercial state, keeps edits and requires fresh reviewed evidence and new command identity',async()=>{
  await entered();summary().getByText('₹151.04').textContent='₹0.00';let reject=true;override=c=>c.path.startsWith('/api/v1/bookings?')&&reject?Promise.resolve(f.json({error:{code:'QUOTE_STALE'}},409)):undefined;save();await screen.findByText(/Pricing expired|Pricing changed|quote.*expired/i);expect(body(posts('/api/v1/bookings?')[0])).not.toHaveProperty('total_paise');reject=false;await recalculate();save();await screen.findByRole('heading',{name:'Booking saved'});expect(key(posts('/api/v1/bookings?')[0])).not.toBe(key(posts('/api/v1/bookings?')[1]));
 });
 it.each([1280,375])('discards late franchise A search at viewport %i through real scope generation',async width=>{
  Object.defineProperty(window,'innerWidth',{configurable:true,value:width});await start();const slow=f.deferred<Response>();override=c=>c.path.includes('/customers?')?slow.promise:undefined;fill('WhatsApp number',f.customer.phone_display);fireEvent.blur(screen.getByLabelText('WhatsApp number'));await waitFor(()=>expect(calls.some(c=>c.path.includes('/customers?'))).toBe(true));const prior=calls.find(c=>c.path.includes('/customers?'))!;fill('Franchise',f.B);await waitFor(()=>expect(screen.getByLabelText('Franchise')).toHaveValue(f.B));await act(async()=>slow.resolve(f.json({items:[f.customer],page:{next_cursor:null,has_more:false}})));expect(prior.options.signal?.aborted).toBe(true);expect(screen.getByLabelText('WhatsApp number')).toHaveValue('');expect(document.body.textContent).not.toContain(f.customer.address);
 });
 // The counter says how the customer paid before saving. Asking again after the save was a
 // second entry of the same fact, so the receipt is recorded from that first answer.
 const drawer=(n:number,methods:string[])=>({id:f.id(400+n),revision_id:f.id(410+n),version:3,name:'Account '+n,methods,other_method_name:null,active:true,recorded_at:f.now});
 const moneyServer=(accounts:unknown[]):NonNullable<typeof override>=>c=>{
  if(c.path.startsWith('/api/v1/receiving-accounts'))return Promise.resolve(f.json({items:accounts,next_cursor:null}));
  if(c.path.startsWith('/api/v1/money-receipt-bills'))return Promise.resolve(f.json({items:[{booking_id:f.bookingId,currency:'INR',gross_paise:13400,outstanding_paise:13400,expected_payment_version:0,confirmed_at:f.now}],next_cursor:null}));
  if(c.path.startsWith('/api/v1/money-receipt-receivers'))return Promise.resolve(f.json({items:[{id:f.context.user_id,label:'Synthetic Operator'}],next_cursor:null}));
  if(c.path.startsWith('/api/v1/money-receipts')&&c.options.method==='POST'){const sent=body(c);return Promise.resolve(f.json({receipt_id:f.id(420),customer_id:sent.customer_id,version:1,currency:'INR',received_paise:sent.amount_paise,allocated_paise:sent.amount_paise,unallocated_paise:0,allocations:[{id:f.id(421),booking_id:f.bookingId,payment_entry_id:f.id(422),kind:'allocation',amount_paise:sent.amount_paise,release_of:null}]},201));}
  return undefined;
 };
 it('Cash now records the full payment on save, into the one cash drawer, without asking again',async()=>{
  await entered(true);override=moneyServer([drawer(1,['cash']),drawer(2,['upi'])]);save();await screen.findByRole('heading',{name:'Booking saved'});
  await screen.findByText('₹134.00 received by cash has been recorded.');
  const sent=posts('/api/v1/money-receipts');expect(sent).toHaveLength(1);
  expect(body(sent[0]!)).toMatchObject({customer_id:f.customerId,account_id:f.id(401),expected_account_version:3,method:'cash',amount_paise:13400,currency:'INR',receiver_id:f.context.user_id,custodian_id:f.context.user_id,external_reference:null,
   allocations:[{booking_id:f.bookingId,amount_paise:13400,context:'paid_counter',expected_payment_version:0}]});
  expect(Date.parse(body(sent[0]!).occurred_at)).toBeLessThanOrEqual(Date.now());
  expect(screen.getByText('Collected')).toBeVisible();expect(screen.queryByRole('button',{name:/^Record .* received$/})).toBeNull();
  expect(screen.queryByRole('form',{name:'Record money received'})).toBeNull();
  expect(posts(`/api/v1/bookings/${f.bookingId}/payments`)).toHaveLength(0);expect(posts('/api/v1/bookings?')).toHaveLength(1);
 });
 // "Short by ₹X. Saving is still allowed" is only honest if the save then records what was
 // handed over. Recording the whole bill put money in the cashbook that never reached the
 // drawer, and the customer's remaining due disappeared.
 it('Cash now records only the cash given when the customer pays short, and leaves the rest due',async()=>{
  await entered(true);override=moneyServer([drawer(1,['cash'])]);
  fireEvent.change(screen.getByLabelText('Cash given ₹',{exact:true}),{target:{value:'100'}});
  expect(screen.getByRole('button',{name:'Save booking and collect ₹100.00'})).toBeVisible();
  save();await screen.findByText('₹100.00 received by cash has been recorded.');
  const sent=posts('/api/v1/money-receipts');expect(sent).toHaveLength(1);
  expect(body(sent[0]!)).toMatchObject({method:'cash',amount_paise:10000,allocations:[{booking_id:f.bookingId,amount_paise:10000,context:'paid_counter',expected_payment_version:0}]});
  expect(screen.getByText('To collect now')).toBeVisible();
 });
 it('records nothing on its own when the customer handed over no cash',async()=>{
  await entered(true);override=moneyServer([drawer(1,['cash'])]);
  fireEvent.change(screen.getByLabelText('Cash given ₹',{exact:true}),{target:{value:'0'}});
  expect(screen.getByRole('button',{name:'Save booking'})).toBeVisible();
  save();await screen.findByRole('heading',{name:'Booking saved'});
  await screen.findByText(/No cash was taken at the counter, so nothing was recorded/);
  expect(posts('/api/v1/money-receipts')).toHaveLength(0);expect(screen.getByText('To collect now')).toBeVisible();
 });
 it('UPI now records the payment into the UPI account',async()=>{
  await entered(true);fireEvent.click(screen.getByRole('button',{name:'UPI now'}));await calculate();override=moneyServer([drawer(1,['cash']),drawer(2,['upi'])]);save();
  await screen.findByText('₹134.00 received by UPI has been recorded.');
  expect(body(posts('/api/v1/money-receipts')[0]!)).toMatchObject({account_id:f.id(402),method:'upi',amount_paise:13400});
 });
 it('says why nothing was recorded when no account takes the method, and records nothing',async()=>{
  await entered(true);override=moneyServer([drawer(2,['upi'])]);save();await screen.findByRole('heading',{name:'Booking saved'});
  await screen.findByText(/No receiving account takes cash yet/);
  expect(posts('/api/v1/money-receipts')).toHaveLength(0);expect(screen.getByText('To collect now')).toBeVisible();
 });
 it('asks where the money went when two accounts take the method, instead of guessing',async()=>{
  await entered(true);override=moneyServer([drawer(1,['cash']),drawer(3,['cash'])]);save();await screen.findByRole('heading',{name:'Booking saved'});
  await screen.findByText('More than one account takes cash. Choose where this money went.');
  expect(await screen.findByRole('form',{name:'Record money received'})).toBeVisible();expect(posts('/api/v1/money-receipts')).toHaveLength(0);
 });
 it('a refused automatic payment keeps the booking and offers the form, never a second silent try',async()=>{
  await entered(true);const money=moneyServer([drawer(1,['cash'])]);
  override=c=>c.path.startsWith('/api/v1/money-receipts?')&&c.options.method==='POST'?Promise.resolve(f.json({error:{code:'VERSION_CONFLICT'}},409)):money(c);
  save();await screen.findByRole('heading',{name:'Booking saved'});
  await screen.findByText('₹134.00 was not recorded automatically. Record it below.');
  expect(await screen.findByRole('form',{name:'Record money received'})).toBeVisible();
  expect(posts('/api/v1/money-receipts')).toHaveLength(1);expect(screen.getByText('To collect now')).toBeVisible();
 });
 it('receipt outage has an independent retry and retains booking',async()=>{
  await entered();save();await screen.findByRole('heading',{name:'Booking saved'});let fail=true;override=c=>c.path.includes('/receipt')&&fail?Promise.resolve(f.json({error:{code:'TEMPORARILY_UNAVAILABLE'}},503)):undefined;fireEvent.click(screen.getByRole('button',{name:'Load receipt'}));await screen.findByRole('button',{name:'Retry receipt'});fail=false;fireEvent.click(screen.getByRole('button',{name:'Retry receipt'}));await screen.findByRole('button',{name:'Print receipt'});expect(posts('/api/v1/bookings?')).toHaveLength(1);
 });
 it('explicit save keeps a draft without requiring sender fields',async()=>{
  await start();saveDraft();await screen.findByRole('heading',{name:'Draft saved'});expect(posts('/api/v1/bookings/entries?')).toHaveLength(1);expect(posts('/api/v1/bookings?')).toHaveLength(0);
 });
 it('marks every missing required field red when Save booking is pressed, and never saves a draft for it',async()=>{
  await start();
  const invalid=(label:string)=>expect(screen.getByLabelText(label,{exact:true})).toHaveAttribute('aria-invalid','true');
  // Nothing is red before the press: an untouched form is not a form full of mistakes.
  expect(document.querySelector('[aria-invalid="true"]')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Save booking'}));
  for(const label of ['WhatsApp number','Customer name','Destination city','Docket number'])invalid(label);
  // The delivery address is optional, so it is never marked.
  expect(screen.getByLabelText('Delivery address',{exact:true})).not.toHaveAttribute('aria-invalid');
  expect(screen.getByLabelText('Customer name')).toHaveAccessibleDescription('Enter the customer name.');
  // The cursor goes to the first one, and nothing was sent anywhere.
  await waitFor(()=>expect(screen.getByLabelText('WhatsApp number')).toHaveFocus());
  expect(posts('/api/v1/bookings/entries?')).toHaveLength(0);expect(posts('/api/v1/bookings?')).toHaveLength(0);
  expect(screen.queryByRole('heading',{name:'Draft saved'})).toBeNull();
  // Filling a field clears its own mark.
  fill('Docket number','00123-A');expect(screen.getByLabelText('Docket number',{exact:true})).not.toHaveAttribute('aria-invalid');
  // A complete form books, and the draft action is no longer offered.
  core();await calculate();
  expect(screen.queryByRole('button',{name:'Save as draft'})).toBeNull();
  save();await screen.findByRole('heading',{name:'Booking saved'});
 });
 it('never looks up a fixed rate: the price is only the freight typed at the counter',async()=>{
  // The shop has no rate card. A booking is priced from what the operator types and nothing
  // else — no city, weight, size or service ever fills in or changes the freight.
  await start();
  fill('Customer name',f.customer.name);fill('WhatsApp number',f.customer.phone_display);
  fill('Delivery address','21 Fictional Street');fill('Destination city','SYN DEST');
  fill('Docket number','00124-B');fill('Weight (kg)','0.999');chooseService();
  expect(screen.queryByRole('radio',{name:/Standard/})).toBeNull();
  expect(screen.getByLabelText('Freight ₹',{exact:true})).toHaveValue('');
  expect(posts('/api/v1/pricing/quote')).toHaveLength(0);
  expect(calls.some(c=>c.path.includes('/pricing/versions')||c.path.includes('/pricing/services'))).toBe(false);
  fill('Freight ₹','125.51');fill('Packing ₹','25.53');
  await waitFor(()=>expect(posts('/api/v1/pricing/quote').length).toBeGreaterThan(0));
  expect(body(posts('/api/v1/pricing/quote').at(-1)!)).toMatchObject({charges:{freight_paise:12551,packing_paise:2553}});
  expect(body(posts('/api/v1/pricing/quote').at(-1)!)).not.toHaveProperty('override');
  expect(body(posts('/api/v1/pricing/quote').at(-1)!)).not.toHaveProperty('service_option_id');
 });
 it('offers a readable draft number and a way back into the same form',async()=>{
  await start();fill('Customer name','Unfinished sender');fill('Delivery address','9 Fictional Road');saveDraft();
  await screen.findByRole('heading',{name:'Draft saved'});
  // Not the 36-character identifier the operator cannot read out or write down.
  const code=screen.getByText(/^D-[0-9A-HJ-NP-Z]{6}$/);expect(code).toBeVisible();
  expect(document.body.textContent).not.toContain(savedEntries[0]!.id);
  fireEvent.click(screen.getByRole('button',{name:'Finish this booking'}));
  expect(screen.getByLabelText('Customer name')).toHaveValue('Unfinished sender');
  expect(screen.getByLabelText('Delivery address')).toHaveValue('9 Fictional Road');
  expect(screen.getByRole('button',{name:'Save as draft'})).toBeVisible();
 });
 it.each(['VERSION_CONFLICT','ACTION_FORBIDDEN','RESOURCE_NOT_FOUND'])('handles safe %s without losing the draft or claiming success',async code=>{
  await entered();override=c=>c.path.startsWith('/api/v1/bookings?')?Promise.resolve(f.json({error:{code,private_details:'SYN_PRIVATE'}},code==='ACTION_FORBIDDEN'?403:code==='RESOURCE_NOT_FOUND'?404:409)):undefined;save();await screen.findByRole('alert');expect(screen.getByLabelText('Customer name')).toHaveValue(f.customer.name);expect(screen.queryByRole('heading',{name:'Booking saved'})).toBeNull();expect(document.body.textContent).not.toContain('SYN_PRIVATE');
 });
 it('malformed committed response is uncertain and retry uses its original identity',async()=>{
  await entered();let fail=true;override=c=>c.path.startsWith('/api/v1/bookings?')&&fail?Promise.resolve(f.json({...f.booking,payment_obligation:{...f.booking.payment_obligation,total_paise:'0'},otp:'SYN_PRIVATE'},201)):undefined;save();await screen.findByRole('button',{name:'Retry same booking'});expect(document.body.textContent).not.toContain('SYN_PRIVATE');fail=false;fireEvent.click(screen.getByRole('button',{name:'Retry same booking'}));await screen.findByRole('heading',{name:'Booking saved'});expect(key(posts('/api/v1/bookings?')[0])).toBe(key(posts('/api/v1/bookings?')[1]));
 });
 it('401 purges private form and requires sign in without local fallback',async()=>{
  await entered();override=c=>c.path.startsWith('/api/v1/bookings?')?Promise.resolve(f.json({error:{code:'UNAUTHENTICATED'}},401)):undefined;save();await screen.findByRole('heading',{name:'Sign in to ShippingCo'});expect(screen.queryByLabelText('Customer name')).toBeNull();expect(localStorage.length).toBe(0);
 });
 it('reload with an unresolved marker forbids fresh-key booking and contains no persisted body',async()=>{
  await entered();override=c=>c.path.startsWith('/api/v1/bookings?')?Promise.resolve(f.json({error:{code:'IDEMPOTENCY_IN_PROGRESS'}},409)):undefined;save();await screen.findByRole('button',{name:'Retry same booking'});fireEvent.click(screen.getAllByRole('link',{name:'Receipts'})[0]);await screen.findByRole('heading',{name:'Receipts'});fireEvent.click(screen.getAllByRole('link',{name:'New Booking'})[0]);await screen.findByRole('heading',{name:'Booking recovery required'});expect(posts('/api/v1/bookings?')).toHaveLength(1);expect(JSON.stringify(sessionStorage)).not.toMatch(/Synthetic|Street|parcels/);
 });
 it('scope switch during a dispatched booking retains opaque recovery and never replays under B',async()=>{
  await entered();const slow=f.deferred<Response>();override=c=>c.path.startsWith('/api/v1/bookings?')?slow.promise:undefined;save();await waitFor(()=>expect(posts('/api/v1/bookings?')).toHaveLength(1));const marker=sessionStorage.getItem(sessionStorage.key(0)!);fill('Franchise',f.B);await waitFor(()=>expect(screen.getByLabelText('Franchise')).toHaveValue(f.B));await act(async()=>slow.resolve(f.json(f.booking,201)));expect(screen.queryByRole('heading',{name:'Booking saved'})).toBeNull();expect(sessionStorage.getItem(sessionStorage.key(0)!)).toBe(marker);expect(posts('/api/v1/bookings?')).toHaveLength(1);fill('Franchise',f.A);await screen.findByRole('heading',{name:'Booking recovery required'});
 });
 it('malformed successes fail safely and unknown private fields are projected out',()=>{
  for(const [parse,value] of [[receiptDto,f.receipt],[quoteDto,f.quote],[taxDto,f.tax],[customerDto,f.customer]] as const){expect(()=>parse({...value,id:'foreign'})).toThrow();expect(parse({...value,otp:'SYN_SECRET',address_internal:'SYN_PRIVATE'})).not.toHaveProperty('otp');}
  expect(()=>receiptDto({...f.receipt,charges:{...f.receipt.charges,tax:{...f.evidence,final_payable_paise:1.2}}})).toThrow();
 });
 it('focus revalidation preserves draft for unchanged permissions; revocation purges actual generation',async()=>{
  const controller=createScopeController();await controller.load();const flow=createBookingWorkflow(controller);flow.activate();flow.change('name','Synthetic private draft');const generation=controller.runtime.ticket().generation;
  await controller.revalidate();expect(controller.runtime.ticket().generation).toBe(generation);expect(flow.snapshot().draft.name).toBe('Synthetic private draft');
  override=c=>c.path.startsWith('/api/v1/operator-context')?Promise.resolve(f.json({error:{code:'TEMPORARILY_UNAVAILABLE'}},503)):undefined;
  await controller.revalidate();expect(flow.snapshot().draft.name).toBe('Synthetic private draft');expect(controller.snapshot().notice).toContain('could not reach the server');
  override=c=>c.path.startsWith('/api/v1/operator-context')?Promise.resolve(f.json({...f.context,franchises:f.context.franchises.map(x=>({...x,roles:['read_only']}))})):undefined;
  await controller.revalidate();expect(controller.runtime.ticket().generation).not.toBe(generation);expect(flow.snapshot().draft.name).toBe('');expect(()=>scopedApi(controller)).not.toThrow();flow.dispose();
 });
 it('filters receipt rows immediately and restores them when the search is cleared',async()=>{
  // The list opens on today (R-1); this fixture books on the synthetic clock, so widen it first.
  window.location.hash='/business/receipts';render(<App/>);
  fireEvent.click(await screen.findByRole('radio',{name:'Any date'}));
  await screen.findByText('SYN-33');fill('Search receipts','UNKNOWN');
  expect(screen.getByText('No receipts match')).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Show every receipt'}));
  expect(screen.getByText('SYN-33')).toBeVisible();
 });
 it('receipt discovery supports empty and safe denied/retry states',async()=>{
  window.location.hash='/business/receipts';let denied=true;override=c=>c.path.startsWith('/api/v1/parcels')?Promise.resolve(denied?f.json({error:{code:'ACTION_FORBIDDEN'}},403):f.json({items:[],page:{next_cursor:null,has_more:false}})):undefined;
  render(<App/>);await screen.findByText(/Receipts could not be loaded/);denied=false;fireEvent.click(screen.getByRole('button',{name:'Retry'}));await screen.findByText('No receipts today yet');
 });
});

describe('monthly account booking',{timeout:20000},()=>{
 const account=f.id(80),request=f.id(81),approval=f.id(82),debtor=f.id(83);
 function accountResponses(c:Call){
  if(c.path.startsWith('/api/v1/customer-account-choices'))return f.json({items:[{id:account,name:'Synthetic Monthly',version:1,state:'active'}],next_cursor:null});
  if(c.path.includes('/credit-sources'))return f.json({items:[{booking_id:f.id(84),due_date:'2099-01-01',gross_paise:'60000',reduction_paise:'0',collected_paise:'0',refund_paise:'0',outstanding_paise:'60000'}],next_cursor:null});
  if(c.path.includes('/credit'))return f.json({outstanding_paise:'60000',available_paise:'40000',overdue_paise:'0',credit_limit_paise:100000,state:'active',as_of:f.now});
  if(c.path.startsWith('/api/v1/pricing/quote'))return f.json({...f.quote,account:{id:account,revision_id:f.id(85),version:1,rate_source:'normal',rate_revision_id:null,rule_index:null},rule_id:null});
  if(c.path.startsWith('/api/v1/customer-credit-requests'))return f.json(c.options.method==='POST'?{id:request}:{id:request,approval_id:approval,expires_at:f.expiry,reason:'Owner reviewed this shipment'});
  if(c.path.startsWith('/api/v1/bookings?'))return f.json({...f.booking,account:{account_id:account,debtor:{source_customer_id:debtor,name:'Separate Debtor'},due_date:'2099-02-10',rate_source:'account',approval_id:approval}},201);
 }
 async function selected(){
  override=c=>{const value=accountResponses(c);return value?Promise.resolve(value):undefined;};
  const controller=createScopeController();await controller.load();const flow=createBookingWorkflow(controller);flow.activate();flow.select(f.customer);
  for(const [field,value] of Object.entries({recipientAddress:'21 Fictional Street',destination:'SYN_DEST',service:'standard',docket:'00123-A',weight:'999',handoverState:'27'}))flow.change(field as Parameters<typeof flow.change>[0],value);
  // Monthly accounts are priced like everyone else: from the freight typed at the counter.
  flow.selectAccount(account);flow.change('override','12551');flow.change('packing','2553');flow.recordTaxEntry();await flow.preview();return flow;
 }
 it('retains an uncertain credit request identity and saves the exact approved debtor',async()=>{
  const flow=await selected();
  let first=true;override=c=>{if(c.path.startsWith('/api/v1/customer-credit-requests')&&c.options.method==='POST'&&first){first=false;return Promise.reject(new TypeError('SYN_ACK_LOST'));}const value=accountResponses(c);return value?Promise.resolve(value):undefined;};
  await flow.requestCredit();expect(flow.snapshot().creditPhase).toBe('uncertain');expect(flow.locked()).toBe(true);
  await flow.requestCredit();const attempts=posts('/api/v1/customer-credit-requests');expect(attempts).toHaveLength(2);expect([attempts[0].path,attempts[0].options.body,key(attempts[0])]).toEqual([attempts[1].path,attempts[1].options.body,key(attempts[1])]);
  await flow.refreshCreditApproval();await flow.save();expect(flow.snapshot().booking?.account?.debtor.name).toBe('Separate Debtor');
  expect(body(posts('/api/v1/bookings?')[0]).credit_approval_id).toBe(approval);expect(body(posts('/api/v1/bookings?')[0]).tax_intent.pricing_input.customer_account_id).toBe(account);flow.dispose();
 });
 it('invalidates credit approval after shipment edits and preserves held-account denial',async()=>{
  const flow=await selected();await flow.requestCredit();await flow.refreshCreditApproval();expect(flow.snapshot().creditApprovalId).toBe(approval);
  flow.change('recipientName','Different Recipient');expect(flow.snapshot().creditApprovalId).toBeUndefined();
  override=c=>c.path.startsWith('/api/v1/bookings?')?Promise.resolve(f.json({error:{code:'ACCOUNT_HELD'}},409)):undefined;await flow.save();
  expect(flow.snapshot().message).toMatch(/account is held/i);expect(body(posts('/api/v1/bookings?')[0]).credit_approval_id).toBeUndefined();expect(flow.snapshot().booking).toBeUndefined();flow.dispose();
 });
});

describe('counter post-save and scope boundaries',()=>{
 it('retries only the unconfirmed lot assignment after a multi-package booking is saved',async()=>{
  await entered();addPackage(2);await recalculate();
  const lot={id:f.id(91),code:'SYN-LOT',name:'Mumbai run',destination_key:'SYN_DEST',state:'active',version:2,created_at:f.now,updated_at:f.now,archived_at:null,active_member_count:0};
  const second={id:f.id(90),docket:'SYN-PACK-2',weight_grams:500,status:'booked'},lotPath='/api/v1/lots/'+lot.id+'/parcels';let fail=true;
  override=c=>{
   if(c.path.startsWith('/api/v1/lots?'))return Promise.resolve(f.json({items:[lot],page:{has_more:false,next_cursor:null}}));
   if(c.path.startsWith('/api/v1/bookings?'))return Promise.resolve(f.json({...f.booking,parcels:[f.booking.parcels[0],second]},201));
   if(!c.path.startsWith(lotPath))return;
   const {parcel_id,expected_version}=body(c);if(parcel_id===second.id&&fail){fail=false;return Promise.reject(new TypeError('lost acknowledgement'));}
   return Promise.resolve(f.json({lots:[{...lot,version:expected_version+1}],membership:{id:f.id(parcel_id===second.id?93:92),lot_id:lot.id,parcel_id,started_at:f.now,ended_at:null,end_reason:null}}));
  };
  fireEvent.click(screen.getByRole('button',{name:'Retry loading lots'}));await screen.findByRole('option',{name:'SYN-LOT · Mumbai run'});fill('Add to lot',lot.id);save();await screen.findByRole('heading',{name:'Booking saved'});fireEvent.click(await screen.findByRole('button',{name:'Retry same lot assignment'}));await screen.findByText(/2 of 2 parcels confirmed/);
  const attempts=posts(lotPath);expect(attempts).toHaveLength(3);expect([attempts[1].options.body,key(attempts[1])]).toEqual([attempts[2].options.body,key(attempts[2])]);expect(posts('/api/v1/bookings?')).toHaveLength(1);
 });
 it.each(['/api/v1/pricing/quote','/api/v1/tax/calculations'])('scope change cancels late %s and prevents private totals repaint',async path=>{
  await entered();fill('Weight (kg)','0.998');const slow=f.deferred<Response>();override=c=>c.path.startsWith(path)?slow.promise:undefined;
  save();await waitFor(()=>expect(posts(path).length).toBe(path.includes('pricing')?2:1));fill('Franchise',f.B);await waitFor(()=>expect(screen.getByLabelText('Franchise')).toHaveValue(f.B));await act(async()=>slow.resolve(f.json(path.includes('pricing')?f.quote:f.tax)));expect(summary().queryByText('₹134.00')).toBeNull();expect(screen.getByLabelText('Customer name')).toHaveValue('');
 });
 it('scope change cancels late receipt and drops its private snapshot',async()=>{
  await entered();save();await screen.findByRole('heading',{name:'Booking saved'});const slow=f.deferred<Response>();override=c=>c.path.includes('/receipt')?slow.promise:undefined;fireEvent.click(screen.getByRole('button',{name:'Load receipt'}));await waitFor(()=>expect(calls.some(c=>c.path.includes('/receipt'))).toBe(true));fill('Franchise',f.B);await waitFor(()=>expect(screen.getByLabelText('Franchise')).toHaveValue(f.B));await act(async()=>slow.resolve(f.json(f.receipt)));expect(document.body.textContent).not.toContain(f.receipt.number);
 });
});

it('keeps the entered booking when leaving the draft is cancelled',async()=>{
 await start();fill('Customer name','Unsaved sender');fireEvent.click(within(screen.getByRole('navigation',{name:'Workspace navigation'})).getByRole('link',{name:'Receipts'}));await screen.findByRole('dialog',{name:'Discard this booking draft?'});fireEvent.click(screen.getByRole('button',{name:'Keep editing'}));expect(screen.getByLabelText('Customer name')).toHaveValue('Unsaved sender');expect(posts('/api/v1/bookings?')).toHaveLength(0);
});

it('adds and removes packages at the end of the parcel section before saving a customer',async()=>{
 // The button sits where the new parcel appears, after the first parcel's own fields and
 // before the charges, so adding one never means hunting down the page for it.
 await start();
 const add=screen.getByRole('button',{name:'Add package'});
 expect(screen.getByLabelText('Add to lot').compareDocumentPosition(add)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(screen.getByRole('button',{name:'Photo'}).compareDocumentPosition(add)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(add.compareDocumentPosition(screen.getByLabelText('Freight ₹'))&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.click(add);fill('Parcel 2 docket number','SECOND-001');
 // A new parcel is added above the button, so the button is always the last thing in the section.
 expect(screen.getByLabelText('Parcel 2 docket number').compareDocumentPosition(add)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.click(add);
 expect(screen.getByLabelText('Parcel 2 docket number')).toHaveValue('SECOND-001');expect(screen.getByLabelText('Parcel 3 docket number')).toHaveValue('');expect(screen.getByText('3 packages in this booking')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Remove package 3'}));expect(screen.queryByLabelText('Parcel 3 docket number')).toBeNull();expect(screen.getByText('2 packages in this booking')).toBeVisible();
 expect(posts(`/api/v1/organizations/${f.org}/franchises/${f.A}/customers`)).toHaveLength(0);expect(posts('/api/v1/bookings?')).toHaveLength(0);
});
it('cancels an unsaved booking only after confirming discard and can keep editing',async()=>{
 await start();fill('Customer name','Unsaved sender');fireEvent.click(screen.getByRole('button',{name:'Add package'}));fill('Parcel 2 docket number','KEEP-002');
 fireEvent.click(screen.getByRole('button',{name:'Discard this draft'}));await screen.findByRole('dialog',{name:'Discard this booking draft?'});fireEvent.click(screen.getByRole('button',{name:'Keep editing'}));
 expect(screen.getByLabelText('Customer name')).toHaveValue('Unsaved sender');expect(screen.getByLabelText('Parcel 2 docket number')).toHaveValue('KEEP-002');
 fireEvent.click(screen.getByRole('button',{name:'Discard this draft'}));fireEvent.click(screen.getByRole('button',{name:'Discard booking draft'}));await waitFor(()=>expect(window.location.hash).toBe('#/business/bookings'));
 expect(posts('/api/v1/bookings')).toHaveLength(0);
});

it('saves directly from the page without a billing confirmation popup or declaration checkbox',async()=>{
 await start();core();save();
 await screen.findByRole('heading',{name:'Booking saved'});expect(screen.queryByRole('dialog')).toBeNull();
 expect(posts('/api/v1/bookings?')).toHaveLength(1);expect(body(posts('/api/v1/tax/intents')[0]).facts).toMatchObject({handover_state:'27',evidence_ref:'COUNTER_ENTRY'});
 expect(screen.queryByLabelText('I checked these billing and handover details with the customer.')).toBeNull();
});

it.each(['/api/v1/pricing/quote','/api/v1/tax/intents','/api/v1/tax/calculations'])('direct save retains the exact %s request after a lost acknowledgement',async path=>{
 await start();core();let first=true;
 override=c=>c.path.startsWith(path)&&first?(first=false,Promise.reject(new TypeError('lost acknowledgement'))):undefined;
 save();await screen.findByRole('button',{name:'Retry booking request'});expect(posts('/api/v1/bookings?')).toHaveLength(0);expect(screen.queryByRole('dialog')).toBeNull();
 fireEvent.click(screen.getByRole('button',{name:'Retry booking request'}));await screen.findByRole('heading',{name:'Booking saved'});
 const attempts=posts(path);expect(attempts.length).toBeGreaterThanOrEqual(2);expect([attempts[0].options.body,key(attempts[0])]).toEqual([attempts[1].options.body,key(attempts[1])]);expect(posts('/api/v1/bookings?')).toHaveLength(1);
});
it('removes the entire additional-options section and every control inside it',async()=>{
 await start();
 expect(screen.queryByText('More booking options')).toBeNull();
 for(const label of ['GST registration','Parcel handed over in','GSTIN','Customer address','Recipient name','Recipient phone','PIN code','City','State / region','Contents description','Contents type','Override reason','Customer name or phone','Bill-to account'])expect(screen.queryByLabelText(label,{exact:true})).toBeNull();
 for(const name of ['Calculate total','Save customer changes','Refresh customer','Use latest customer details','Add a service and its rates'])expect(screen.queryByRole('button',{name})).toBeNull();
 core();save();await screen.findByRole('heading',{name:'Booking saved'});expect(posts('/api/v1/bookings?')).toHaveLength(1);
});

it('uses the saved demo GST setting for a live summary and saves without billing steps',async()=>{
 override=c=>c.path.includes('/tax/settings')?Promise.resolve(f.json({id:f.id(82),mode:'courier18',supplier_state:'27',version:2})):undefined;
 await start();core();
 await waitFor(()=>expect(summary().getByText('CGST 9%')).toBeVisible());expect(summary().getByText('SGST 9%')).toBeVisible();
 expect(screen.queryByRole('button',{name:'Calculate total'})).toBeNull();expect(screen.queryByLabelText('GST registration')).toBeNull();
 save();await screen.findByRole('heading',{name:'Booking saved'});
 expect(posts('/api/v1/bookings?')).toHaveLength(1);expect(body(posts('/api/v1/tax/intents')[0]).facts.handover_state).toBe('27');
});

describe('counter money controls',{timeout:20000},()=>{
 it('records how the money arrived rather than assuming cash', async()=>{
  // Every paid booking used to be recorded as cash, because the method was fixed when the
  // screen loaded and never asked for. A UPI payment then entered the cashbook as notes in
  // the drawer, and the day would not reconcile.
  await entered(true);
  expect(screen.getByRole('button',{name:'Cash now'})).toHaveAttribute('aria-pressed','true');
  payBy('UPI now');
  expect(screen.getByRole('button',{name:'UPI now'})).toHaveAttribute('aria-pressed','true');
  expect(screen.getByRole('button',{name:'Cash now'})).toHaveAttribute('aria-pressed','false');
  save();await screen.findByRole('heading',{name:'Booking saved'});
  // The booking itself carries no payment method: what was received is a receipt, recorded
  // against its own ledger. What changed is which receipt the counter offers to record.
  expect(body(posts('/api/v1/bookings?')[0])).not.toHaveProperty('method');
  expect(screen.getByRole('link',{name:'Open payments / apply advance'}))
    .toHaveAttribute('href',expect.stringContaining('context=paid_counter'));
 });

 it('works out the change, and names a shortfall without refusing the booking', async()=>{
  await entered(true);
  const cash=()=>screen.getByLabelText('Cash given ₹',{exact:true});
  fireEvent.change(cash(),{target:{value:'200'}});
  expect(screen.getByText(/Change to give back/)).toHaveTextContent('₹48.96');
  fireEvent.change(cash(),{target:{value:'151.04'}});
  expect(screen.getByText(/Change to give back/)).toHaveTextContent('₹0.00');
  // Part payment across a counter is legitimate. A screen that refuses it teaches the
  // operator to lie to it, so the shortfall is named and saving stays available.
  fireEvent.change(cash(),{target:{value:'100'}});
  const short=screen.getByText(/Short by/);
  expect(short).toHaveTextContent('₹51.04');
  expect(short).toHaveTextContent('Saving is still allowed');
  expect(screen.getByRole('button',{name:/^Save booking/})).toBeEnabled();
 });

 it('asks for cash given only where cash is what is being taken', async()=>{
  await entered(true);
  expect(screen.getByLabelText('Cash given ₹',{exact:true})).toBeVisible();
  payBy('UPI now');
  expect(screen.queryByLabelText('Cash given ₹',{exact:true})).toBeNull();
  payBy('To Pay');
  expect(screen.queryByLabelText('Cash given ₹',{exact:true})).toBeNull();
  // Nothing is collected now, so the button does not promise to collect anything.
  expect(screen.getByRole('button',{name:'Save booking'})).toBeVisible();
 });

 it('never sends counter arithmetic to the server', async()=>{
  await entered(true);
  fireEvent.change(screen.getByLabelText('Cash given ₹',{exact:true}),{target:{value:'200'}});
  save();await screen.findByRole('heading',{name:'Booking saved'});
  expect(JSON.stringify(body(posts('/api/v1/bookings?')[0]))).not.toContain('cashGiven');
  expect(JSON.stringify(body(posts('/api/v1/bookings?')[0]))).not.toContain('20000');
 });
});

describe('counter working surface',{timeout:20000},()=>{
 it('says what is wrong with a field when the operator leaves it, and stays quiet about empty ones',async()=>{
  await start();
  const docket=screen.getByLabelText('Docket number',{exact:true});
  fireEvent.change(docket,{target:{value:'bad docket!'}});
  // Nothing while typing: a half-typed value is not a mistake yet.
  expect(docket).not.toHaveAttribute('aria-invalid');
  fireEvent.blur(docket);
  expect(docket).toHaveAttribute('aria-invalid','true');
  expect(docket).toHaveAccessibleDescription(/letters, numbers or hyphens/);
  // A field that was visited and left empty is "not filled in yet": the summary lists it.
  const name=screen.getByLabelText('Customer name',{exact:true});
  fireEvent.blur(name);expect(name).not.toHaveAttribute('aria-invalid');
  // Correcting it clears the message without another blur.
  fireEvent.change(docket,{target:{value:'00123-A'}});
  expect(docket).not.toHaveAttribute('aria-invalid');
  expect(posts('/api/v1/bookings?')).toHaveLength(0);
 });
 it('saves with Ctrl+Enter from any field, and never on a bare Enter',async()=>{
  await entered();
  const field=screen.getByLabelText('Delivery address',{exact:true});
  fireEvent.keyDown(field,{key:'Enter'});
  expect(posts('/api/v1/bookings?')).toHaveLength(0);
  fireEvent.keyDown(field,{key:'Enter',ctrlKey:true});
  await screen.findByRole('heading',{name:'Booking saved'});
  expect(posts('/api/v1/bookings?')).toHaveLength(1);
 });
 it('states who pays and when beside the total',async()=>{
  await entered(true);
  expect(summary().getByText('Customer pays now in cash')).toBeVisible();
  payBy('UPI now');expect(summary().getByText('Customer pays now by UPI')).toBeVisible();
  payBy('To Pay');expect(summary().getByText('Receiver pays on delivery')).toBeVisible();
 });
 it('keeps one filled button, Save booking, and offers a draft only as a quiet second action',async()=>{
  await start();
  expect(screen.getByRole('button',{name:'Save booking'})).toHaveClass('btn-filled');
  expect(screen.getByRole('button',{name:'Save as draft'})).toHaveClass('btn-text');
  core();await calculate();
  expect(screen.getByRole('button',{name:'Save booking'})).toHaveClass('btn-filled');
 });
 it('puts the destination and the delivery address in one section',async()=>{
  await start();
  const delivery=screen.getByRole('group',{name:'Delivery'});
  expect(within(delivery).getByLabelText('Destination city')).toBeVisible();
  expect(within(delivery).getByLabelText('Delivery address')).toBeVisible();
 });
});
