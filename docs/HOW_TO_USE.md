# How to use these guides

This guide takes you from an empty folder to a running API, web app and mobile app, then to your first own feature and a release. The steps up to step 7 were run from an empty folder on Linux in December 2026. The mobile app was bundled but not opened on a device.

## The idea

The guides are rules plus working code. You copy the code once, at the start. The rules stay in the project, where people and coding agents read them before every change.

| When you | Read |
| --- | --- |
| Start a project | This file |
| Design tables | [DATABASE.md](DATABASE.md) |
| Write an API route | [BACKEND.md](../backend/BACKEND.md) |
| Build a web page | [FRONTEND.md](../frontend/FRONTEND.md) |
| Build a mobile screen | [MOBILE.md](../mobile-app/MOBILE.md) |
| Change what goes over the wire | [API_CONTRACT.md](API_CONTRACT.md) |
| Touch sign-in, user data, uploads or payments | [SECURITY.md](SECURITY.md) |
| Release | [DEPLOY.md](../deploy/DEPLOY.md) |

Only need one part? Do steps 1 and 2, then the step for that part. Web and mobile need an API that follows the contract.

## 1. Install the tools

- Node.js 24 and pnpm 11
- PostgreSQL 18, running on your computer
- Git
- For mobile: Android Studio or Xcode, or a phone

On Windows, run the commands in WSL.

## 2. Create the project folder

```bash
git clone https://github.com/pavandeepdev/project-md.git
mkdir my-app && cd my-app
git init -b main
mkdir guides
cp -r ../project-md/{backend,frontend,mobile-app,deploy,docs,tools} guides/
```

Keep the folder names `api`, `web` and `mobile` in the next steps. The release script and the CI checks expect them.

Create `.gitignore` **before** anything else. Without it, passwords in `.env` can end up in git:

```bash
cat > .gitignore <<'END'
node_modules/
dist/
.next/
.expo/
.env*
!.env.example
*.log
release/
release.tar.gz
END
```

`guides/tools/copy-files.mjs` writes the code blocks of a guide to the right paths. It **overwrites** files that exist, so use it only at the start, or name the one file you want:

```bash
node guides/tools/copy-files.mjs <guide.md> <folder> [only this path ...]
```

## 3. Create the API

```bash
pnpm dlx @nestjs/cli@latest new api --package-manager pnpm --strict --skip-git
cd api
pnpm add @nestjs/config @nestjs/typeorm typeorm pg zod @nestjs/swagger @nestjs/throttler @nestjs/authentication
pnpm approve-builds '!@scarf/scarf'

rm src/app.controller.ts src/app.controller.spec.ts src/app.service.ts test/app.e2e-spec.ts
node ../guides/tools/copy-files.mjs ../guides/backend/BACKEND.md .

npm pkg set \
  scripts.test="vitest run --passWithNoTests" \
  scripts.test:e2e="pnpm build && pnpm db:migrate && vitest run --config ./vitest.config.e2e.ts" \
  scripts.typeorm="node --env-file-if-exists=.env node_modules/typeorm/cli.js -d dist/database/data-source.js" \
  scripts.db:generate="pnpm build && pnpm typeorm migration:generate" \
  scripts.db:migrate="pnpm typeorm migration:run"
```

`pnpm add` ends with `ERR_PNPM_IGNORED_BUILDS`. That is expected: the packages are installed, and the `approve-builds` line settles it.

Create two databases. The second one is for tests, which write junk data:

```bash
createdb my_app
createdb my_app_test
```

Write `api/.env`. Change the user and password in the URL to yours:

```bash
cat > .env <<END
DATABASE_URL=postgres://postgres:postgres@localhost:5432/my_app
JWT_SECRET=$(openssl rand -base64 32)
WEB_ORIGIN=http://localhost:3000
END
```

Create the tables, run the tests, start the API:

```bash
pnpm db:generate src/database/migrations/init
pnpm build && pnpm db:migrate
DATABASE_URL=postgres://postgres:postgres@localhost:5432/my_app_test pnpm test:e2e
pnpm start:dev
```

**Check:** the tests pass, and <http://localhost:4000/ready> answers `{"status":"ok"}`.

## 4. Create the web app

In a second terminal, from `my-app`:

