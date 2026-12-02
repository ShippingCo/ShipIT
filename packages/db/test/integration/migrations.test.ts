import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseError, migrationLockId } from '../../src/index.ts';
import { provisionDatabase, type DisposableDatabase } from '../support.ts';
import {randomUUID} from 'node:crypto';

await test('#190 populated policy upgrade preserves real grants and confines owner/local scope without agent impersonation',{timeout:20000},async t=>{
 const db=await provisionDatabase(t);assert.deepEqual(await db.migrate({count:55}),{applied:55});
 const owner=db.ownerPool(),org=randomUUID(),foreign=randomUUID(),a=randomUUID(),b=randomUUID(),c=randomUUID(),user=randomUUID(),local=randomUUID(),ownerGrant=randomUUID(),localGrant=randomUUID();
 await owner.query("INSERT INTO shipit.organizations(id,display_name) VALUES($1,'Synthetic A'),($2,'Synthetic B')",[org,foreign]);
 await owner.query("INSERT INTO shipit.franchises(id,organization_id,franchise_code,display_name) VALUES($1,$2,'A1','Synthetic A1'),($3,$2,'A2','Synthetic A2'),($4,$5,'B1','Synthetic B1')",[a,org,b,c,foreign]);
 await owner.query('INSERT INTO shipit.auth_users(id) VALUES($1),($2)',[user,local]);
 await owner.query("INSERT INTO shipit.memberships(id,user_id,organization_id,role) VALUES($1,$2,$3,'org_admin'),($4,$5,$3,'franchise_admin')",[ownerGrant,user,org,localGrant,local]);
 await owner.query('INSERT INTO shipit.membership_franchise_scopes(membership_id,organization_id,franchise_id) VALUES($1,$2,$3)',[localGrant,org,a]);
 const before=(await owner.query('SELECT * FROM shipit.memberships ORDER BY id')).rows;
 assert.deepEqual(await db.migrate(),{applied:18});assert.deepEqual(await db.migrate(),{applied:0});
 assert.deepEqual((await owner.query('SELECT * FROM shipit.memberships ORDER BY id')).rows,before);
 const rows=(await owner.query<{membership_id:string;franchise_id:string}>('SELECT membership_id,franchise_id FROM shipit.business_membership_scopes')).rows;
 assert.deepEqual(rows.filter(r=>r.membership_id===ownerGrant).map(r=>r.franchise_id).sort(),[a,b].sort());
 assert.deepEqual(rows.filter(r=>r.membership_id===localGrant).map(r=>r.franchise_id),[a]);
 for(const [actor,franchise,role,expected]of [[user,a,'dispatcher',true],[user,b,'franchise_admin',true],[user,c,'franchise_admin',false],[local,b,'franchise_admin',false],[user,a,'delivery_agent',false]] as const)
  assert.equal((await owner.query<{allowed:boolean}>('SELECT shipit.custody_member($1,$2,$3,$4) allowed',[org,franchise,actor,role])).rows[0]!.allowed,expected);
 await owner.query("UPDATE shipit.memberships SET lifecycle='revoked',revoked_at=clock_timestamp(),version=version+1 WHERE id=$1",[ownerGrant]);
 assert.equal((await owner.query<{allowed:boolean}>("SELECT shipit.custody_member($1,$2,$3,'franchise_admin') allowed",[org,a,user])).rows[0]!.allowed,false);
});

async function migrationFixture(t: TestContext, files: Record<string, string>): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'shipit-migrations-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [name, sql] of Object.entries(files)) {
    await writeFile(join(directory, name), `exports.up = (pgm) => { pgm.sql(${JSON.stringify(sql)}); };\n`, { mode: 0o600 });
  }
  return directory;
}

async function migrationNames(database: DisposableDatabase) {
  const pool = database.ownerPool();
  try {
    return (await pool.query<{ name: string }>('SELECT name FROM shipit_migrations.pgmigrations ORDER BY id')).rows.map((row) => row.name);
  } finally { await pool.close(); }
}

