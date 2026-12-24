CREATE TABLE `account_balance_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`checked_at` integer NOT NULL,
	`balance` numeric NOT NULL,
	`note` text,
	`source` text DEFAULT 'manual' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `bank_account`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_balance_checks_account_time_idx` ON `account_balance_checks` (`account_id`,`checked_at`);--> statement-breakpoint
CREATE INDEX `account_balance_checks_user_idx` ON `account_balance_checks` (`user_id`);--> statement-breakpoint
CREATE TABLE `account_interest_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`effective_from` text NOT NULL,
	`annual_rate` numeric NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `bank_account`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "account_interest_rates_rate_check" CHECK("account_interest_rates"."annual_rate" >= 0 AND "account_interest_rates"."annual_rate" < 100)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_interest_rates_account_from_idx` ON `account_interest_rates` (`account_id`,`effective_from`);--> statement-breakpoint
CREATE INDEX `account_interest_rates_user_idx` ON `account_interest_rates` (`user_id`);--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`statement_id` text,
	`sms_notification_id` text,
	`object_key` text NOT NULL,
	`file_name` text NOT NULL,
	`mime_type` text NOT NULL,
	`size` integer NOT NULL,
	`sha256` text NOT NULL,
	`reading` text,
	`text` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`statement_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`sms_notification_id`) REFERENCES `sms_notifications`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "attachments_target_check" CHECK("attachments"."statement_id" IS NOT NULL OR "attachments"."sms_notification_id" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `attachments_statement_idx` ON `attachments` (`statement_id`);--> statement-breakpoint
CREATE INDEX `attachments_sms_idx` ON `attachments` (`sms_notification_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `attachments_user_sha_idx` ON `attachments` (`user_id`,`sha256`);--> statement-breakpoint
CREATE TABLE `bank_account` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`starting_balance` numeric NOT NULL,
	`account_name` text NOT NULL,
	`created_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `bank_account_user_idx` ON `bank_account` (`user_id`);--> statement-breakpoint
CREATE TABLE `budget_income_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`budget_year_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`rule` text DEFAULT '{}' NOT NULL,
	`source` text DEFAULT 'statements' NOT NULL,
	`destination` text NOT NULL,
	`destination_line_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`budget_year_id`) REFERENCES `budget_years`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`destination_line_id`) REFERENCES `budget_lines`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `budget_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`budget_year_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`rule` text DEFAULT '{}' NOT NULL,
	`allocation_kind` text NOT NULL,
	`allocation_amount` numeric DEFAULT '0' NOT NULL,
	`discretionary` integer DEFAULT true NOT NULL,
	`closed` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`budget_year_id`) REFERENCES `budget_years`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `budget_lines_year_position_idx` ON `budget_lines` (`budget_year_id`,`position`);--> statement-breakpoint
CREATE TABLE `budget_years` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`start_date` integer NOT NULL,
	`end_date` integer NOT NULL,
	`opening_balance_line_id` text,
	`opening_balance_destination` text DEFAULT 'waterfall' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `budget_years_user_idx` ON `budget_years` (`user_id`);--> statement-breakpoint
CREATE TABLE `credit_card_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`card_limit` numeric NOT NULL,
	`billing_date` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `bank_account`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `credit_card_accounts_account_id_unique` ON `credit_card_accounts` (`account_id`);--> statement-breakpoint
CREATE TABLE `data_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`export_id` text NOT NULL,
	`exported_at` integer NOT NULL,
	`counts` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `data_imports_user_export_idx` ON `data_imports` (`user_id`,`export_id`);--> statement-breakpoint
CREATE TABLE `email_inboxes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	`revoked_at` integer,
	`confirmation_code` text,
	`confirmation_url` text,
	`confirmation_received_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `email_inboxes_token_idx` ON `email_inboxes` (`token`);--> statement-breakpoint
