CREATE TABLE "attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"statement_id" uuid,
	"sms_notification_id" uuid,
	"object_key" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size" integer NOT NULL,
	"sha256" text NOT NULL,
	"reading" jsonb,
	"text" text,
	"created_at" timestamp NOT NULL,
	CONSTRAINT "attachments_target_check" CHECK (num_nonnulls("attachments"."statement_id", "attachments"."sms_notification_id") >= 1)
);
--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_statement_id_statements_id_fk" FOREIGN KEY ("statement_id") REFERENCES "public"."statements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_sms_notification_id_sms_notifications_id_fk" FOREIGN KEY ("sms_notification_id") REFERENCES "public"."sms_notifications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attachments_statement_idx" ON "attachments" USING btree ("statement_id");--> statement-breakpoint
CREATE INDEX "attachments_sms_idx" ON "attachments" USING btree ("sms_notification_id");--> statement-breakpoint
CREATE UNIQUE INDEX "attachments_user_sha_idx" ON "attachments" USING btree ("user_id","sha256");