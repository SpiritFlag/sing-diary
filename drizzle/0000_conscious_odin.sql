CREATE TYPE "public"."brand" AS ENUM('TJ', 'KY');--> statement-breakpoint
CREATE TYPE "public"."song_support" AS ENUM('unknown', 'available', 'unsupported');--> statement-breakpoint
CREATE TABLE "entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"visit_id" uuid NOT NULL,
	"song_id" uuid NOT NULL,
	"brand" "brand" NOT NULL,
	"position" integer NOT NULL,
	"score" numeric(6, 3),
	"revision" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entries_visit_song_unique" UNIQUE("visit_id","song_id"),
	CONSTRAINT "entries_visit_position_unique" UNIQUE("visit_id","position"),
	CONSTRAINT "entries_position_check" CHECK ("entries"."position" > 0),
	CONSTRAINT "entries_revision_check" CHECK ("entries"."revision" >= 0),
	CONSTRAINT "entries_score_range_check" CHECK ("entries"."score" is null or ("entries"."score" >= 0 and "entries"."score" <= 100)),
	CONSTRAINT "entries_tj_precision_check" CHECK ("entries"."brand" <> 'TJ' or "entries"."score" is null or "entries"."score" = trunc("entries"."score"))
);
--> statement-breakpoint
CREATE TABLE "song_variants" (
	"song_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"brand" "brand" NOT NULL,
	"title" text,
	"number" text,
	"support" "song_support" DEFAULT 'unknown' NOT NULL,
	CONSTRAINT "song_variants_song_id_brand_pk" PRIMARY KEY("song_id","brand"),
	CONSTRAINT "variants_number_check" CHECK ("song_variants"."number" is null or ("song_variants"."number" ~ '^[1-9][0-9]{0,7}$' and "song_variants"."support" = 'available'))
);
--> statement-breakpoint
CREATE TABLE "songs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"display_title" text,
	"artist" text,
	"memo" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "songs_owner_id_unique" UNIQUE("owner_id","id")
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"visit_date" date NOT NULL,
	"place" text DEFAULT '' NOT NULL,
	"default_brand" "brand" NOT NULL,
	"last_position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "visits_owner_date_unique" UNIQUE("owner_id","visit_date"),
	CONSTRAINT "visits_owner_id_unique" UNIQUE("owner_id","id"),
	CONSTRAINT "visits_position_check" CHECK ("visits"."last_position" >= 0)
);
--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_owner_visit_fk" FOREIGN KEY ("owner_id","visit_id") REFERENCES "public"."visits"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entries" ADD CONSTRAINT "entries_owner_song_fk" FOREIGN KEY ("owner_id","song_id") REFERENCES "public"."songs"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "song_variants" ADD CONSTRAINT "variants_owner_song_fk" FOREIGN KEY ("owner_id","song_id") REFERENCES "public"."songs"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entries_song_history_idx" ON "entries" USING btree ("owner_id","song_id","brand","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "variants_owner_brand_number_unique" ON "song_variants" USING btree ("owner_id","brand","number") WHERE "song_variants"."number" is not null;--> statement-breakpoint
CREATE INDEX "visits_owner_date_idx" ON "visits" USING btree ("owner_id","visit_date" DESC NULLS LAST,"id" DESC NULLS LAST);