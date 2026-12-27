# Hosted sync

This folder holds a small sync server for Cloudflare. A family runs it in its own free Cloudflare account. No computer at home has to stay on.

The server stores the newest copy of every row. It cannot show the app. Each device keeps its own copy of the data and syncs.

## Set it up

You need a free Cloudflare account and Node.

```bash
cd cloud
npx wrangler login
npx wrangler d1 create hey-go-go          # prints a database id
# Paste the id into wrangler.toml, then:
npx wrangler secret put PASSWORD          # choose your own words
npx wrangler deploy                       # prints the address
```

On each device, open **Settings → Sync between devices**. Enter the address and the password. The app chooses "Keep a copy on this device and sync" for you.

## Limits

- A row above 1.9 MB does not sync. This affects only large scanned files. The file stays on the device that added it.
- The server holds your data as plain rows in your own Cloudflare account. The password protects the address. Cloudflare serves the address over `https`.
- The meal plan, the lists and the settings sync. The Claude API key never syncs.

## Test it on your own computer

```bash
PASSWORD="test words" node cloud/local.mjs 8790
```
