# Docker Self-Hosting With SQLite

From this fork's checkout:

```sh
docker compose up -d --build --wait
```

The app listens on `http://127.0.0.1:3000`. Set `CANVIX_PORT` to choose a
different host port. The container applies SQLite migrations and seeds
templates on boot. The `canvix-data` volume keeps `/app/data/canvix.db`
across container replacement. Use `/api/health?v=2` to verify startup.

For a prebuilt image of this fork, set its tag explicitly:

```sh
CANVIX_IMAGE=your-registry/canvix:sqlite docker compose -f docker-compose.prebuilt.yml up -d --wait
```

Use [upstream's Docker instructions](https://github.com/mir-ashiq/canvix/blob/main/docs/DOCKER.md)
for upstream PostgreSQL images and volumes. Import that database via a
separate migration before converting an existing installation.

Keep the loopback bind with a local HTTPS proxy or Tailscale Serve. Back
up the live file with SQLite's backup API or stop the service before
copying its data directory. Keep Docker volumes on the Linux VM filesystem.

For custom Turso deployments, migrate the Turso primary and set
`CANVIX_RUN_MIGRATIONS=0`. See [database configuration](../RUST_GPUI_NOTES.md).