function migrationProcess(database: DisposableDatabase, directory: string) {
  const child = spawn(process.execPath, ['--experimental-strip-types',
    fileURLToPath(new URL('../migration-process.ts', import.meta.url))], {
    env: { ...process.env, NODE_ENV: 'test', TEST_DATABASE_IDENTITY: 'db_test_1',
      TEST_DATABASE_URL: database.migrationConfig().connectionString, DB_TEST_MIGRATION_DIRECTORY: directory },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const result = new Promise<{ status: number | null; output: unknown }>((resolve, reject) => {
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output.length > 1024) child.kill('SIGKILL');
    });
    // Keep raw subprocess stderr out of assertion diagnostics. The subprocess
    // communicates only controlled JSON; startup failures still fail the test.
    child.stderr.resume();
    const deadline = setTimeout(() => child.kill('SIGKILL'), 10000);
    child.once('error', () => { clearTimeout(deadline); reject(new Error('DB_TEST_MIGRATION_PROCESS_FAILED')); });
    child.once('close', (status) => {
      clearTimeout(deadline);
      try { resolve({ status, output: JSON.parse(output) as unknown }); }
      catch { reject(new Error('DB_TEST_MIGRATION_PROCESS_FAILED')); }
    });
  });
  // Keep an early child failure handled while the parent observes the lock;
  // callers still await the original result and fail on the controlled error.
  void result.catch(() => {});
  return { result, stop: async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await result.catch(() => {});
  } };
}

