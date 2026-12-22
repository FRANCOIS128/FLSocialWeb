# Measured workloads

| Run | Requests | Mean ms | p50 | p95 | p99 | Req/s | Errors | DB ms/op | Cache hits | Node CPU | PG CPU | Redis CPU | Node MiB¹ |
|:----|---------:|--------:|----:|----:|----:|------:|-------:|---------:|-----------:|---------:|-------:|----------:|----------:|
| v1-feed | 197 | 310.97 | 267.18 | 578.38 | 665.39 | 12.74 | 0% | 273.594 | – | 6.0% | 522.3% | 0.8% | 80.5 |
| optimized-feed | 129 | 469.70 | 432.57 | 733.10 | 933.82 | 8.43 | 0% | 455.834 | – | 1.6% | 329.6% | 0.9% | 96.5 |
| indexed-feed | 8005 | 6.94 | 5.90 | 13.07 | 23.25 | 533.43 | 0% | 1.393 | – | 63.4% | 101.7% | 0.5% | 195.1 |
| warm-feed | 11309 | 4.83 | 4.15 | 9.34 | 14.97 | 753.85 | 0% | 0.000 | 100.00% | 41.2% | 0.0% | 6.2% | 177.9 |
| indexed-profile | 11777 | 4.83 | 3.65 | 11.16 | 20.16 | 784.56 | 0% | 0.160 | – | 46.1% | 32.0% | 0.6% | 139.7 |
| warm-profile | 17224 | 3.34 | 2.79 | 6.77 | 11.47 | 1146.60 | 0% | 0.000 | 99.99% | 37.4% | 0.0% | 6.5% | 177.8 |
| indexed-following | 4550 | 12.45 | 10.13 | 25.97 | 48.92 | 299.14 | 0% | 1.630 | – | 63.4% | 60.5% | 1.2% | 160.0 |
| indexed-comments | 5630 | 10.07 | 7.64 | 23.81 | 44.14 | 375.39 | 0% | 0.285 | – | 64.9% | 22.1% | 0.7% | 147.5 |
| mixed | 6358 | 9.06 | 7.58 | 17.97 | 25.97 | 419.73 | 0% | 0.479 | 62.29% | 85.6% | 36.0% | 1.6% | 206.1 |
| create | 5732 | 10.28 | 9.57 | 15.74 | 21.42 | 379.61 | 0% | 0.280 | – | 75.6% | 34.3% | 2.5% | 203.8 |
| like | 6370 | 9.25 | 8.13 | 16.91 | 27.56 | 421.52 | 0% | 0.279 | – | 76.0% | 32.3% | 2.6% | 170.4 |

¹ Peak sampled resident memory. CPU is the arithmetic mean of periodic process and container samples. One saturated CPU core corresponds to 100% in Docker. DB ms/op sums PostgreSQL statement execution time and divides by measured operations, including one setup login in authenticated runs. A dash means there were no cache lookups or no instrumentation.

## First read and immediate repeat

| Resource | Pairs | First mean ms | Repeat mean ms | First misses | Repeat hits | Queries on repeats |
|:---------|------:|--------------:|---------------:|-------------:|------------:|-------------------:|
| Feed | 1 | 93.21 | 14.50 | 1 | 1 | 0 |
| Profiles | 50 | 15.63 | 6.76 | 50 | 50 | 0 |

These sequential Node fetch samples include parsing and use a fresh Redis instance with warm PostgreSQL buffers. The first feed pair also includes API startup effects. Compare k6 workloads for steady-state behaviour.
