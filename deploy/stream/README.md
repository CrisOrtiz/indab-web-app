# Stream server (real-time prices and seconds candles in Operar)

Cloud Functions cannot hold a socket open, so real-time prices for "Operar" come from a small
always-on server: a Google Compute Engine **e2-micro** VM (free tier, `us-east1`) with a static
IPv4 address (about USD 3.65/month) and egress at about USD 0.19/GB to South America
(estimate: USD 4-7/month in total). Cris chose it on 2026-12-28; it is open to everyone with Operar behind the `liveCandles` feature flag (Cris, 2026-12-29).

```
browser (Operar) --wss--> Caddy :443 (Let's Encrypt, a-b-c-d.sslip.io) --> node :8080 (127.0.0.1)
                                                                             |
                                    cTrader Open API (one socket per host) <-+-> Firestore (read only)
```

- Code: `functions/src/stream/` (same package and build as the Cloud Functions, never exported from
  `index.ts`, so `firebase deploy` doesn't ship it). Entry `functions/lib/stream/main.js`.
  - `hub.ts`: `CTraderHub`, one Open API connection per host (demo/live) signed in as INDAB's app,
    any number of accounts on it, reconnects with backoff and subscribes again. Also emits
    `ProtoOAExecutionEvent`s and sends any request, for the INDAB Bot (`functions/src/copier`).
  - `session.ts`: the browser protocol (auth, watch, history, ping; see the comment at its top).
  - `server.ts`: HTTP `/health` + WebSocket `/stream`, origin check (live site only), at most 300
    sockets and 4 per user, ping every 30 s.
  - `lookups.ts`: Firestore reads (role, Operar access, `config/features`, linked accounts, sealed
    token), cached one minute.
  - `access.ts`: the `liveCandles` flag (mode + testers) for people with Operar; the superadmin
    always (Cris, 2026-12-29: open to all with Operar). Also `liveFunding` (Fondeos in real time,
    default "Solo superadmin") for people with Fondeos.
  - `funding.ts`: `FundingDesk`, Fondeos in real time (Cris, 2026-12-29): one tracker per cTrader
    account on screen reads its positions' floating result about once a second
    (`ProtoOAGetPositionUnrealizedPnLReq`, at most 20 a second in all), the balance and positions
    again only after a change or every 30 s, and tells the browser when a position closed (the
    page then syncs the day). Read-only; the token is the Operar one when the account is linked
    there, else the Fondeos one (`brokerTokens/{uid}`, `accounts` scope), never refreshed here.
    The same desk follows the user's other Operar accounts (socket message `trades`, Operar token,
    `liveCandles` flag) for the "Volver al gráfico" list while Operar is off screen.
- Every socket must send a Firebase ID token and an App Check token first; both are verified with
  `firebase-admin`.
- Each user only gets the prices of their **own** linked account (cTrader licence, see project
  notes 2026-12-08): prices are keyed by account and never cross sessions.
- The cTrader token is read from `tradingTokens/{uid}` and opened with `BROKER_TOKEN_KEY`; the
  candles never refresh it (the `trade` function does; two refreshes at once break the refresh
  token). An expired token answers `NOT_LINKED` and the page keeps polling as before. Only the
  INDAB Bot renews a bot owner's token, 3 to 1 days before it runs out, a window the `trade`
  function (last day only) never renews in (`functions/src/copier/tokens.ts`).
- Seconds candles (5 s, 15 s, 30 s): cTrader has no bars under a minute, so the server builds them
  from `ProtoOAGetTickDataReq` (bid ticks, up to 120 minutes back) plus the prices heard live.
- Secrets come from Secret Manager (`CTRADER_CLIENT_ID`, `CTRADER_CLIENT_SECRET`,
  `BROKER_TOKEN_KEY`) through the VM's service account; nothing is written to disk.

## INDAB Bot on this server

The same process runs the INDAB Bot (`functions/src/copier/`), one bot per person: `server.ts`
watches `copiers` for bots in "Simulación" or "Real" and runs each one whose owner the `bot` flag
still lets in (`access.ts`, re-checked every 5 minutes), so the server writes nothing to Firestore
until someone turns a bot on at `/tools/bot`. For each bot, `ctrader.ts` (`HubCopier`) listens to
the owner's master account on the hub with the owner's own token and sends the copies' orders on
the same connection (accounts kept signed in after drops with `hub.keep`), and `run.ts` writes the
heartbeat `copiers/{uid}/copierState/status` every 30 s. If a heartbeat stops for 5 minutes while
that bot is on, the every-minute `priceAlertsCheck` function sends its owner one bell notification
and push. `/health` counts the bots running, starting and failed.

