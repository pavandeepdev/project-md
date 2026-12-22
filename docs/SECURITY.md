# Security guide

Security rules for the web app, mobile app, API and server. Copy this file into every project and import it in `CLAUDE.md` with `@SECURITY.md`.

The other guides already contain secure code. This file adds the rules that cross those borders, the missing pieces, and the checks before a release. Blocks that start with `# file:` or `// file:` are real files.

## 1. Rules without exceptions

1. **The API decides.** Hidden buttons, disabled fields and route guards in web or mobile are for comfort. Every API request checks who the user is and what they may touch.
2. **Closed by default.** Every route needs sign-in unless it is marked `@Public()`. Each `@Public()` needs a reason in the pull request.
3. **Every query on user data filters by owner or tenant**, in the `WHERE` clause and not in code after loading.
4. **All input is validated by a Zod schema**: body, query, path, headers, webhooks, queue jobs and files.
5. **No secret in git, in a client app, in a log or in a chat.** A secret that was exposed is replaced, not just deleted.
6. **No home-made cryptography, sessions or password hashing.** Use `@nestjs/authentication`.
7. **Errors tell the user nothing about the inside.** Details go to the log with the `requestId`.

## 2. What protects against what

Categories are from the [OWASP Top 10:2025](https://owasp.org/Top10/2025/0x00_2025-Introduction/).

| Risk | Our protection | Where |
| --- | --- | --- |
| A01 Broken access control | Global sign-in guard, owner filter in repositories, 404 for other people's data | `BACKEND.md` 6 and 7 |
| A02 Security misconfiguration | Environment checked at start, one nginx file for headers, API docs off in production | `BACKEND.md` 3, `DEPLOY.md` 3 |
| A03 Software supply chain failures | Lockfile, install scripts blocked, waiting time for new versions, audit in CI | Section 7 |
| A04 Cryptographic failures | TLS 1.2 and up, HSTS, hashed passwords and tokens | `DEPLOY.md` 3, `BACKEND.md` 7 |
| A05 Injection | Parameters in TypeORM, Zod, React escaping, Content Security Policy | Sections 4 and 5 |
| A06 Insecure design | Threat questions before each feature | Section 3 |
| A07 Authentication failures | HttpOnly cookies, rotating tokens, limits on sign-in | `API_CONTRACT.md` 4, section 6 |
| A08 Software or data integrity failures | Signed webhooks, pinned CI actions, signed app updates | Sections 4, 7 and 10 |
| A09 Security logging and alerting failures | Security events logged, alerts to a phone | Section 11 |
| A10 Mishandling of exceptional conditions | One error filter, transactions, no half-finished writes | `BACKEND.md` 4 and 5 |

## 3. Before building a feature

Answer these in the ticket. Five minutes here is cheaper than any fix later.

- What data does it touch, and who may read or change it?
- What happens when a signed-in user changes an ID in the request?
- What happens when it is called 10,000 times, twice at once, or with a negative amount?
- Does it send email, cost money or call another service? What limits it?
- What personal data does it store, for how long, and how is it deleted?

## 4. API

**Access control**

- Take the user's ID from `@CurrentUser('id')`. Never from the body, query or a header.
- List the fields a client may change in a `z.strictObject`. Then nobody can set `role`, `ownerId` or `price`.
- For roles use `@nestjs/authorization`, with roles loaded from the database on each request.
- Admin routes sit under their own path, need two-factor sign-in, and log every action.

**Injection**

- TypeORM's repository methods and `:parameters` are safe. Text joined into a query is not:

  ```ts
  // Never: the user's text becomes SQL.
  repository.query(`SELECT * FROM projects WHERE name = '${name}'`);
  // Right: the driver sends the value separately.
  repository.query('SELECT * FROM projects WHERE name = $1', [name]);
  ```

- Parameters cannot carry column names or sort directions. Take those from a `z.enum`, as `listProjectsSchema` does.
- Never pass user input to `exec`, `eval`, `new Function` or a file path. Use `execFile` with an argument list.

**Requests to addresses that users supply** (webhooks, link previews, image import)

- An attacker enters `http://169.254.169.254` or `http://localhost:5432` to reach internal systems. Allow only known hosts where possible.
- If any host must be allowed: HTTPS only, no redirects, a timeout, a size limit, and refuse private and loopback addresses **at the moment of connecting**. A check of the name beforehand can be bypassed by changing DNS.

**Webhooks we receive**

- Check the signature on the raw body with the provider's library, before parsing. Refuse messages older than five minutes. Store the event ID, so a repeated message does nothing.

**File uploads**

- Limit size and type, and check the content's first bytes rather than the name or `Content-Type`.
- Create the stored name on the server. Serve files from a separate domain or with `Content-Disposition: attachment`. An SVG or HTML file on our own domain can run scripts as the user.
- Buckets are private. Downloads use signed links that expire within minutes.

**Exports**: start a CSV cell with `'` when it begins with `=`, `+`, `-` or `@`. Otherwise spreadsheet programs run it as a formula.

## 5. Web

- React escapes text. The ways around it are forbidden: `dangerouslySetInnerHTML`, `innerHTML`, and links from users that start with `javascript:`. If users write rich text, clean it on the server with an allow-list library.
- Check user links with `z.url({ protocol: /^https?$/ })`.
- After sign-in, redirect only to paths on our own site. `//evil.example` also starts with a slash:

```ts
// file: src/lib/safe-next-path.ts
/** Returns a path on this site, whatever is in `?next=`. */
export function safeNextPath(next: string | null, fallback = "/"): string {
  if (!next) return fallback;
  try {
    const url = new URL(next, "https://internal.invalid");
    return url.origin === "https://internal.invalid" ? url.pathname + url.search + url.hash : fallback;
  } catch {
    return fallback;
  }
}
```

- Modules that read secrets start with `import "server-only"`. The build then fails if they reach the browser.
- Server Actions and Route Handlers are public endpoints. Check the user and the input in each one, or call the API instead.
- Every third-party script can read the whole page. Add one only when it is needed, and never on sign-in or payment pages.

**Content Security Policy**

`DEPLOY.md` sets a policy in nginx that blocks scripts, connections and forms to other sites. Add each outside service you use to its own rule, for example an image host to `img-src`.

That policy still allows inline scripts, because prerendered pages cannot carry a per-request nonce. For banking, health or admin apps, switch to the strict version. It costs speed, because every page is then rendered per request:

1. In `next.config.ts` remove `cacheComponents` and `partialPrefetching`.
2. Add `await connection()` from `next/server` to the root layout and make the layout `async`.
3. Add this file. Browsers enforce it together with the nginx policy.

```ts
// file: src/proxy.ts
import { type NextRequest, NextResponse } from "next/server";

export function proxy(request: NextRequest) {
  const nonce = btoa(crypto.randomUUID());
  const devOnly = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  const policy = `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${devOnly}; object-src 'none'; base-uri 'self'`;

  const headers = new Headers(request.headers);
  headers.set("Content-Security-Policy", policy); // Next.js reads the nonce from here
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = { matcher: "/((?!api|_next/static|_next/image|favicon.ico).*)" };
```

## 6. Accounts

- Passwords have at least 12 characters and no composition rules. Refuse passwords from known leaks with the [Pwned Passwords](https://haveibeenpwned.com/API/v3#PwnedPasswords) range API, which receives only the first five characters of a hash.
- Offer passkeys or two-factor codes to everyone, and require them for admins.
- Our limit counts sign-in attempts per account **and** IP address. An attacker with many addresses gets around it, so alert on many failures for one account. Do not lock accounts: that lets anyone lock out a user.
- Reset links work once, expire within an hour, and never reveal whether an address has an account.
- Changing the password or email needs the current password, ends all other sessions and sends a message to the old address.
- Users can see their devices and sign out of all of them.

## 7. Dependencies

Most attacks through packages are found within days. Waiting is the cheapest protection. Add this to `pnpm-workspace.yaml`, next to the existing `allowBuilds`:

```yaml
minimumReleaseAge: 4320 # minutes: use a version only after 3 days
trustPolicy: no-downgrade # refuse a version published with weaker proof than earlier ones
```

- `pnpm` runs no install scripts except those in `allowBuilds`. Read a package's script before allowing it.
- When `trustPolicy` stops an install, look at the package first. If the version is genuine, list that exact version under `trustPolicyExclude`.
- For an urgent security fix, exempt one version with `minimumReleaseAgeExclude`.
- Commit the lockfile. CI installs with `--frozen-lockfile`.
- Check the exact name before adding a package. Attackers register misspelled names, and names that AI tools invent.

```yaml
# file: .github/workflows/security.yml
name: security
on:
  pull_request:
  push:
    branches: [main]
  schedule:
    - cron: "0 5 * * *" # new vulnerabilities appear without a commit

permissions:
  contents: read

jobs:
  secrets:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          fetch-depth: 0 # the whole history
          persist-credentials: false
      - name: Look for secrets
        run: |
          curl -fsSLo gitleaks.tar.gz https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz
          echo "551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb  gitleaks.tar.gz" | sha256sum --check
          tar -xzf gitleaks.tar.gz gitleaks
          ./gitleaks git --redact --no-banner .

  dependencies:
    runs-on: ubuntu-latest
    strategy:
      fail-fast: false
      matrix:
        app: [api, web, mobile] # the folders that hold a package.json
    defaults:
      run:
        working-directory: ${{ matrix.app }}
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115 # v6.1.1
        with:
          package_json_file: ${{ matrix.app }}/package.json
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 24
      - run: pnpm audit --prod --audit-level=high
```

The actions are pinned to a commit, because a version tag can be moved to different code. In each `package.json`, `packageManager` names the exact `pnpm` version.

Fix deadlines: critical within 24 hours, high within 7 days, the rest with normal updates.

## 8. Secrets

| Where | How |
| --- | --- |
| Development | `.env`, ignored by git. `.env.example` lists the names without values. |
| CI | GitHub environment secrets, with approval required for production |
| Server | `/srv/app/shared/*.env`, `chmod 600`, owned by `deploy` |

- Each environment has its own secrets. Production data never goes to a laptop.
- `NEXT_PUBLIC_` and `EXPO_PUBLIC_` values are public. Restrict such keys at the provider, for example a map key to our domain and app ID.
- Give each key only the rights it needs, and replace keys when someone leaves the team.
- **A leaked secret:** create a new one, deploy it, turn off the old one, then read the provider's log for misuse. Removing it from git history does not help, because copies exist.

## 9. Database and server

The app does not need the right to change tables. With two database users, an attacker who gets into the app cannot drop them.

```sql
-- file: database-roles.sql
-- Run once as the postgres superuser, connected to the new, empty app database.
CREATE ROLE app_owner LOGIN; -- runs migrations
CREATE ROLE app_user LOGIN;  -- used by the API

ALTER SCHEMA public OWNER TO app_owner;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO app_user;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO app_user;
```

- Set both passwords with `\password app_owner` and `\password app_user`, so they do not end up in a file or the shell history.
- `api.env` holds the URL of `app_user`. `migrate.env` holds the URL of `app_owner`; only the deploy script reads it.
- PostgreSQL listens on the loopback address only. For access from a laptop use an SSH tunnel.
- Encrypt backups and store them under an account the server cannot delete from. Otherwise ransomware takes the backups too.
- Server updates install by themselves through `unattended-upgrades`. Restart for kernel updates every month.

## 10. Mobile

- Tokens live only in `expo-secure-store`. Clear them on sign-out, along with cached queries.
- Everything in the app can be read and changed by its user. Keep prices, limits and permissions on the server.
- Only HTTPS. Do not add exceptions to App Transport Security or `usesCleartextTraffic` in release builds.
- Treat deep links as untrusted input: validate the parameters, and never let a link perform an action without a confirmation.
- Use Universal Links and App Links for sign-in and reset links. Another app can claim a custom scheme such as `myapp://`.
- Hide sensitive screens in the app switcher with `expo-screen-capture`.
- Sign over-the-air updates with [EAS Update code signing](https://docs.expo.dev/eas-update/code-signing/).

## 11. Logs, alerts and incidents

Log these with user ID, IP address and `requestId`: sign-ins and failures, password and email changes, reused refresh tokens, 403 answers, admin actions, exports and deletions.

Never log passwords, tokens, cookies, card numbers or full request bodies.

Alert a person on: a reused refresh token, many failed sign-ins for one account or from one address, a sudden rise in 401, 403 or 429, and a new admin.

**When something happens**

1. **Limit it.** End the sessions, turn off the key, or take the feature offline.
2. **Keep the evidence.** Copy the logs and take a snapshot before cleaning up.
3. **Find the extent.** Which data, whose, since when?
4. **Fix and replace.** Close the hole, then replace every secret the attacker could have read.
5. **Tell people.** Data protection law often sets short deadlines; under the GDPR it is 72 hours to the authority. Ask a lawyer early.
6. **Learn.** Write down the cause without blame, and add a test that would have caught it.

Publish a contact for researchers at `/.well-known/security.txt`.

## 12. Personal data

- Collect only what a feature needs today. Data we do not have cannot leak.
- Give every kind of data a deletion date, and a job that enforces it.
- **Setting `deleted_at` does not erase anything.** When personal data must go, a job really deletes the row, or overwrites the personal fields if orders or payments still refer to it.
- Users can export and delete their account. Deletion covers backups when they expire, and outside services.
- Test data is invented, never copied from production.

## 13. Before every release

- [ ] The `security` workflow is green
- [ ] Every new route has tests for: not signed in, another user's ID, invalid input
- [ ] Every new `@Public()` has a reason
- [ ] No `dangerouslySetInnerHTML`, no text joined into SQL, no user-supplied address fetched without checks
- [ ] New environment variables are in `env.ts` and `.env.example`, and none is secret with a public prefix

## 14. Before going live, then every quarter

- [ ] Restore a backup
- [ ] Replace secrets older than a year, remove access of people who left
- [ ] Two-factor sign-in is on for GitHub, the server provider, the domain, the app stores and email
- [ ] The `main` branch is protected: review and green checks required, no force push
- [ ] Scan the live site with [Mozilla Observatory](https://developer.mozilla.org/en-US/observatory) and [SSL Labs](https://www.ssllabs.com/ssltest/)
- [ ] Practise one incident from section 11
- [ ] For apps with payments, health data or many users: an outside penetration test every year
