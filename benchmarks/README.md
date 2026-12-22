# FLsocial performance lab

This lab compares the original feed at [`fe02c46`](https://github.com/FRANCOIS128/FLSocialWeb/commit/fe02c46e47fb22d4570a9629670ac7e4b4685fca) with the upgraded Express API on one machine. [Measured workloads](results/summary.md) lists the k6 results, SQL time, cache ratios and sampled CPU and memory. All inputs are synthetic.

## Findings

The primary series used a single database from the first v1 read through the last v2 write. The harness checked all 50 IDs, authors and like counts before each feed run and verified comment counts in v2. The table shows anonymous HTTP reads. Each row represents four clients running for 15 seconds.

| Feed implementation | Requests | p95 ms | Requests/s | PostgreSQL ms per request |
|:--------------------|---------:|-------:|-----------:|--------------------------:|
| Original v1 | 406 | 215.53 | 26.86 | 133.443 |
| New query, before secondary indexes | 171 | 451.42 | 11.25 | 343.739 |
| New query, indexed | 6,242 | 16.71 | 414.72 | 1.666 |
| Indexed and warm in Redis | 6,806 | 16.54 | 453.55 | 0.000 |

### Why the first rewrite was slower

The [original primary query](results/v1-plan.txt) counted reactions for the whole table before limiting the feed. PostgreSQL reported 500,000 like index entries per loop, with two loops. Prisma then retrieved the individual liker IDs and authors in two other queries. The [statement totals](results/v1-feed-sql.tsv) show 101,500 liker rows returned across 406 requests. Anonymous reads needed none of these identities.

The [new feed query](../backend/src/social/feed.ts) limits the input to 51 posts, including a lookahead row for pagination. A SQL-only control counting just likes for 50 rows took 0.913 ms in one [pre-index plan](results/optimized-plan.txt). Adding comment counts exposed a different bottleneck. For each candidate PostgreSQL scanned 100,000 comments, discarded 99,900 and counted 100. That is 5.1 million row visits per page, even though there is only one application round trip.

After [migration 0003](../backend/prisma/migrations/0003_indexes/migration.sql), the [indexed plan](results/indexed-plan.txt) traversed the post time/ID index backwards and read 100 comment index entries per candidate with zero heap fetches. That plan took 2.184 ms compared with 542.233 ms before adding the indexes. A single EXPLAIN execution includes instrumentation and can include JIT compilation. Use the HTTP percentiles for latency and the plans to understand the work performed. A heavily updated database may require heap visibility checks even when this freshly vacuumed fixture did not.

### What Redis changed

The warm feed took almost the same time at p95 as the indexed feed. Its main benefit here was database load. The [uncached SQL sample](results/indexed-feed-sql.tsv) contains 6,242 feed queries for 6,242 requests. All 6,806 warm reads were hits. The [before](results/warm-feed-before.json) and [after](results/warm-feed-after.json) database counters stayed at 51. Average sampled PostgreSQL CPU fell from 71.3% to 0.2% of one core, while Redis used 4.7% of a core. The API still has to read Redis, parse the cached page, serialize it and transmit it to the client.

Profile p95 fell from 15.13 to 10.72 ms for repeated reads of one user, though the median increased from 4.01 to 4.72 ms. Across 50 different profiles each immediate second request hit Redis, with no database queries on those repeats. Keep the cache narrow. The evidence supports shielding hot public reads, and gives no reason to cache private feeds, arbitrary searches or long-tail pages. A profile write or new reaction invalidates cached data.

During the authenticated mixed run the API recorded 182 hits, 107 misses and 140 coalesced requests. Hits divided by hits plus misses gives 62.98%. The shared cache is only consulted for the public portion of the profile in this mix. The other reads still resolve personalized state against PostgreSQL. Across all 4,288 mixed operations p95 was 30.47 ms at 282.61 operations/s.

### Why there are three baselines

The initial [pre-upgrade run](results/pre-upgrade/v1-feed.json) captured the old implementation before development, with 519 requests at p95 156.90 ms. During the [first full replay](results/concurrent-build/summary.md), other work on the host coincided with v1 p95 of 578.38 ms. The main table uses the **entire second replay** after requesting a pause in competing builds. It does not combine the fastest result for each variant. Both complete series used the same fixture, workload and build fingerprints. The machine was shared throughout. This variance is a reason to report the trials alongside query plans, avoid extrapolating absolute latency to a deployment and retest under an isolated sustained load before setting a capacity target.

## Reproduce

Use a full Git checkout containing the original commit, Node 22.20, npm, pnpm 10.4.1, Bash, curl and a local Docker Engine or Docker Desktop. Run these commands from the repository root.

```bash
(cd backend && npm ci && npm run generate && npm run build)
./benchmarks/run.sh
```

The script needs port 59090 free on the host, and Docker container names `flbench-v1` and `flbench-redis`. It starts fresh PostgreSQL and Redis instances on automatically assigned loopback ports, generates a temporary local database password and signing key, and uses the k6 container. The legacy backend comes from a Git archive of selected source files and its frozen lockfile. The runner rejects remote Docker contexts and takes no API or database URL as input. Run it on a private development machine. The temporary API must accept connections from Docker's host gateway.

The run prints a unique output directory under `benchmarks/.local/`. Logs and the archived v1 source stay there. The script stops its API process and disposable containers on exit. An existing database is never reset. For fresh measurements, rerun the command with the same images and no competing load. To recalculate the checked-in summary from the raw exports:

```bash
node benchmarks/report.mjs benchmarks/results
```

## Data and measurement boundaries

1. [seed.sql](seed.sql) generates 10,000 users, 100,000 posts, and five distinct reactions per post. Post times are unique, so both versions see the same first 50 IDs despite different tie breakers. The original backend runs against the original schema. A [sequential preflight](results/baseline-preflight.json) records 100 successful local fetches after one warmup. Its timings include JSON parsing and are separate from k6.
2. Apply the additive social migration to those same rows. [social.sql](social.sql) inserts 100,000 follow edges, ten per user, and 100,000 comments concentrated on the newest 1,000 posts. Every post on the measured page has 100 comments. Measure before adding secondary indexes, then apply the index migration and repeat. Constraints, primary keys and the v1 indexes exist throughout. The harness executes migration SQL directly to pause between revisions. The application's migration tests cover Prisma deployment.
3. Restart the v2 process with Redis enabled and a fresh cache. [probe.mjs](probe.mjs) compares first and immediate repeat reads with identical responses. PostgreSQL buffers are already warm. The first feed sample includes startup effects. The profile probe visits 50 different keys in sequence. These observations describe Redis misses and hits, not disk cold starts.
4. [load.js](load.js) runs four virtual users for 15 seconds per case with no think time. Each client waits for a response before sending its next request. The feed and comments checks require 50 items. The warm-feed test repeatedly reads the same anonymous page, and warm-profile repeatedly reads the same user. The following feed uses an authenticated account and indexed queries. Write tests run last, after the read comparisons, so their extra rows cannot change the measured pages.
5. Each authenticated case logs in once, then shares that synthetic account across four clients. Likes alternate PUT and DELETE against a different target per client. The signed-in mixed loop includes two global reads, two following reads, one profile read, two comment pages, two like operations and one post creation. Small variations in the proportions arise from partial final loops. The single-account mix deliberately concentrates invalidations. It does not model a population of independent users.

The k6 `operation_ms` metric measures HTTP sending, waiting and receiving. It excludes JSON checks, setup login and connection establishment. Throughput uses the k6 operation counter rate. Bad statuses or failed response checks count as errors. [measure.sh](measure.sh) resets only the statistics of the dedicated database before each case and captures normalized PostgreSQL statements, including setup login in authenticated cases. Summed database time per request can differ from wall-clock latency because it excludes network and client overhead and SQL statements can overlap.

The raw [results](results/) include k6 JSON summaries with the temporary login header removed, SQL timings in TSV, v2 counters before and after each case, timestamps, Node CPU and resident memory in KiB, Docker CPU and memory, and [environment details](results/environment.json). Cache hit rate is hits divided by hits plus misses. Coalesced requests are separate. Periodic resource samples are coarse and can miss spikes. Docker resource figures count each busy core as 100%.

## Interpretation limits

These are short, closed-loop local trials. The API, containers and load generator share hardware. A higher request rate in this test does not establish maximum sustainable throughput or a production SLA. The first comparison also changes Express, Prisma, logging, serialization and response fields. The revised feed returns more information, including comment counts. The strongest evidence for a specific change comes from adjacent v2 runs and the [query plans](plans.sql). The SQL-only control removes comment counting and uses 50 rows to isolate the cost of the original like aggregation.
