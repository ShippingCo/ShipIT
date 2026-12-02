/* No fixed rates: a monthly-account booking is priced from the freight typed at the counter,
 * like every other booking. The entered-charges source may now name the account it is billed
 * to, but never a negotiated account rate, a rate-card override or a catalogue option. */
exports.up=pgm=>pgm.sql(`
ALTER TABLE shipit.pricing_quotes DROP CONSTRAINT pricing_entered_charges;
ALTER TABLE shipit.pricing_quotes ADD CONSTRAINT pricing_entered_charges CHECK(version_id IS NOT NULL OR (
 result->'card_id'='null'::jsonb AND result->'rate_version_id'='null'::jsonb AND result->'rate_version_number'='0'::jsonb
 AND result->'rule_id'='null'::jsonb AND result->'approval_actor_id'='null'::jsonb AND result->>'override_status'='none'
 AND result->'variance_paise'='0'::jsonb AND result->'proposal'='true'::jsonb
 AND result->'policy'->>'source_ref'='COUNTER_ENTERED' AND result->'policy'->>'approval_ref'='NOT_REQUIRED'
 AND jsonb_typeof(result->'inputs'->'charges')='object'
 AND result->'inputs'->'charges' ?& ARRAY['freight_paise','packing_paise']
 AND (result->'inputs'->'charges')-ARRAY['freight_paise','packing_paise']='{}'::jsonb
 AND NOT(result->'inputs' ?| ARRAY['override','service_option_id'])
 AND (NOT(result ? 'account') OR (result->'account'->>'rate_source'='normal'
  AND result->'account'->'rate_revision_id'='null'::jsonb AND result->'account'->'rule_index'='null'::jsonb))
 AND jsonb_typeof(result->'inputs'->'charges'->'freight_paise')='number' AND jsonb_typeof(result->'inputs'->'charges'->'packing_paise')='number'
 AND result->'inputs'->'charges'->>'freight_paise'~'^[0-9]+$' AND result->'inputs'->'charges'->>'packing_paise'~'^[0-9]+$'
 AND (result->'inputs'->'charges'->>'freight_paise')::numeric BETWEEN 0 AND 9007199254740991
 AND (result->'inputs'->'charges'->>'packing_paise')::numeric BETWEEN 0 AND 9007199254740991
 AND result->'freight_paise'=result->'inputs'->'charges'->'freight_paise'
 AND result->'packing_paise'=result->'inputs'->'charges'->'packing_paise'
 AND result->'freight_suggestion_paise'=result->'freight_paise'
 AND (result->>'subtotal_paise')::numeric=(result->>'freight_paise')::numeric+(result->>'packing_paise')::numeric
 AND (result->>'subtotal_paise')::numeric BETWEEN 0 AND 9007199254740991
) IS TRUE);
`);
exports.down=()=>{throw new Error('Forward-only evidence migration');};
