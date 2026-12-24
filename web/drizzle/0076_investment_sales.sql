ALTER TABLE "investments" ADD COLUMN "sold_from_id" uuid;--> statement-breakpoint
ALTER TABLE "investments" ADD CONSTRAINT "investments_sold_from_id_investments_id_fk" FOREIGN KEY ("sold_from_id") REFERENCES "public"."investments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "investments_sold_from_idx" ON "investments" USING btree ("sold_from_id");