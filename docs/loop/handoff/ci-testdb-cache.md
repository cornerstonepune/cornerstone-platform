# CI's test database cache never hit (29 Dec 2026)

- The jobs restored under one key and saved under another: `hashFiles` ran again after the engine had written `__pycache__`, so
  every pull request and every merge built the test database from nothing (5 to 6 minutes, four jobs a run). Seen in the logs of runs
  52573100202, 52572664652 and 52564226748: the same restore key each time, four different saved keys.
- Now the save uses the restore's own key (`cache-primary-key`), and `loop-tests` uses the same cache. A change to a migration or the
  seed still builds from every migration in order; the nightly never uses the cache.
- Check: on the first pull request after main has saved it, the log says "cache hit: the test database in N s".