await test('fresh migrations persist a ledger, repeat as no-op and create tenancy, authentication and membership tables', { timeout: 20000 }, async (t) => {
  const database = await provisionDatabase(t);
  assert.deepEqual(await database.migrate(), { applied: 73 });
  const initial = await migrationNames(database);
  assert.equal(initial.length, 73);
  assert.deepEqual(await database.migrate(), { applied: 0 });
  assert.deepEqual(await migrationNames(database), initial);
  const owner = database.ownerPool();
  const schemas = await owner.query<{ schema: string }>("SELECT nspname AS schema FROM pg_namespace WHERE nspname IN ('shipit', 'shipit_migrations') ORDER BY nspname");
  assert.deepEqual(schemas.rows, [{ schema: 'shipit' }, { schema: 'shipit_migrations' }]);
  const tables = await owner.query<{ schema: string; name: string }>(
    `SELECT schemaname AS schema, tablename AS name FROM pg_tables
     WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY schemaname, tablename`);
    assert.deepEqual(tables.rows, [...['account_statement_lines','account_statements','advance_refund_commands','agent_daily_cash_captures','agent_fee_earnings','agent_fee_term_revisions','agent_money_commands','agent_settlement_decisions','agent_settlement_events','agent_settlement_submissions','attachment_audit_events','attachment_commands','attachments','audit_records','auth_challenges','auth_delivery_jobs','auth_identifiers','auth_rate_limits','auth_security_events','auth_sessions','auth_users'].map(name=>({schema:'shipit',name})),...['booking_audit_events','booking_cancellations','booking_commands','booking_obligations','booking_services','bookings','carrier_commands','carrier_dockets','carrier_import_commits','carrier_import_outcomes','carrier_import_runs','carrier_installations','carrier_mappings','carrier_observations','carrier_rate_approvals','carrier_rate_commands','carrier_rate_imports','carrier_references','carrier_tracking_checkpoints','carrier_tracking_decisions','carrier_tracking_records','cash_close_commands','cash_close_dependencies','cash_close_sessions','cash_handover_attributions','cash_handover_commands','cash_handover_legs','cash_handovers','cash_location_revisions','cash_locations','cash_receipt_component_captures','cash_receipt_components','cashbook_effect_legs','cashbook_effects','cashbook_request_decisions','cashbook_requests','cashbook_source_versions','cod_beneficiaries','cod_beneficiary_revisions','cod_obligation_revisions','cod_obligations','cod_receipt_allocations','conversation_inference_budgets','conversation_inferences','counter_booking_events','counter_bookings','custody_access_events','custody_assignment_instructions','custody_commands','custody_discrepancies','custody_events','custody_grant_revocations','custody_manifest_cancellations','custody_manifest_items','custody_manifests','custody_receipts','custody_releases','custody_transfer_grants','customer_access_bindings','customer_access_commands','customer_account_audit_events','customer_account_bookings','customer_account_customer_links','customer_account_rates','customer_account_revisions','customer_accounts','customer_audit_events','customer_commands','customer_conversation_turns','customer_conversations','customer_credit_approvals','customer_credit_requests','customer_quote_policies','customer_quote_policy_commands','customer_quotes','customer_tracking_grants','customers','delivery_attempts','delivery_audit_events','delivery_challenge_sends','delivery_challenges','delivery_commands','delivery_exception_approvals','delivery_exception_requests','delivery_proofs','delivery_recipients','domain_events','eway_commands','eway_policies','eway_record_revisions','eway_records','financial_access_events','financial_adjustment_requests','financial_changes','financial_deletion_denials','financial_document_links','financial_policy_revisions','financial_refund_evidence','financial_request_decisions','franchises'].map(name=>({schema:'shipit',name})),
    ...['invitation_franchise_scopes','issued_receipts','lot_audit_events','lot_code_counters','lot_commands','lot_memberships','lot_message_requests','lots','membership_audit_events','membership_franchise_scopes','membership_invitations','memberships'].map(name=>({schema:'shipit',name})),
    { schema: 'shipit', name: 'money_receipt_allocations' }, { schema: 'shipit', name: 'money_receipt_audit_events' }, { schema: 'shipit', name: 'money_receipt_commands' }, { schema: 'shipit', name: 'money_receipts' }, { schema: 'shipit', name: 'notification_automation_decisions' }, { schema: 'shipit', name: 'notification_policy_activations' }, { schema: 'shipit', name: 'onboarding_commands' }, { schema: 'shipit', name: 'organizations' },
    ...['outbox_attempts','outbox_jobs','outbox_receipts','outbox_redrives','outbox_schedule','outbox_streams'].map(name=>({schema:'shipit',name})),
    ...['owner_report_access_events','owner_report_alerts','owner_report_commands','owner_report_consents','owner_report_deliveries','owner_report_delivery_history','owner_report_franchises','owner_report_recipients','owner_report_runs','owner_report_schedules'].map(name=>({schema:'shipit',name})),
    ...['parcel_bulk_requests','parcel_commands','parcel_dispatch_manifests','parcel_failed_attempts','parcel_rto_approvals','parcel_transitions','parcels'].map(name=>({schema:'shipit',name})),
    ...['payment_audit_events','payment_commands','payment_entries','pickup_commands','pickup_events','pickup_requests','pricing_audit_events','pricing_cards','pricing_commands','pricing_quotes','pricing_rules','pricing_versions','receipt_audit_events','receiving_account_audit_events','receiving_account_revisions','receiving_accounts','reconciliation_access_events','reconciliation_batches','reconciliation_classifications','reconciliation_commands','reconciliation_config_versions','reconciliation_imports','reconciliation_mapping_versions','reconciliation_match_sources','reconciliation_match_transactions','reconciliation_matches','reconciliation_review_revisions','reconciliation_row_outcomes','reconciliation_transactions','reconciliation_unmatches','report_access_events','report_snapshots','route_audit_events','route_commands','route_delay_fanout_items','route_delay_fanouts','route_delay_reminder_commands','route_delay_reminder_events','route_lots','route_manifest_parcels','route_manifest_sources','route_manifests','route_message_requests','route_parcel_effects','route_parcels','routes','settings_commands','settings_events','settings_versions','shipment_cost_aliases','shipment_cost_allocations','shipment_cost_commands','shipment_cost_revisions','shipment_cost_sources','support_cases','support_commands','support_events','tax_audit_events','tax_calculations','tax_cards','tax_commands','tax_intents','tax_resolutions','tax_versions','whatsapp_commands','whatsapp_consent_disclosures','whatsapp_consent_receipts','whatsapp_consent_state','whatsapp_delivery_observations','whatsapp_inbox','whatsapp_inbox_attempts','whatsapp_installations','whatsapp_outbound','whatsapp_outbound_attempts','whatsapp_outbound_redrives','whatsapp_templates','whatsapp_webhook_quarantine'].map(name=>({schema:'shipit',name})), { schema: 'shipit_migrations', name: 'pgmigrations' }]);
});

