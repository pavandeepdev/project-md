# Deploy guide

How we run the web app and the API on one Ubuntu server: nginx in front, PM2 keeping the Node processes alive, PostgreSQL behind them. Read [API_CONTRACT.md](../docs/API_CONTRACT.md) for the response format nginx has to keep.

Blocks that start with `# file:` or `// file:` are real files: copy them to that path. In December 2026 the nginx files were run with nginx 1.24, the version in Ubuntu 24.04, in front of the apps from the other guides.

Replace `example.com` everywhere.

## 1. How it fits together

```text
Browser ─┐                       ┌─ /api/   → 127.0.0.1:4000  NestJS (2 processes)
         ├─ HTTPS → nginx :443 ──┤
Mobile ──┘                       └─ /       → 127.0.0.1:3000  Next.js (1 process)
                                                    PostgreSQL on 127.0.0.1:5432
```

- **One domain for web and API.** Session cookies then work without CORS or cross-site cookie settings.
- **Only nginx is public.** Node and PostgreSQL listen on the loopback address.
- **nginx owns** TLS, compression, security headers and limits per IP. **The API owns** authentication, validation and limits per user.
- Next.js runs as one process because each process keeps its own page cache. With several, `revalidateTag` refreshes only one of them. Add a shared `cacheHandler` before raising the number.

## 2. Prepare the server (once)

1. Create a `deploy` user with an SSH key. In `/etc/ssh/sshd_config` set `PasswordAuthentication no` and `PermitRootLogin no`. Keep your current session open and test a second login before you close it.
2. Allow SSH before you enable the firewall, or you lock yourself out:

   ```bash
   sudo ufw allow OpenSSH
   sudo ufw allow 'Nginx Full'
   sudo ufw enable
   ```

3. Install the software. Node must be the same major version as in development.

   ```bash
   sudo apt install nginx certbot unattended-upgrades postgresql
   sudo npm install -g pm2 pnpm
   sudo mkdir -p /srv/app/releases /srv/app/shared
   sudo chown -R deploy:deploy /srv/app
   ```

4. Create the two database users from section 9 of [SECURITY.md](../docs/SECURITY.md). Then create `api.env` with all production values, and `migrate.env` with only the `DATABASE_URL` of `app_owner`, both in `/srv/app/shared`. Run `chmod 600` on them. Secrets live only here, never in git or in a release.
5. Run `pm2 startup` and the command it prints, so the apps start after a reboot. Install `pm2-logrotate`, or the logs fill the disk.

## 3. nginx

nginx reads every file in `conf.d` and `sites-enabled` into one configuration. Settings shared by all sites go in `conf.d`.

```nginx
# file: /etc/nginx/conf.d/00-shared.conf
server_tokens off;

# WebSocket upgrades. An empty value keeps connections to the apps open for reuse.
map $http_upgrade $connection_upgrade {
    default upgrade;
    ''      '';
}

# Limits per client IP. 10 MB holds about 160,000 addresses.
limit_req_zone $binary_remote_addr zone=api:10m  rate=20r/s;
limit_req_zone $binary_remote_addr zone=auth:10m rate=10r/m;
limit_req_status 429;

log_format json escape=json
    '{"time":"$time_iso8601","ip":"$remote_addr","method":"$request_method","path":"$uri",'
    '"status":$status,"bytes":$body_bytes_sent,"seconds":$request_time,'
    '"upstream_seconds":"$upstream_response_time","request_id":"$request_id"}';

upstream web {
    server 127.0.0.1:3000;
    keepalive 32;
}
upstream api {
    server 127.0.0.1:4000;
    keepalive 32;
}

gzip_vary on;
gzip_proxied any;
gzip_comp_level 5;
gzip_min_length 1024;
gzip_types text/css text/plain text/x-component application/javascript application/json application/manifest+json image/svg+xml;
```

The log stores `$uri` without the query string, because query strings can contain tokens and email addresses.

```nginx
# file: /etc/nginx/snippets/tls.conf
# Mozilla "intermediate" profile
ssl_protocols TLSv1.2 TLSv1.3;
ssl_ciphers ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305;
ssl_ecdh_curve X25519:prime256v1:secp384r1;
ssl_prefer_server_ciphers off;
ssl_session_cache shared:tls:10m;
ssl_session_timeout 1d;
ssl_session_tickets off;
```

```nginx
# file: /etc/nginx/snippets/security-headers.conf
# A location with its own add_header loses all headers from the server block. Include this file there again.
add_header Strict-Transport-Security "max-age=63072000" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'self'; base-uri 'self'; object-src 'none'" always;
```