CREATE UNIQUE INDEX `email_inboxes_active_user_idx` ON `email_inboxes` (`user_id`) WHERE revoked_at IS NULL;--> statement-breakpoint
CREATE TABLE `emis` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`credit_id` text NOT NULL,
	`principal` numeric NOT NULL,
	`tenure` numeric NOT NULL,
	`annual_interest_rate` numeric NOT NULL,
	`processing_fees` numeric NOT NULL,
	`processing_fees_gst` numeric NOT NULL,
	`gst` numeric NOT NULL,
	`created_at` integer NOT NULL,
	`first_installment_date` integer NOT NULL,
	`processing_fees_date` integer NOT NULL,
	`iafe` numeric DEFAULT '0' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`additional_attributes` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`credit_id`) REFERENCES `credit_card_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `emis_user_idx` ON `emis` (`user_id`);--> statement-breakpoint
CREATE TABLE `epfo_interest_credits` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`instrument_code` text NOT NULL,
	`financial_year_start` integer NOT NULL,
	`amount` numeric NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `epfo_interest_credits_account_year_idx` ON `epfo_interest_credits` (`user_id`,`instrument_code`,`financial_year_start`);--> statement-breakpoint
CREATE TABLE `friends_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`created_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `friends_profiles_user_idx` ON `friends_profiles` (`user_id`);--> statement-breakpoint
CREATE TABLE `inbound_emails` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`inbox_id` text NOT NULL,
	`ses_message_id` text NOT NULL,
	`received_at` integer NOT NULL,
	`from_address` text NOT NULL,
	`from_domain` text NOT NULL,
	`subject` text NOT NULL,
	`dkim_verdict` text NOT NULL,
	`dmarc_verdict` text NOT NULL,
	`spam_verdict` text NOT NULL,
	`virus_verdict` text NOT NULL,
	`status` text NOT NULL,
	`reject_reason` text,
	`attachments` text DEFAULT '[]' NOT NULL,
	`object_key` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`inbox_id`) REFERENCES `email_inboxes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbound_emails_ses_message_idx` ON `inbound_emails` (`ses_message_id`);--> statement-breakpoint
CREATE INDEX `inbound_emails_user_received_idx` ON `inbound_emails` (`user_id`,"received_at" desc);--> statement-breakpoint
CREATE TABLE `instrument_asset_classes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`investment_kind` text NOT NULL,
	`instrument_code` text NOT NULL,
	`asset_class` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `instrument_asset_classes_instrument_idx` ON `instrument_asset_classes` (`user_id`,`investment_kind`,`instrument_code`);--> statement-breakpoint
CREATE TABLE `investment_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`investment_id` text NOT NULL,
	`statement_id` text NOT NULL,
	`amount` numeric NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`investment_id`) REFERENCES `investments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`statement_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "investment_payments_amount_check" CHECK("investment_payments"."amount" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `investment_payments_pair_idx` ON `investment_payments` (`investment_id`,`statement_id`);--> statement-breakpoint
CREATE INDEX `investment_payments_statement_idx` ON `investment_payments` (`statement_id`);--> statement-breakpoint
CREATE INDEX `investment_payments_user_idx` ON `investment_payments` (`user_id`);--> statement-breakpoint
CREATE TABLE `investments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`investment_kind` text NOT NULL,
	`instrument_code` text,
	`stock_market` text,
	`is_rsu` integer DEFAULT false NOT NULL,
	`investment_date` integer NOT NULL,
	`investment_amount` numeric NOT NULL,
	`maturity_date` integer,
	`maturity_amount` numeric,
	`amount` numeric,
	`units` numeric,
	`annual_rate` numeric,
	`is_closed` integer DEFAULT false NOT NULL,
	`closed_at` integer,
	`salary_payment_id` text,
	`sold_from_id` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`salary_payment_id`) REFERENCES `salary_payments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`sold_from_id`) REFERENCES `investments`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `investments_salary_payment_id_unique` ON `investments` (`salary_payment_id`);--> statement-breakpoint
CREATE INDEX `investments_user_idx` ON `investments` (`user_id`);--> statement-breakpoint
CREATE INDEX `investments_sold_from_idx` ON `investments` (`sold_from_id`);--> statement-breakpoint
CREATE TABLE `market_instruments` (
	`instrument_key` text PRIMARY KEY NOT NULL,
	`name` text,
	`name_fetched_at` integer,
	`quote` text,
	`quote_fetched_at` integer,
	`history_start` text,
	`history_end` text,
	`history_synced_at` integer
);
--> statement-breakpoint
CREATE TABLE `market_prices` (
	`instrument_key` text NOT NULL,
	`day` text NOT NULL,
	`price` numeric NOT NULL,
	PRIMARY KEY(`instrument_key`, `day`)
);
--> statement-breakpoint
CREATE TABLE `mutual_fund_holdings` (
	`id` text PRIMARY KEY NOT NULL,
	`scheme_code` text NOT NULL,
	`company_name` text NOT NULL,
	`stock_ref` text,
	`sector` text,
	`asset_type` text,
	`instrument` text,
	`rating` text,
	`weight_percent` numeric NOT NULL,
	`market_value_crore` numeric,
	FOREIGN KEY (`scheme_code`) REFERENCES `mutual_fund_schemes`(`scheme_code`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mutual_fund_holdings_scheme_idx` ON `mutual_fund_holdings` (`scheme_code`);--> statement-breakpoint