await test('released Issue 10 infrastructure upgrades to tenancy and repeated migration preserves roots', { timeout: 20000 }, async (t) => {
  const database = await provisionDatabase(t);
  assert.deepEqual(await database.migrate({ count: 1 }), { applied: 1 });
  assert.deepEqual(await migrationNames(database), ['1788868800000-infrastructure-schema']);
  const owner = database.ownerPool();
  assert.equal((await owner.query<{ relation: string | null }>(
    "SELECT to_regclass('shipit.organizations')::text AS relation")).rows[0]?.relation, null);
  assert.deepEqual(await database.migrate(), { applied: 72 });
  await owner.query('INSERT INTO shipit.organizations (id, display_name) VALUES ($1, $2)',
    ['00000000-0000-4000-8000-000000000001', 'Organization Alpha']);
  assert.deepEqual(await database.migrate(), { applied: 0 });
  assert.equal((await owner.query<{ count: string }>('SELECT count(*) FROM shipit.organizations')).rows[0]?.count, '1');
  assert.deepEqual(await migrationNames(database), [
    '1788868800000-infrastructure-schema', '1788872400000-organization-franchise-tenancy', '1788958800000-operator-authentication',
    '1789045200000-memberships-authorization', '1789059600000-tenant-audit-ownership', '1789146000000-append-only-audit', '1789232400000-independent-onboarding', '1789318800000-tenant-private-customers', '1789405200000-versioned-pricing', '1789491600000-tax-proposals', '1789578000000-atomic-bookings', '1789664400000-booking-retrieval', '1789750800000-guarded-parcel-lifecycle', '1789837200000-bounded-parcel-bulk', '1789923600000-persistent-lots', '1790010000000-dispatch-route-manifests', '1790096400000-atomic-route-events', '1790182800000-payment-ledger', '1790269200000-immutable-issued-receipts', '1790355600000-private-attachments', '1790442000000-external-eway-records',
    '1790528400000-durable-outbox',
    '1790614800000-whatsapp-registry',
    '1790701200000-whatsapp-webhook-inbox',
    '1790787600000-scoped-messaging-consent',
    '1790874000000-whatsapp-outbound',
    '1790960400000-notification-automation',
    '1791046800000-route-delay-fanout',
    '1791133200000-secure-delivery-proof',
    '1791306000000-private-customer-tracking','1791392400000-trusted-conversation-tools','1791478800000-customer-shipment-quotes','1791565200000-pickup-requests','1791651600000-human-handoff','1791738000000-multilingual-intents','1791824400000-assistant-outcomes','1791910800000-manual-carriers','1791997200000-carrier-csv-imports','1792083600000-carrier-reconciliation','1792170000000-carrier-rates','1792256400000-manual-carrier-qualification', '1792342800000-report-snapshots','1792429200000-sales-financial-evidence','1792515600000-receiving-accounts','1792602000000-financial-adjustment-workflow',
    '1792688400000-expenses-cashbook',
    '1792774800000-agent-parcel-custody',
    '1792861200000-agent-money-settlements',
    '1792947600000-cash-closing',
    '1793034000000-shipment-costs',
    '1793120400000-versioned-settings',
    '1793206800000-customer-accounts','1793293200000-manual-reconciliation','1793379600000-monthly-account-statements','1793466000000-owner-report-schedules','1793552400000-owner-business-authority','1793638800000-booking-parcel-details','1793638801000-booking-service-catalog','1793638802000-pdf-booking-attachments','1793638803000-operational-booking-cancellations','1793638804000-optional-recipient-phone','1793638805000-business-gst-settings','1793725200000-counter-entered-charges','1793811600000-optional-counter-bookings','1793818800000-lot-planning-entries','1793818801000-lot-message-sources','1793898000000-dispatch-route-demo-parity','1793984400000-shop-presentation','1793984401000-independent-lot-planning','1794070800000-customer-name-search-case','1794157200000-route-event-notes','1794243600000-instant-booking-cancellations','1794330000000-counter-entered-account-charges',
  ]);
});