**Only if you turn the INDAB Bot on**, do these two steps first (once):

1. Let the server's account write (the bot keeps its links, log and heartbeat in Firestore; the
   candles only read). In Cloud Shell:

   ```bash
   gcloud projects add-iam-policy-binding indab-academy \
     --member=serviceAccount:indab-stream@indab-academy.iam.gserviceaccount.com \
     --role=roles/datastore.user
   ```

   Without it the log shows `copier needs roles/datastore.user` and the bot does nothing.

2. Delete the bot's log after 90 days: Firestore > Time-to-live (TTL) > Create policy, collection
   group `copierLog`, field `expireAt`.

## Files here

| File                                                       | What                                                                                  |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `setup.sh`                                                 | VM startup script (runs on every boot): swap, Node 24, Caddy, user, clone, build, run |
| `update.sh`                                                | pulls `main` every 15 min; rebuilds and restarts only when the server's code changed  |
| `indab-stream.service`                                     | systemd unit for `node lib/stream/main.js`                                            |
| `indab-stream-update.service`, `indab-stream-update.timer` | the 15-minute update                                                                  |
| `Caddyfile`                                                | TLS + proxy for `/stream` and `/health`                                               |

## Creating the VM (Cloud Shell, once)

Open Cloud Shell in the Google Cloud console (project `indab-academy`) and run:

```bash
gcloud config set project indab-academy
gcloud services enable compute.googleapis.com

# A service account that can only read Firestore and the three secrets.
gcloud iam service-accounts create indab-stream --display-name="INDAB stream server"
SA=indab-stream@indab-academy.iam.gserviceaccount.com
gcloud projects add-iam-policy-binding indab-academy \
  --member="serviceAccount:$SA" --role=roles/datastore.viewer
for s in CTRADER_CLIENT_ID CTRADER_CLIENT_SECRET BROKER_TOKEN_KEY; do
  gcloud secrets add-iam-policy-binding $s \
    --member="serviceAccount:$SA" --role=roles/secretmanager.secretAccessor
done

# Fixed address (this is the USD 3.65/month part).
gcloud compute addresses create indab-stream-ip --region=us-east1
IP=$(gcloud compute addresses describe indab-stream-ip --region=us-east1 --format='value(address)')

# The free-tier VM: e2-micro, 30 GB standard disk, us-east1.
gcloud compute instances create indab-stream \
  --zone=us-east1-b --machine-type=e2-micro \
  --image-family=debian-12 --image-project=debian-cloud \
  --boot-disk-size=30GB --boot-disk-type=pd-standard \
  --address="$IP" --tags=http-server,https-server \
  --service-account="$SA" --scopes=cloud-platform \
  --metadata=startup-script='curl -fsSL https://raw.githubusercontent.com/CrisOrtiz/indab-web-app/main/deploy/stream/setup.sh | bash'

gcloud compute firewall-rules create indab-stream-web \
  --allow=tcp:80,tcp:443 --target-tags=http-server,https-server 2>/dev/null || true

echo "Stream address: wss://${IP//./-}.sslip.io/stream"
```

The current VM (2026-12-29): `wss://35-185-61-146.sslip.io/stream` (zone us-east1-b).

After 5-10 minutes `https://<a-b-c-d>.sslip.io/health` answers `{"ok":true,...}`. Then the web
app needs that host in `environment.ts` (`streamUrl`) and in the CSP `connect-src` of
`firebase.json`.

## Running it

- Logs: VM > SSH in the console, then `sudo journalctl -u indab-stream -f` (setup:
  `sudo journalctl -u google-startup-scripts`).
- Update now instead of waiting: `sudo indab-stream-update`.
- Health: `curl https://<host>/health` (sockets open, cTrader connections up).
- Set a budget alert (Billing > Budgets) at USD 10; it warns, it doesn't stop spending.
- Locally: `npm run build:functions`, then in `functions/`
  `CTRADER_CLIENT_ID=... CTRADER_CLIENT_SECRET=... BROKER_TOKEN_KEY=... STREAM_EXTRA_ORIGINS=http://localhost:4200 node lib/stream/main.js`
  (needs Google credentials for Firestore).
