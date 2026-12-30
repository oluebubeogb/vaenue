-- Remove credits: every wallet starts at zero. Meetings are free and AI uses plan fair use.
UPDATE credit_wallets
   SET balance_units = 0,
       plan_balance_units = 0,
       plan_grant_units = 0,
       period_used_units = 0,
       plan_period_start = NULL,
       plan_period_end = NULL,
       welcome_notice_shown_at = COALESCE(welcome_notice_shown_at, CURRENT_TIMESTAMP),
       updated_at = CURRENT_TIMESTAMP;