await test('prior migration snapshot upgrades forward and preserves committed fixture state', { timeout: 20000 }, async (t) => {
  const database = await provisionDatabase(t);
  const directory = await migrationFixture(t, {
    '1700000000000-synthetic-base.cjs': 'CREATE SCHEMA synthetic_upgrade; CREATE TABLE synthetic_upgrade.probe (label text PRIMARY KEY);',
    '1700000000001-synthetic-upgrade.cjs': 'ALTER TABLE synthetic_upgrade.probe ADD COLUMN revision integer NOT NULL DEFAULT 2;',
  });
  assert.deepEqual(await database.migrate({ dir: directory, count: 1 }), { applied: 1 });
  assert.deepEqual(await migrationNames(database), ['1700000000000-synthetic-base']);
  const owner = database.ownerPool();
  await owner.query('INSERT INTO synthetic_upgrade.probe (label) VALUES ($1)', ['synthetic_prior_snapshot']);
  assert.deepEqual(await database.migrate({ dir: directory }), { applied: 1 });
  assert.deepEqual(await migrationNames(database), ['1700000000000-synthetic-base', '1700000000001-synthetic-upgrade']);
  assert.deepEqual((await owner.query<{ label: string; revision: number }>('SELECT label, revision FROM synthetic_upgrade.probe')).rows,
    [{ label: 'synthetic_prior_snapshot', revision: 2 }]);
  assert.deepEqual(await database.migrate({ dir: directory }), { applied: 0 });
});

await test('failed migration is rolled back, absent from ledger and unlocks for corrected unapplied work', { timeout: 20000 }, async (t) => {
  const database = await provisionDatabase(t);
  const directory = await migrationFixture(t, {
    '1700000000000-synthetic-base.cjs': 'CREATE SCHEMA synthetic_failure; CREATE TABLE synthetic_failure.stable (label text PRIMARY KEY);',
    '1700000000001-synthetic-failure.cjs': 'CREATE TABLE synthetic_failure.uncommitted (label text); SELECT 1 / 0;',
  });
  await database.migrate({ dir: directory, count: 1 });
  await assert.rejects(database.migrate({ dir: directory }), (error: unknown) =>
    error instanceof DatabaseError && error.code === 'DB_MIGRATION_FAILED');
  assert.deepEqual(await migrationNames(database), ['1700000000000-synthetic-base']);
  const owner = database.ownerPool();
  assert.equal((await owner.query<{ relation: string | null }>(
    "SELECT to_regclass('synthetic_failure.uncommitted')::text AS relation")).rows[0]?.relation, null);
  // The failed fixture was never applied or released. Remove that unpublished
  // fixture and add a new forward correction; applied history is left untouched.
  await rm(join(directory, '1700000000001-synthetic-failure.cjs'));
  await writeFile(join(directory, '1700000000002-synthetic-correction.cjs'),
    'exports.up = (pgm) => { pgm.sql("CREATE TABLE synthetic_failure.corrected (label text);"); };\n');
  assert.deepEqual(await database.migrate({ dir: directory }), { applied: 1 });
  assert.deepEqual(await migrationNames(database), ['1700000000000-synthetic-base', '1700000000002-synthetic-correction']);
  assert.equal((await owner.query<{ relation: string | null }>(
    "SELECT to_regclass('synthetic_failure.corrected')::text AS relation")).rows[0]?.relation, 'synthetic_failure.corrected');
});

