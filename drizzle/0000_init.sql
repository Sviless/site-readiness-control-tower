CREATE TABLE "decisions" (
	"workspace_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"rationale" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decisions_workspace_id_number_pk" PRIMARY KEY("workspace_id","number")
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"workspace_id" uuid NOT NULL,
	"id" text NOT NULL,
	"position" integer NOT NULL,
	"site_id" text NOT NULL,
	"name" text NOT NULL,
	"owner" text NOT NULL,
	"stage" text NOT NULL,
	"priority" integer NOT NULL,
	"racks" integer NOT NULL,
	"idle_racks" integer NOT NULL,
	"min_racks" integer NOT NULL,
	"kw_per_rack" double precision NOT NULL,
	"liquid_share" double precision NOT NULL,
	"ports_per_rack" integer NOT NULL,
	"single_cluster" boolean NOT NULL,
	"need_by_day" integer NOT NULL,
	CONSTRAINT "projects_workspace_id_id_pk" PRIMARY KEY("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "sites" (
	"workspace_id" uuid NOT NULL,
	"id" text NOT NULL,
	"position" integer NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"campus" text NOT NULL,
	"is_open" boolean NOT NULL,
	"max_kw_per_rack" double precision NOT NULL,
	"power_kw" double precision NOT NULL,
	"liquid_kw" double precision NOT NULL,
	"air_kw" double precision NOT NULL,
	"rack_positions" integer NOT NULL,
	"network_ports" integer NOT NULL,
	CONSTRAINT "sites_workspace_id_id_pk" PRIMARY KEY("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"workspace_id" uuid NOT NULL,
	"id" text NOT NULL,
	"position" integer NOT NULL,
	"site_id" text NOT NULL,
	"name" text NOT NULL,
	"workstream" text NOT NULL,
	"owner" text NOT NULL,
	"low_days" integer NOT NULL,
	"likely_days" integer NOT NULL,
	"high_days" integer NOT NULL,
	"predecessors" text[] NOT NULL,
	"planned_finish_day" integer NOT NULL,
	"reported_status" text NOT NULL,
	"actual_start_day" integer,
	"actual_finish_day" integer,
	"gate" integer,
	"kind" text NOT NULL,
	"project_id" text,
	"racks" integer,
	CONSTRAINT "tasks_workspace_id_id_pk" PRIMARY KEY("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY NOT NULL,
	"start_date" date NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"live_policy" text NOT NULL,
	"reserve_share" double precision NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspaces_created_idx" ON "workspaces" USING btree ("created_at");