```bash
pnpm create next-app@latest web --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm --yes
cd web
pnpm dlx shadcn@latest init --template next --base base --preset nova -y
sed -i 's/"iconLibrary": "[a-z]*"/"iconLibrary": "phosphor"/' components.json
pnpm add @tanstack/react-query zustand zod react-hook-form @hookform/resolvers axios nuqs @phosphor-icons/react
pnpm add -D @tanstack/react-query-devtools
pnpm dlx shadcn@latest add button input field dialog alert-dialog skeleton sonner select -y

node ../guides/tools/copy-files.mjs ../guides/docs/API_CONTRACT.md .
node ../guides/tools/copy-files.mjs ../guides/frontend/FRONTEND.md .
node ../guides/tools/copy-files.mjs ../guides/docs/SECURITY.md . src/lib/safe-next-path.ts
echo 'API_ORIGIN=http://localhost:4000' > .env.local
```

On macOS write `sed -i ''` instead of `sed -i`. Do not copy all of `SECURITY.md`: its `src/proxy.ts` is only for the strict CSP described there.

Then edit `src/app/layout.tsx`:

1. Add `import { AppProviders } from "@/providers/app-providers";`.
2. Replace `{children}` in the body with `<AppProviders>{children}</AppProviders>`.
3. Rename `--font-geist-sans` to `--font-sans`.

Start it with `pnpm dev`. **Check:** <http://localhost:3000> opens.

The sample page at `/projects` sends you to `/sign-in`, which answers 404. That is expected: the sign-in page is the first page you build, in step 7. To create an account now:

```bash
curl http://localhost:3000/api/v1/auth/sign-up -H 'Content-Type: application/json' \
  -d '{"email":"me@example.test","password":"correct horse battery"}'
```

## 5. Create the mobile app

In a third terminal, from `my-app`:

```bash
pnpm create expo-app@latest mobile --yes
cd mobile
npx expo install @tanstack/react-query zustand zod react-hook-form @hookform/resolvers axios \
  expo-secure-store @react-native-community/netinfo @shopify/flash-list phosphor-react-native react-native-svg
pnpm reset-project          # answer n to delete the sample screens
rm src/app/index.tsx        # src/app/(app)/index.tsx takes its place

node ../guides/tools/copy-files.mjs ../guides/docs/API_CONTRACT.md .
node ../guides/tools/copy-files.mjs ../guides/mobile-app/MOBILE.md .
```

Set the address of the API in `mobile/.env`. In development the app goes through the web app's dev server, which must be running. The API itself only accepts connections from your own computer.

| Runs on | `EXPO_PUBLIC_API_URL` |
| --- | --- |
| iOS simulator | `http://localhost:3000` |
| Android emulator | `http://10.0.2.2:3000` |
| Phone on the same Wi-Fi | `http://<your computer's IP>:3000` |

Start it with `npx expo start`. **Check:** sign in with the account from step 4.

## 6. Give the rules to your coding agent

Claude Code reads the `CLAUDE.md` of a folder when it works on files there. From `my-app`:

```bash
cat >> api/CLAUDE.md <<'END'

@../guides/backend/BACKEND.md
@../guides/docs/API_CONTRACT.md
@../guides/docs/DATABASE.md
@../guides/docs/SECURITY.md
END
cat > web/CLAUDE.md <<'END'
@AGENTS.md
@../guides/frontend/FRONTEND.md
@../guides/docs/API_CONTRACT.md
@../guides/docs/SECURITY.md
END
cat > mobile/CLAUDE.md <<'END'
@AGENTS.md
@../guides/mobile-app/MOBILE.md
@../guides/docs/API_CONTRACT.md
@../guides/docs/SECURITY.md
END
```

Start Claude Code in `my-app`, not in a subfolder, and accept the imports if it asks. For another agent, name the guides at the start of your request.

Now save your work. Look at the list before you commit: it must not contain `.env`.

```bash
git add -A && git status --short | head -50
git commit -m "Set up project"
```

## 7. Build your first feature

Always in this order. Each step needs the one before.

| Step | You do | Result |
| --- | --- | --- |
| 1. Real data | Collect at least 20 real records and mask the personal data | Section 1 of `DATABASE.md` |
| 2. Story | Write the whole story, including what goes wrong | `docs/DATA_STORY.md` in your project |
| 3. Tables | Draw them, then try to break every rule | Entities and one migration |
| 4. API | Copy the shape of the `projects` module | Routes and e2e tests |
| 5. Design brief | Fill in section 2 of `guides/frontend/FRONTEND.md` | One brief for web and mobile |
| 6. Screens | Sign-in page first, then the feature | Web pages and mobile screens |
| 7. Review | Go through "Before you finish" in each guide you used | Ready to merge |

Prompts that work well. Replace the parts in angle brackets:

