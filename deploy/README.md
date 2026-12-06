# Self-hosted production

The app and its PostgreSQL database run on this laptop in Docker, behind the existing Cloudflare tunnel.

| What | Where |
| --- | --- |
| Site | https://expense-tracker.hardikja.in → tunnel → `127.0.0.1:3010` |
| Dashboards, logs and traces (the host's Perses) | https://grafana.hardikja.in → `127.0.0.1:3030` |
| Database | container `expense-tracker-db`, data in `~/.local/share/expense-tracker/postgres` |
| Deploy checkout | `~/deploy/expense-tracker` |
| Secrets and state | `~/.config/expense-tracker` |

The database has no published port. It sits on an internal Docker network that only the app joins, and the app reaches it as `db`. Its data is a bind mount on the internal disk, not a Docker volume, because Docker's own storage is on the USB SSD. The password is in `~/.config/expense-tracker/postgres-password`. To open a shell:

```bash
docker exec -it expense-tracker-db psql -U expense -d expense_tracker
```

Monitoring is not part of this stack. The laptop runs one observability stack for everything on it (`~/code/hostobs`: VictoriaMetrics, VictoriaLogs, VictoriaTraces and Perses). It collects the containers' logs and resource use from Docker, and the app sends its traces there over OTLP. In `prod.env`, `OTEL_EXPORTER_OTLP_ENDPOINT=http://172.17.0.1:4318` is the host's OTLP relay on the `docker0` address, which containers on any bridge network can reach.

## Deploys

`expense-tracker-deploy.timer` checks `master` every minute. When `web/` or `deploy/` changed, `deploy.sh` builds an image, boots it as a throwaway candidate, then swaps the app container and waits for it to report healthy. If any step fails, the running version stays up, and that commit is not retried until a newer one is pushed.

Deploys do not run database migrations. Apply them to prod before pushing code that needs them. `migrate.sh` applies the pending files from `web/drizzle` through `docker exec` and records them the way drizzle-kit does:

```bash
./deploy/migrate.sh
```

```bash
journalctl -u expense-tracker-deploy -f
sudo systemctl start expense-tracker-deploy
cat ~/.config/expense-tracker/deployed-sha
```

To roll back, set `APP_IMAGE` in `~/.config/expense-tracker/compose.env` to an older tag from `docker image ls expense-tracker`, then run:

```bash
cd ~/deploy/expense-tracker/deploy
ET_CONFIG_DIR=~/.config/expense-tracker ET_DATA_DIR=~/.local/share/expense-tracker docker compose --env-file ~/.config/expense-tracker/compose.env up -d --no-deps app
```

## Standby copy on Aiven

`expense-tracker-standby.timer` copies the database to the old Aiven database every night at 03:30, or at the next boot if the laptop was off then. `standby-sync.sh` restores in a single transaction, so a failed run leaves the previous copy in place. It leaves out the `pg_trgm` extension, which Aiven owns and will not let us drop. The connection string is in `~/.config/expense-tracker/standby.env`.

```bash
journalctl -u expense-tracker-standby
sudo systemctl start expense-tracker-standby
```

To fall back to Aiven, put the commented Aiven line in `prod.env` back as `DATABASE_URL`, then recreate the app with the rollback commands below.

## Changing settings

Runtime settings live in `~/.config/expense-tracker/prod.env`. Write values without quotes, because `docker run --env-file` keeps them. After an edit, run the rollback commands above with the same image to recreate the app. `NEXT_PUBLIC_*` values are built into the image, so they need a new build.

## Install on a new machine

```bash
git clone https://github.com/jainhardik120/expense-tracker.git ~/deploy/expense-tracker
sudo cp ~/deploy/expense-tracker/deploy/systemd/* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now expense-tracker-deploy.timer
sudo systemctl enable --now expense-tracker-standby.timer
```

`prod.env` and `postgres-password` must exist first.
