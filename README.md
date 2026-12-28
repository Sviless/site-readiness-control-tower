# Site Readiness Control Tower

[![checks](https://github.com/Sviless/site-readiness-control-tower/actions/workflows/checks.yml/badge.svg)](https://github.com/Sviless/site-readiness-control-tower/actions/workflows/checks.yml)

**An unplanned project needs space. Where does it fit?**

Sites are planned for one set of projects, then another one lands or an existing one grows. This app finds room in sites that are already busy, shows which running projects are affected, forecasts when the racks can go live, and compares that with waiting for new equipment.

**[Open the live demo](https://site-readiness-control-tower.vercel.app)**. No sign-up: you get a private copy to experiment with.

All sites, projects and dates are fictional.

![A new project checked against four sites, and why only 5 of its 16 racks fit today](docs/request.jpg)

![Two ways to make it fit, with dates, affected projects and approvals](docs/options.jpg)

## What it does

- **Capacity request:** enter a new project or change an existing one. The app checks every site for power, liquid cooling, air cooling, rack positions, network ports and rack density, then compares ways to make it fit.
- **Making room first:** reclaim idle racks, consolidate older projects, then move them to a lower-density area. If that isn't enough, pause lower-priority plans, add only what is missing, or use another site.
- **Continuity:** active projects keep every rack they use. Each option lists who is affected, for how long, and whose approval it needs. Every site keeps a safety reserve of power and cooling.
- **Your rules and numbers:** the built-in planning numbers are only starting values. Set what matters most, who approves moves, the confidence and reserve you need, which steps are allowed, every duration, and equipment sizes. One project can have its own estimate. Site limits and project details are editable too. Each decision records the numbers that differed from the starting values.
- **Overview, Schedule and Decisions:** the chance of each delivery being on time, tasks that report green while the forecast says late, and a log of what was approved, why, and how many racks went into existing capacity.
- **Cost is optional:** organizations count cost, savings and cost avoidance differently, so the app has no built-in prices and never ranks by cost. The approver can add a note with their own figure.

## How the numbers work

- **Capacity:** usable capacity after redundancy, minus the safety reserve. Rack heat is split between liquid and air.
- **Making room:** least disruptive steps first and lowest-priority projects first. Steps that turn out not to be needed are dropped.
- **Dates:** 1,500 Monte Carlo simulations with low, likely and high durations. Finished work keeps its real dates. Results are repeatable, and options are compared on the same random draws.
- **Suggestion:** most racks on time, most racks in existing capacity, or fewest projects affected. You choose which comes first, and the others break ties. A person always approves.
- **Limits:** tasks vary independently, days are calendar days, and the starting values are illustrative. A training cluster can't be split between sites. Consolidation goes straight to a project's minimum size.

## Built with

TypeScript, Next.js, React, Tailwind CSS, PostgreSQL, Drizzle ORM, Zod and Vitest. The calculation engine in `src/engine` has no framework code. It runs in the browser for instant feedback, and again on the server when a decision is approved, inside a transaction.

Tests check that no option overloads a site, touches racks an active project uses, or shrinks an older project below its minimum.

## Run it

Needs Node.js 22 or later. No database setup: without `DATABASE_URL` it uses PGlite, a PostgreSQL that runs inside Node.

```bash
npm install
npm run dev
```

Checks: `npm test`, `npm run typecheck`, `npm run lint`.

## Deploy

On Vercel, set `DATABASE_URL` to a PostgreSQL connection string and import the repository. Each deployment creates or updates the tables first. On another Next.js host, run `npm run db:migrate` before you start the app. Each visitor gets a separate copy of the sample program, deleted after 30 days.

## License

[MIT](LICENSE)