- The `Content-Security-Policy` allows only our own domain. Add each outside service to its own rule. `'unsafe-inline'` is needed for prerendered pages; [SECURITY.md](../docs/SECURITY.md) shows the strict version for sensitive apps.
- Allow `geolocation=(self)` and similar if the product uses them.
- Add `includeSubDomains` to the first header only when every subdomain has HTTPS. Browsers remember it for two years.

```nginx
# file: /etc/nginx/snippets/proxy.conf
proxy_http_version 1.1;
proxy_set_header Host $host;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection $connection_upgrade;
proxy_set_header X-Request-Id $request_id;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-Host $host;
# Replaces what the client sent, so nobody can fake an IP address.
proxy_set_header X-Forwarded-For $remote_addr;
proxy_connect_timeout 5s;
proxy_read_timeout 60s;
```

```nginx
# file: /etc/nginx/sites-available/example.com
server {
    listen 80;
    listen [::]:80;
    server_name example.com www.example.com;

    location /.well-known/acme-challenge/ {
        root /var/www/html;
    }
    location / {
        return 301 https://example.com$request_uri;
    }
}

server {
    # From nginx 1.25.1 on, remove "http2" here and add the line "http2 on;".
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name www.example.com;
    ssl_certificate     /etc/letsencrypt/live/example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/example.com/privkey.pem;
    include snippets/tls.conf;
    return 301 https://example.com$request_uri;
}

server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name example.com;
    ssl_certificate     /etc/letsencrypt/live/example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/example.com/privkey.pem;
    include snippets/tls.conf;
    include snippets/security-headers.conf;
    include snippets/proxy.conf;

    access_log /var/log/nginx/example.com.log json;
    client_max_body_size 2m;

    # Password guessing. The app must also limit attempts per account.
    location ~ ^/api/v\d+/auth/(sign-in|token)$ {
        limit_req zone=auth burst=5 nodelay;
        error_page 429 = @api_busy;
        error_page 502 503 504 = @api_down;
        proxy_pass http://api;
    }

    location /api/ {
        limit_req zone=api burst=40 nodelay;
        error_page 429 = @api_busy;
        error_page 502 503 504 = @api_down;
        proxy_pass http://api;
    }

    # nginx's own errors must follow the API contract too, or clients cannot read them.
    location @api_busy {
        internal;
        default_type application/json;
        include snippets/security-headers.conf;
        add_header Retry-After 30 always;
        add_header X-Request-Id $request_id always;
        return 429 '{"success":false,"statusCode":429,"code":"TOO_MANY_REQUESTS","message":"Too many requests. Wait a moment and try again.","errors":[],"requestId":"$request_id"}';
    }
    location @api_down {
        internal;
        default_type application/json;
        include snippets/security-headers.conf;
        add_header X-Request-Id $request_id always;
        return 503 '{"success":false,"statusCode":503,"code":"SERVICE_UNAVAILABLE","message":"The service is restarting. Try again in a moment.","errors":[],"requestId":"$request_id"}';
    }

    # No buffering, so streamed pages reach the browser piece by piece.
    # Next.js already sends one-year cache headers for /_next/static.
    location / {
        proxy_buffering off;
        proxy_pass http://web;
    }

    # .env, .git and similar
    location ~ /\.(?!well-known/) {
        return 404;
    }
}
```

**First certificate.** The HTTPS servers cannot start without a certificate, so get it before enabling the site. Point DNS at the server first.

```bash
sudo certbot certonly --webroot -w /var/www/html -d example.com -d www.example.com \
  --deploy-hook "systemctl reload nginx"
sudo ln -s /etc/nginx/sites-available/example.com /etc/nginx/sites-enabled/
sudo rm /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
sudo certbot renew --dry-run
```

certbot remembers the folder and the reload hook, so renewal needs no further setup. Our site serves the same folder on port 80.

**Rules**

- Always run `sudo nginx -t` before a reload. Reload, never restart: a reload keeps open connections.
- Behind Cloudflare or a load balancer every visitor has the same `$remote_addr`, so the limits hit everyone together. Configure `set_real_ip_from` and `real_ip_header` first, and accept traffic only from that proxy.
- For Socket.IO add `location /socket.io/ { proxy_pass http://api; proxy_read_timeout 1h; }`. With several API processes it also needs sticky sessions or the WebSocket-only transport, plus the Redis adapter.
- For uploads through the API, raise `client_max_body_size` in that one location. Large files go straight to object storage instead.

## 4. Processes

