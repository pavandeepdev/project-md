# project-md

Guides for starting a new project. Each one holds the rules, the folder structure and working code for one part of the system.

| Guide | Covers |
| --- | --- |
| [docs/API_CONTRACT.md](docs/API_CONTRACT.md) | Request and response format, errors, sign-in, and the client code shared by web and mobile |
| [docs/SECURITY.md](docs/SECURITY.md) | Security rules, CI checks, incidents and release checklists |
| [frontend/FRONTEND.md](frontend/FRONTEND.md) | Next.js, Tailwind, shadcn/ui, Phosphor icons, TanStack Query, Zustand, Zod |
| [backend/BACKEND.md](backend/BACKEND.md) | NestJS, Zod, TypeORM, PostgreSQL |
| [mobile-app/MOBILE.md](mobile-app/MOBILE.md) | React Native with Expo, TanStack Query, Zustand, Zod |
| [deploy/DEPLOY.md](deploy/DEPLOY.md) | nginx, PM2, releases and rollback on Ubuntu |

## Start a project

1. Copy `API_CONTRACT.md`, `SECURITY.md` and the guide for that part into the root of the new app.
2. Follow section 1 of the guide. For web and mobile, fill in the design brief before any UI is written.
3. Import all three files in the app's `CLAUDE.md`, as the guide shows. Coding agents then follow the rules.

Build the backend first: web and mobile need its sign-in routes.
