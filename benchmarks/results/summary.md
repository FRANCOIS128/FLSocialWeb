# Measured workloads

| Run | Requests | Mean ms | p50 | p95 | p99 | Req/s | Errors | DB ms/op | Cache hits | Node CPU | PG CPU | Redis CPU | Node MiB¹ |
|:----|---------:|--------:|----:|----:|----:|------:|-------:|---------:|-----------:|---------:|-------:|----------:|----------:|
| v1-feed | 406 | 147.98 | 139.96 | 215.53 | 276.53 | 26.86 | 0% | 133.443 | – | 13.8% | 534.5% | 0.4% | 106.7 |
| optimized-feed | 171 | 353.64 | 333.51 | 451.42 | 580.28 | 11.25 | 0% | 343.739 | – | 3.0% | 336.3% | 1.8% | 129.6 |
| indexed-feed | 6242 | 8.89 | 6.79 | 16.71 | 47.20 | 414.72 | 0% | 1.666 | – | 62.8% | 71.3% | 1.4% | 203.4 |
| warm-feed | 6806 | 8.06 | 6.41 | 16.54 | 33.37 | 453.55 | 0% | 0.000 | 100.00% | 32.4% | 0.2% | 4.7% | 146.8 |
| indexed-profile | 9760 | 5.86 | 4.01 | 15.13 | 34.13 | 650.39 | 0% | 0.142 | – | 52.0% | 25.1% | 1.0% | 142.0 |
| warm-profile | 10466 | 5.52 | 4.72 | 10.72 | 20.09 | 697.54 | 0% | 0.000 | 99.99% | 30.3% | 0.0% | 4.9% | 131.2 |
| indexed-following | 5430 | 10.41 | 8.45 | 21.10 | 42.19 | 358.51 | 0% | 1.394 | – | 66.0% | 51.2% | 0.6% | 199.1 |
| indexed-comments | 7005 | 8.10 | 6.91 | 14.99 | 28.26 | 466.60 | 0% | 0.235 | – | 71.7% | 19.6% | 0.5% | 197.0 |
| mixed | 4288 | 13.36 | 9.92 | 30.47 | 62.81 | 282.61 | 0% | 0.761 | 62.98% | 77.8% | 45.3% | 2.7% | 179.4 |
| create | 3611 | 16.39 | 13.39 | 34.95 | 47.98 | 237.18 | 0% | 0.410 | – | 57.8% | 28.5% | 2.1% | 175.3 |
| like | 4156 | 14.18 | 10.65 | 34.41 | 73.29 | 275.08 | 0% | 0.411 | – | 54.3% | 34.2% | 2.5% | 167.7 |

¹ Peak sampled resident memory. CPU is the arithmetic mean of periodic process and container samples. One saturated CPU core corresponds to 100% in Docker. DB ms/op sums PostgreSQL statement execution time and divides by measured operations, including one setup login in authenticated runs. A dash means there were no cache lookups or no instrumentation.

## First read and immediate repeat

| Resource | Pairs | First mean ms | Repeat mean ms | First misses | Repeat hits | Queries on repeats |
|:---------|------:|--------------:|---------------:|-------------:|------------:|-------------------:|
| Feed | 1 | 61.20 | 6.41 | 1 | 1 | 0 |
| Profiles | 50 | 11.45 | 5.35 | 50 | 50 | 0 |

These sequential Node fetch samples include parsing and use a fresh Redis instance with warm PostgreSQL buffers. The first feed pair also includes API startup effects. Compare k6 workloads for steady-state behaviour.