```js
// file: /srv/app/shared/ecosystem.config.cjs
module.exports = {
  apps: [
    {
      name: "api",
      cwd: "/srv/app/current/api",
      script: "dist/main.js",
      node_args: "--env-file=/srv/app/shared/api.env",
      exec_mode: "cluster",
      instances: 2,
      max_memory_restart: "500M",
      kill_timeout: 10000, // time to finish open requests
      env: { NODE_ENV: "production", PORT: 4000 },
    },
    {
      name: "web",
      cwd: "/srv/app/current/web",
      script: "server.js",
      exec_mode: "cluster",
      instances: 1,
      max_memory_restart: "700M",
      kill_timeout: 10000,
      env: { NODE_ENV: "production", PORT: 3000, HOSTNAME: "127.0.0.1" },
    },
  ],
};
```

With more than one API process, anything kept in memory exists once per process: rate-limit counters, scheduled jobs, caches. Move them to Redis or PostgreSQL. Database connections are `processes × pool size`; keep the total well under PostgreSQL's `max_connections`.

## 5. Release

Build in CI, not on the server: a build can use all memory and slow the live site. CI must use the same operating system and processor type, because some packages contain compiled code.

```bash
# file: build-release.sh
#!/usr/bin/env bash
# Runs in CI. Expects ./api and ./web, writes release.tar.gz.
set -euo pipefail

(cd api && pnpm install --frozen-lockfile && pnpm lint && pnpm test:e2e)
(cd web && pnpm install --frozen-lockfile && pnpm lint && pnpm build)

rm -rf release && mkdir -p release/api release/web
cp -r api/dist api/package.json api/pnpm-lock.yaml api/pnpm-workspace.yaml release/api/
cp -r web/.next/standalone/. release/web/
# The standalone server does not include these two folders.
cp -r web/.next/static release/web/.next/static
cp -r web/public release/web/public
tar -czf release.tar.gz -C release .
```

```bash
# file: /srv/app/shared/deploy.sh
#!/usr/bin/env bash
# Usage: deploy.sh <release-name> <archive>
set -euo pipefail

root=/srv/app
release="$root/releases/$1"
previous=$([ -L "$root/current" ] && readlink -f "$root/current" || true) # empty on the first release

activate() {
  ln -sfn "$1" "$root/next"
  mv -T "$root/next" "$root/current" # replaces the link in one step
  pm2 startOrReload "$root/shared/ecosystem.config.cjs" --update-env
}

is_healthy() {
  for _ in $(seq 30); do
    if curl -fsS -o /dev/null -m 2 http://127.0.0.1:4000/ready &&
      curl -fsS -o /dev/null -m 5 http://127.0.0.1:3000/; then
      return 0
    fi
    sleep 1
  done
  return 1
}

mkdir "$release"
tar -xzf "$2" -C "$release"

cd "$release/api"
pnpm install --prod --frozen-lockfile
node --env-file="$root/shared/migrate.env" node_modules/typeorm/cli.js \
  migration:run -d dist/database/data-source.js

activate "$release"
if ! is_healthy; then
  echo "Release $1 is not healthy" >&2
  if [ -n "$previous" ]; then
    echo "Going back to $previous" >&2
    activate "$previous"
  fi
  exit 1
fi

pm2 save
# Keep the five newest releases.
cd "$root/releases"
ls -1t | tail -n +6 | xargs -r rm -rf --
echo "Release $1 is live"
```

```bash
scp release.tar.gz deploy@example.com:/tmp/
ssh deploy@example.com /srv/app/shared/deploy.sh "$(git rev-parse --short HEAD)" /tmp/release.tar.gz
```

Going back restores the code, not the database. That is why every migration must work with the previous version of the code.

## 6. Backups and monitoring

- Run `pg_dump -Fc` every night and copy the file to storage **outside this server**. Keep 30 days.
- Restore a backup into an empty database every month. A backup nobody has restored is not a backup.
- Check `https://example.com/` and an API route from outside every minute, and send alerts to a phone.
- Alert on: disk over 80%, memory over 90%, any 5xx rate above 1%, a certificate with less than 14 days left.
- To trace one user's error, search the nginx and API logs for the `requestId` they see.

## 7. Before you go live

- [ ] `sudo nginx -t` passes, and `curl -I http://example.com` answers 301 to HTTPS
- [ ] `sudo ss -ltnp` shows only ports 22, 80 and 443 on public addresses
- [ ] [SSL Labs](https://www.ssllabs.com/ssltest/) gives grade A
- [ ] `https://example.com/.env` answers 404
- [ ] Six quick wrong sign-ins lead to a 429 in the contract format
- [ ] The apps are back after `sudo reboot`
- [ ] A release that fails its health check goes back by itself
- [ ] A backup was restored successfully
- [ ] `api.env` and `migrate.env` are readable only by `deploy`
- [ ] The checklists in `SECURITY.md` are done