await test('two migration processes fail safely on the same real advisory lock and recover without overlap', { timeout: 25000 }, async (t) => {
  const database = await provisionDatabase(t);
  const directory = await migrationFixture(t, {
    '1700000000000-synthetic-concurrency.cjs': 'SELECT pg_sleep(3); CREATE SCHEMA synthetic_concurrency; CREATE TABLE synthetic_concurrency.once (label text);',
  });
  const first = migrationProcess(database, directory);
  let second: ReturnType<typeof migrationProcess> | undefined;
  try {
    // Observe the actual lock from another connection before launching contender.
    // Polling has a deadline; no mock promises or assumed scheduler timing.
    const deadline = performance.now() + 5000;
    let locked = false;
    while (performance.now() < deadline) {
      const result = await database.adminQuery<{ locked: boolean }>(
        `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND classid::bigint * 4294967296 + objid::bigint = $1::bigint) AS locked`, [migrationLockId]);
      if (result.rows[0]?.locked) { locked = true; break; }
      await delay(25);
    }
    assert.equal(locked, true, 'first migration must hold the PostgreSQL advisory lock');
    second = migrationProcess(database, directory);
    const [firstResult, secondResult] = await Promise.all([first.result, second.result]);
    assert.deepEqual(firstResult, { status: 0, output: { applied: 1 } });
    assert.deepEqual(secondResult, { status: 1, output: { code: 'DB_MIGRATION_LOCKED' } });
    assert.deepEqual(await migrationNames(database), ['1700000000000-synthetic-concurrency']);
    assert.deepEqual(await database.migrate({ dir: directory }), { applied: 0 });
    const owner = database.ownerPool();
    assert.equal((await owner.query<{ relation: string | null }>(
      "SELECT to_regclass('synthetic_concurrency.once')::text AS relation")).rows[0]?.relation, 'synthetic_concurrency.once');
  } finally {
    await first.stop();
    await second?.stop();
  }
});

await test('lock owner disconnect releases advisory lock and a new migrator succeeds', { timeout: 20000 }, async (t) => {
  const database = await provisionDatabase(t);
  const owner = database.ownerPool();
  const client = await owner.connect();
  await client.query('SELECT pg_advisory_lock($1::bigint)', [migrationLockId]);
  await assert.rejects(database.migrate(), (error: unknown) =>
    error instanceof DatabaseError && error.code === 'DB_MIGRATION_LOCKED');
  client.release();
  await owner.close();
  assert.deepEqual(await database.migrate(), { applied: 73 });
  const installedOwner = database.ownerPool(), held = await installedOwner.connect();
  try {
    await held.query('SELECT pg_advisory_lock($1::bigint)', [migrationLockId]);
    // Grant preparation reuses only a successful full install; permissions are
    // still granted against the actual tables while explicit migration stays guarded.
    await database.prepareAudit();
    assert.equal((await installedOwner.query<{ allowed: boolean }>(
      "SELECT has_table_privilege($1, 'shipit.audit_history', 'SELECT') AS allowed",
      [database.runtimeRole])).rows[0]?.allowed, true);
    await assert.rejects(database.migrate(), { code: 'DB_MIGRATION_LOCKED' });
    // A failed explicit attempt invalidates setup knowledge and must not be hidden.
    await assert.rejects(database.prepareAudit(), { code: 'DB_MIGRATION_LOCKED' });
  } finally {
    await held.query('SELECT pg_advisory_unlock($1::bigint)', [migrationLockId]);
    held.release();
  }
  await database.prepareAudit();
  assert.deepEqual(await database.migrate(), { applied: 0 });
});
