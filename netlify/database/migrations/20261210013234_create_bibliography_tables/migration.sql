CREATE TABLE "objects" (
	"id" serial PRIMARY KEY,
	"slug" text NOT NULL UNIQUE,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"naif_id" integer UNIQUE,
	"parent_slug" text,
	CONSTRAINT "objects_slug_format" CHECK ("slug" ~ '^[a-z0-9-]+$')
);
--> statement-breakpoint
CREATE TABLE "paper_objects" (
	"paper_id" integer,
	"object_id" integer,
	"relevance" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "paper_objects_pkey" PRIMARY KEY("paper_id","object_id")
);
--> statement-breakpoint
CREATE TABLE "papers" (
	"id" serial PRIMARY KEY,
	"doi" text NOT NULL UNIQUE,
	"title" text NOT NULL,
	"authors" text[] NOT NULL,
	"year" integer,
	"container_title" text,
	"volume" text,
	"issue" text,
	"pages" text,
	"publisher" text,
	"work_type" text,
	"metadata_source" text NOT NULL,
	"retrieved_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "papers_doi_lowercase" CHECK ("doi" = lower("doi"))
);
--> statement-breakpoint
ALTER TABLE "paper_objects" ADD CONSTRAINT "paper_objects_paper_id_papers_id_fkey" FOREIGN KEY ("paper_id") REFERENCES "papers"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "paper_objects" ADD CONSTRAINT "paper_objects_object_id_objects_id_fkey" FOREIGN KEY ("object_id") REFERENCES "objects"("id") ON DELETE CASCADE;