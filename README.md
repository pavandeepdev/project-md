# project-md

Guides for starting a new project. Each one holds the rules, the folder structure and working code for one part of the system.

| Guide | Covers |
| --- | --- |
| [docs/HOW_TO_USE.md](docs/HOW_TO_USE.md) | **Start here.** Setup, first feature, daily work, release and common problems |
| [docs/API_CONTRACT.md](docs/API_CONTRACT.md) | Request and response format, errors, sign-in, and the client code shared by web and mobile |
| [docs/DATABASE.md](docs/DATABASE.md) | Database design from real data and a complete user story, with a tested example |
| [docs/SECURITY.md](docs/SECURITY.md) | Security rules, CI checks, incidents and release checklists |
| [frontend/FRONTEND.md](frontend/FRONTEND.md) | Next.js, Tailwind, shadcn/ui, Phosphor icons, TanStack Query, Zustand, Zod |
| [backend/BACKEND.md](backend/BACKEND.md) | NestJS, Zod, TypeORM, PostgreSQL |
| [mobile-app/MOBILE.md](mobile-app/MOBILE.md) | React Native with Expo, TanStack Query, Zustand, Zod |
| [deploy/DEPLOY.md](deploy/DEPLOY.md) | nginx, PM2, releases and rollback on Ubuntu |

## Start a project

Follow [docs/HOW_TO_USE.md](docs/HOW_TO_USE.md). It goes from an empty folder to a running API, web app and mobile app, then to your first feature and a release.

`tools/copy-files.mjs` writes the code blocks of a guide into a project.