CREATE TABLE `mutual_fund_schemes` (
	`scheme_code` text PRIMARY KEY NOT NULL,
	`provider_id` text,
	`scheme_name` text NOT NULL,
	`fund_house` text,
	`category` text,
	`sub_category` text,
	`expense_ratio` numeric,
	`aum_crore` numeric,
	`benchmark` text,
	`portfolio_turnover` numeric,
	`return_stats` text,
	`portfolio_date` integer,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `recurring_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`amount` numeric NOT NULL,
	`frequency` text NOT NULL,
	`frequency_multiplier` numeric DEFAULT '1' NOT NULL,
	`start_date` integer NOT NULL,
	`end_date` integer,
	`category` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `recurring_payments_user_idx` ON `recurring_payments` (`user_id`);--> statement-breakpoint
CREATE TABLE `report_boundaries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`boundary_date` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `report_boundaries_user_date_idx` ON `report_boundaries` (`user_id`,`boundary_date`);--> statement-breakpoint
CREATE TABLE `report_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`input_schema` text NOT NULL,
	`code` text NOT NULL,
	`output_schema` text NOT NULL,
	`spec` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `report_templates_user_id_unique` ON `report_templates` (`user_id`);--> statement-breakpoint
CREATE TABLE `rsu_vests` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`grant_id` text NOT NULL,
	`vest_date` integer NOT NULL,
	`units` numeric NOT NULL,
	`is_released` integer DEFAULT false NOT NULL,
	`unit_price` numeric,
	`fx_rate_to_inr` numeric,
	`units_withheld` numeric,
	`released_investment_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`grant_id`) REFERENCES `investments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`released_investment_id`) REFERENCES `investments`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "rsu_vests_units_check" CHECK("rsu_vests"."units" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rsu_vests_released_investment_id_unique` ON `rsu_vests` (`released_investment_id`);--> statement-breakpoint
CREATE INDEX `rsu_vests_grant_date_idx` ON `rsu_vests` (`grant_id`,`vest_date`);--> statement-breakpoint
CREATE INDEX `rsu_vests_user_idx` ON `rsu_vests` (`user_id`);--> statement-breakpoint
CREATE TABLE `salary_bonuses` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`component_id` text NOT NULL,
	`expected_date` integer NOT NULL,
	`estimated_amount` numeric NOT NULL,
	`actual_amount` numeric,
	`notes` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`component_id`) REFERENCES `salary_components`(`id`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED
);
--> statement-breakpoint
CREATE INDEX `salary_bonuses_user_date_idx` ON `salary_bonuses` (`user_id`,`expected_date`);--> statement-breakpoint
CREATE TABLE `salary_components` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`frequency` text DEFAULT 'monthly' NOT NULL,
	`classification` text DEFAULT 'regular' NOT NULL,
	`affects_taxable_income` integer DEFAULT false NOT NULL,
	`proratable` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `salary_components_user_name_idx` ON `salary_components` (`user_id`,`name`);--> statement-breakpoint