```text
Read guides/docs/DATABASE.md. Here are masked real records of <what they are>: <file>.
Write docs/DATA_STORY.md with me. Ask me about everything the records do not explain.
Do not design tables yet.
```

```text
Design the tables for docs/DATA_STORY.md. Show me the diagram, and for each rule in the
story the constraint that enforces it. After I agree, write the entities and the migration.
```

```text
Build the <orders> API in api/, in the shape of the projects module. Include e2e tests for
invalid input, a missing sign-in and another user's data. Run them and show me the result.
```

```text
Interview me to fill in the design brief in guides/frontend/FRONTEND.md, section 2.
Then describe two layouts that differ in structure. Do not write UI before I choose one.
```

```text
Build the sign-in page in web/ from the design brief. Use the shared form components and
safeNextPath, and return people to the page they came from.
```

```text
Check this branch against the "Before you finish" lists of the guides you used.
List only what fails, with file and line.
```

When your first feature works, remove the `projects` sample from the API, the web app and the mobile app, and create a migration that drops its table.

**Per feature, by hand:** password reset, email verification and payments are not in the sample code. Build them with sections 6 and 13 of `SECURITY.md` at hand.

## 8. Every day

| You want to | Do |
| --- | --- |
| Start working | `pnpm start:dev` in `api`, `pnpm dev` in `web`, `npx expo start` in `mobile` |
| Change a table | Edit the entity, `pnpm db:generate src/database/migrations/<what-changed>`, **read the SQL**, then `pnpm build && pnpm db:migrate` |
| Change a response | Change `API_CONTRACT.md`, the API, web and mobile in one pull request |
| Add a table | Give it `created_at`, `updated_at` and `deleted_at`, and add the entity to `database.options.ts` |
| Delete a record | `softDelete()`, never `delete()` |
| Add a mobile package | `npx expo install`, never `pnpm add` |
| Check before a pull request | `pnpm lint` and `pnpm test:e2e` in `api`; `pnpm lint` and `pnpm build` in `web`; `npx expo lint` and `npx tsc --noEmit` in `mobile` |

## 9. Go live

1. Copy the release script and the server files:

   ```bash
   node guides/tools/copy-files.mjs guides/deploy/DEPLOY.md . build-release.sh
   node guides/tools/copy-files.mjs guides/deploy/DEPLOY.md server
   ```

   `server/` now holds the files under the paths they have on the server. Replace `example.com` in all of them and in the file name.
2. Copy the CI checks with `node guides/tools/copy-files.mjs guides/docs/SECURITY.md . .github/workflows/security.yml`. This workflow has not been run yet, so watch its first run.
3. Prepare the server with section 2 of `DEPLOY.md`, and create the database users from section 9 of `SECURITY.md`.
4. Set up nginx with section 3 of `DEPLOY.md`. Try the content security policy on a test server first: a wrong one stops pages from working.
5. Release with section 5, then do both lists: section 7 of `DEPLOY.md`, and sections 13 and 14 of `SECURITY.md`.

For the mobile app, follow section 8 of `MOBILE.md`, and set `EXPO_PUBLIC_API_URL` to your real `https://` address.

## 10. When something does not work

| You see | Cause and fix |
| --- | --- |
| `ECONNREFUSED ... 5432` | PostgreSQL is not running, or the port in `DATABASE_URL` is wrong |
| The API stops at start and names a variable | It is missing or wrong in `api/.env` |
| `JWT_SECRET` is too short | It needs 32 characters or more: `openssl rand -base64 32` |
| `relation "..." does not exist` | Run `pnpm build && pnpm db:migrate` |
| A generated migration drops and adds a column | You renamed it. Change the SQL to `RENAME COLUMN`, or the data is lost |
| 404 for every `/api` call on the web | `API_ORIGIN` is missing in `web/.env.local`. Restart `pnpm dev` after adding it |
| `/projects` goes to a 404 page | You are signed out and have not built `/sign-in` yet |
| The phone cannot reach the API | Use port 3000, not 4000; same Wi-Fi; `pnpm dev` is running; the firewall allows port 3000 |
| 409 when creating something | A unique rule was broken. Deleted rows do not count |
| 429 while testing sign-in | The limit for wrong passwords. Wait, as the message says |
| `ERR_PNPM_IGNORED_BUILDS` | Run `pnpm approve-builds` and decide for each package |

## 11. Keep the guides alive

- The project's copy in `guides/` belongs to the project. Change a rule there when the team decides so, in the same pull request as the code.
- If the change helps every project, make it in `project-md` too.
- The versions are from December 2026. For a newer major version, read its migration guide first, then update the guide together with the code.