CREATE TABLE `salary_payment_components` (
	`id` text PRIMARY KEY NOT NULL,
	`payment_id` text NOT NULL,
	`component_id` text,
	`bonus_id` text,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`classification` text DEFAULT 'regular' NOT NULL,
	`affects_taxable_income` integer DEFAULT false NOT NULL,
	`amount` numeric NOT NULL,
	FOREIGN KEY (`payment_id`) REFERENCES `salary_payments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`component_id`) REFERENCES `salary_components`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`bonus_id`) REFERENCES `salary_bonuses`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `salary_payment_components_payment_idx` ON `salary_payment_components` (`payment_id`);--> statement-breakpoint
CREATE TABLE `salary_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`revision_id` text NOT NULL,
	`statement_id` text,
	`period_start` integer NOT NULL,
	`payment_date` integer NOT NULL,
	`days_paid` integer NOT NULL,
	`days_in_period` integer NOT NULL,
	`notes` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`revision_id`) REFERENCES `salary_revisions`(`id`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED,
	FOREIGN KEY (`statement_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `salary_payments_statement_id_unique` ON `salary_payments` (`statement_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `salary_payments_user_revision_period_idx` ON `salary_payments` (`user_id`,`revision_id`,`period_start`);--> statement-breakpoint
CREATE INDEX `salary_payments_user_date_idx` ON `salary_payments` (`user_id`,`payment_date`);--> statement-breakpoint
CREATE TABLE `salary_revision_components` (
	`revision_id` text NOT NULL,
	`component_id` text NOT NULL,
	`amount` numeric NOT NULL,
	PRIMARY KEY(`revision_id`, `component_id`),
	FOREIGN KEY (`revision_id`) REFERENCES `salary_revisions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`component_id`) REFERENCES `salary_components`(`id`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED
);
--> statement-breakpoint
CREATE TABLE `salary_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`effective_from` integer NOT NULL,
	`pay_day` integer DEFAULT 25 NOT NULL,
	`pay_date_rule` text DEFAULT 'previous_weekday' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `salary_revisions_user_effective_idx` ON `salary_revisions` (`user_id`,`effective_from`);--> statement-breakpoint
CREATE TABLE `salary_tax_settings` (
	`user_id` text NOT NULL,
	`financial_year_start` integer NOT NULL,
	`standard_deduction` numeric DEFAULT '75000' NOT NULL,
	`other_taxable_income` numeric DEFAULT '0' NOT NULL,
	`other_deductions` numeric DEFAULT '0' NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `financial_year_start`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `self_transfer_statements` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`from_account_id` text NOT NULL,
	`to_account_id` text NOT NULL,
	`amount` numeric NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_account_id`) REFERENCES `bank_account`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_account_id`) REFERENCES `bank_account`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `self_transfer_statements_created_at_idx` ON `self_transfer_statements` ("created_at" desc);--> statement-breakpoint
CREATE INDEX `self_transfer_user_created_id_idx` ON `self_transfer_statements` (`user_id`,"created_at" desc,`id`);--> statement-breakpoint
CREATE TABLE `sms_notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`amount` numeric NOT NULL,
	`type` text NOT NULL,
	`merchant` text,
	`reference` text,
	`account_last_4` text,
	`sms_body` text NOT NULL,
	`sender` text NOT NULL,
	`timestamp` integer NOT NULL,
	`bank_name` text NOT NULL,
	`is_from_card` integer DEFAULT false NOT NULL,
	`currency` text DEFAULT 'INR' NOT NULL,
	`from_account` text,
	`to_account` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`additional_attributes` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sms_notifications_user_idx` ON `sms_notifications` (`user_id`);--> statement-breakpoint
CREATE TABLE `splits` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`statement_id` text NOT NULL,
	`amount` numeric NOT NULL,
	`friend_id` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`statement_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`friend_id`) REFERENCES `friends_profiles`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `splits_statement_id_idx` ON `splits` (`statement_id`);--> statement-breakpoint
CREATE INDEX `splits_user_statement_idx` ON `splits` (`user_id`,`statement_id`);--> statement-breakpoint
CREATE TABLE `statement_import_links` (
	`id` text PRIMARY KEY NOT NULL,
	`import_id` text NOT NULL,
	`statement_id` text,
	`self_transfer_id` text,
	FOREIGN KEY (`import_id`) REFERENCES `statement_imports`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`statement_id`) REFERENCES `statements`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`self_transfer_id`) REFERENCES `self_transfer_statements`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "statement_import_links_one_target" CHECK(("statement_import_links"."statement_id" IS NULL) <> ("statement_import_links"."self_transfer_id" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `statement_import_links_import_idx` ON `statement_import_links` (`import_id`);--> statement-breakpoint
CREATE INDEX `statement_import_links_statement_idx` ON `statement_import_links` (`statement_id`);--> statement-breakpoint
CREATE INDEX `statement_import_links_self_transfer_idx` ON `statement_import_links` (`self_transfer_id`);--> statement-breakpoint
CREATE TABLE `statement_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text NOT NULL,
	`source` text NOT NULL,
	`inbound_email_id` text,
	`file_name` text NOT NULL,
	`file_hash` text NOT NULL,
	`issuer` text NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`statement_date` text,
	`opening_balance` numeric,
	`closing_balance` numeric,
	`total_due` numeric,
	`rows` text NOT NULL,
	`summary` text NOT NULL,
	`outcome` text,
	`check` text,
	`status` text DEFAULT 'review' NOT NULL,
	`created_at` integer NOT NULL,
	`applied_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `bank_account`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`inbound_email_id`) REFERENCES `inbound_emails`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `statement_imports_user_file_idx` ON `statement_imports` (`user_id`,`file_hash`);--> statement-breakpoint
CREATE INDEX `statement_imports_account_period_idx` ON `statement_imports` (`account_id`,`period_start`);--> statement-breakpoint
CREATE INDEX `statement_imports_user_status_idx` ON `statement_imports` (`user_id`,`status`);--> statement-breakpoint
CREATE TABLE `statement_sources` (
	`account_id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`issuer` text NOT NULL,
	`card_last4` text,
	`password` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `bank_account`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `statements` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`account_id` text,
	`friend_id` text,
	`amount` numeric NOT NULL,
	`category` text NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`statementKind` text DEFAULT 'expense' NOT NULL,
	`taxable_amount` numeric,
	`created_at` integer NOT NULL,
	`additional_attributes` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`account_id`) REFERENCES `bank_account`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`friend_id`) REFERENCES `friends_profiles`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "expense_check" CHECK(
      ("statements"."statementKind" != 'expense') OR 
      (("statements"."account_id" IS NOT NULL AND "statements"."friend_id" IS NULL) OR 
       ("statements"."account_id" IS NULL AND "statements"."friend_id" IS NOT NULL))
    ),
	CONSTRAINT "friend_transaction_check" CHECK(
      ("statements"."statementKind" != 'friend_transaction') OR 
      ("statements"."friend_id" IS NOT NULL)
    ),
	CONSTRAINT "outside_transaction_check" CHECK(
      ("statements"."statementKind" != 'outside_transaction') OR 
      ("statements"."account_id" IS NOT NULL AND "statements"."friend_id" IS NULL)
    ),
	CONSTRAINT "statement_taxable_amount_check" CHECK(
      ("statements"."taxable_amount" IS NULL) OR
      ("statements"."statementKind" = 'outside_transaction' AND
       "statements"."amount" > 0 AND
       "statements"."taxable_amount" > 0 AND
       "statements"."taxable_amount" <= "statements"."amount")
    )
);
--> statement-breakpoint
CREATE INDEX `statements_created_at_idx` ON `statements` ("created_at" desc);--> statement-breakpoint
CREATE INDEX `statements_user_created_id_idx` ON `statements` (`user_id`,"created_at" desc,`id`);--> statement-breakpoint
CREATE INDEX `statements_user_emi_idx` ON `statements` (`user_id`,(additional_attributes->>'emiId')) WHERE additional_attributes->>'emiId' IS NOT NULL;--> statement-breakpoint
CREATE INDEX `statements_user_recurring_idx` ON `statements` (`user_id`) WHERE additional_attributes->>'recurringPaymentId' IS NOT NULL;--> statement-breakpoint
CREATE INDEX `statements_user_salary_payment_idx` ON `statements` (`user_id`,(additional_attributes->>'salaryPaymentId')) WHERE additional_attributes->>'salaryPaymentId' IS NOT NULL;--> statement-breakpoint
CREATE INDEX `statements_account_created_idx` ON `statements` (`account_id`,`created_at`) WHERE account_id IS NOT NULL;--> statement-breakpoint
CREATE TABLE `stock_profiles` (
	`stock_ref` text PRIMARY KEY NOT NULL,
	`name` text,
	`industry` text,
	`market_cap_crore` numeric,
	`nse_symbol` text,
	`bse_code` text,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `write_versions` (
	`user_id` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `apikey` (
	`id` text PRIMARY KEY NOT NULL,
	`config_id` text DEFAULT 'default' NOT NULL,
	`name` text,
	`start` text,
	`reference_id` text NOT NULL,
	`prefix` text,
	`key` text NOT NULL,
	`refill_interval` integer,
	`refill_amount` integer,
	`last_refill_at` integer,
	`enabled` integer DEFAULT true,
	`rate_limit_enabled` integer DEFAULT true,
	`rate_limit_time_window` integer DEFAULT 86400000,
	`rate_limit_max` integer DEFAULT 10,
	`request_count` integer DEFAULT 0,
	`remaining` integer,
	`last_request` integer,
	`expires_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`permissions` text,
	`metadata` text
);
--> statement-breakpoint
CREATE INDEX `apikey_configId_idx` ON `apikey` (`config_id`);--> statement-breakpoint
CREATE INDEX `apikey_referenceId_idx` ON `apikey` (`reference_id`);--> statement-breakpoint
CREATE INDEX `apikey_key_idx` ON `apikey` (`key`);--> statement-breakpoint
CREATE TABLE `jwks` (
	`id` text PRIMARY KEY NOT NULL,
	`public_key` text NOT NULL,
	`private_key` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	`alg` text,
	`crv` text
);
--> statement-breakpoint
CREATE TABLE `oauth_access_token` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`client_id` text NOT NULL,
	`session_id` text,
	`user_id` text,
	`reference_id` text,
	`authorization_code_id` text,
	`resources` text,
	`requested_user_info_claims` text,
	`refresh_id` text,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`revoked` integer,
	`confirmation` text,
	`scopes` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`refresh_id`) REFERENCES `oauth_refresh_token`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_access_token_token_unique` ON `oauth_access_token` (`token`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_clientId_idx` ON `oauth_access_token` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_sessionId_idx` ON `oauth_access_token` (`session_id`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_userId_idx` ON `oauth_access_token` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_authorizationCodeId_idx` ON `oauth_access_token` (`authorization_code_id`);--> statement-breakpoint
CREATE INDEX `oauthAccessToken_refreshId_idx` ON `oauth_access_token` (`refresh_id`);--> statement-breakpoint
CREATE TABLE `oauth_client` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`client_secret` text,
	`client_discovery_id` text,
	`disabled` integer DEFAULT false,
	`skip_consent` integer,
	`enable_end_session` integer,
	`subject_type` text,
	`scopes` text,
	`client_credentials_scopes` text DEFAULT '[]',
	`user_id` text,
	`created_at` integer,
	`updated_at` integer,
	`name` text,
	`uri` text,
	`icon` text,
	`contacts` text,
	`tos` text,
	`policy` text,
	`software_id` text,
	`software_version` text,
	`software_statement` text,
	`redirect_uris` text NOT NULL,
	`post_logout_redirect_uris` text,
	`backchannel_logout_uri` text,
	`backchannel_logout_session_required` integer,
	`token_endpoint_auth_method` text,
	`application_type` text,
	`jwks` text,
	`jwks_uri` text,
	`grant_types` text,
	`response_types` text,
	`require_pkce` integer,
	`dpop_bound_access_tokens` integer DEFAULT false,
	`reference_id` text,
	`metadata` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_client_client_id_unique` ON `oauth_client` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauthClient_userId_idx` ON `oauth_client` (`user_id`);--> statement-breakpoint
CREATE TABLE `oauth_client_assertion` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `oauth_client_resource` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`metadata` text,
	`created_at` integer,
	FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resource_id`) REFERENCES `oauth_resource`(`identifier`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauthClientResource_clientId_resourceId_uidx` ON `oauth_client_resource` (`client_id`,`resource_id`);--> statement-breakpoint
CREATE INDEX `oauthClientResource_clientId_idx` ON `oauth_client_resource` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauthClientResource_resourceId_idx` ON `oauth_client_resource` (`resource_id`);--> statement-breakpoint
CREATE TABLE `oauth_consent` (
	`id` text PRIMARY KEY NOT NULL,
	`client_id` text NOT NULL,
	`user_id` text,
	`reference_id` text,
	`resources` text,
	`requested_user_info_claims` text,
	`scopes` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `oauthConsent_clientId_idx` ON `oauth_consent` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauthConsent_userId_idx` ON `oauth_consent` (`user_id`);--> statement-breakpoint
CREATE TABLE `oauth_refresh_token` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`client_id` text NOT NULL,
	`session_id` text,
	`user_id` text NOT NULL,
	`reference_id` text,
	`authorization_code_id` text,
	`resources` text,
	`requested_user_info_claims` text,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`revoked` integer,
	`rotated_at` integer,
	`rotation_replay_response` text,
	`rotation_replay_expires_at` integer,
	`auth_time` integer,
	`confirmation` text,
	`scopes` text NOT NULL,
	FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_refresh_token_token_unique` ON `oauth_refresh_token` (`token`);--> statement-breakpoint
CREATE INDEX `oauthRefreshToken_clientId_idx` ON `oauth_refresh_token` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauthRefreshToken_sessionId_idx` ON `oauth_refresh_token` (`session_id`);--> statement-breakpoint
CREATE INDEX `oauthRefreshToken_userId_idx` ON `oauth_refresh_token` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauthRefreshToken_authorizationCodeId_idx` ON `oauth_refresh_token` (`authorization_code_id`);--> statement-breakpoint
CREATE TABLE `oauth_resource` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`name` text NOT NULL,
	`access_token_ttl` integer,
	`refresh_token_ttl` integer,
	`signing_algorithm` text,
	`signing_key_id` text,
	`allowed_scopes` text,
	`custom_claims` text,
	`dpop_bound_access_tokens_required` integer DEFAULT false,
	`disabled` integer DEFAULT false,
	`created_at` integer,
	`updated_at` integer,
	`policy_version` integer DEFAULT 1,
	`metadata` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oauth_resource_identifier_unique` ON `oauth_resource` (`identifier`);--> statement-breakpoint
CREATE TABLE `passkey` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`public_key` text NOT NULL,
	`user_id` text NOT NULL,
	`credential_id` text NOT NULL,
	`counter` integer NOT NULL,
	`device_type` text NOT NULL,
	`backed_up` integer NOT NULL,
	`transports` text,
	`created_at` integer,
	`aaguid` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `passkey_userId_idx` ON `passkey` (`user_id`);--> statement-breakpoint
CREATE INDEX `passkey_credentialID_idx` ON `passkey` (`credential_id`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	`impersonated_by` text,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE TABLE `two_factor` (
	`id` text PRIMARY KEY NOT NULL,
	`secret` text NOT NULL,
	`backup_codes` text NOT NULL,
	`user_id` text NOT NULL,
	`verified` integer DEFAULT true,
	`failed_verification_count` integer DEFAULT 0,
	`locked_until` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `twoFactor_secret_idx` ON `two_factor` (`secret`);--> statement-breakpoint
CREATE INDEX `twoFactor_userId_idx` ON `two_factor` (`user_id`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`two_factor_enabled` integer DEFAULT false,
	`role` text,
	`banned` integer DEFAULT false,
	`ban_reason` text,
	`ban_expires` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);