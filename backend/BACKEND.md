# Backend guide

How we build APIs with NestJS 12, Zod, TypeORM and PostgreSQL. Read this file and [API_CONTRACT.md](../docs/API_CONTRACT.md) before writing code. The contract defines the request and response format; this file defines how the server produces it.

Code blocks that start with `// file:` are real files: copy them to that path. They were compiled and tested together on NestJS 12.7, Zod 4.6, TypeORM 1.1 and PostgreSQL 18 in December 2026.

NestJS 12 is ESM-only and differs from older versions. The generated project contains official agent skills in `.agents/skills`, and <https://docs.nestjs.com/llms.txt> indexes the docs. Use them instead of memory.

## 1. Start a project

The whole setup, step by step, is in [HOW_TO_USE.md](../docs/HOW_TO_USE.md).

```bash
pnpm dlx @nestjs/cli@latest new api --package-manager pnpm --strict --skip-git   # needs a .gitignore with .env in the project root
cd api
pnpm add @nestjs/config @nestjs/typeorm typeorm pg zod @nestjs/swagger @nestjs/throttler @nestjs/authentication
pnpm approve-builds '!@scarf/scarf'   # pnpm refuses to run scripts until this is decided
```

1. Delete the sample `app.controller.ts`, `app.service.ts` and their tests, including `test/app.e2e-spec.ts`.
2. The template connects to NestJS Observe, a hosted monitoring service. The files below leave it out. Add it back only if the team chooses it.
3. Copy the files from sections 3 to 9, then write `.env` from the keys in `src/config/env.ts`.
4. Add or change these scripts in `package.json`:

   ```json
   {
     "test": "vitest run --passWithNoTests",
     "test:e2e": "pnpm build && pnpm db:migrate && vitest run --config ./vitest.config.e2e.ts",
     "typeorm": "node --env-file-if-exists=.env node_modules/typeorm/cli.js -d dist/database/data-source.js",
     "db:generate": "pnpm build && pnpm typeorm migration:generate",
     "db:migrate": "pnpm typeorm migration:run"
   }
   ```

5. Create the database, then run `pnpm db:generate src/database/migrations/init`, `pnpm build` and `pnpm db:migrate`.
6. Import this guide, `API_CONTRACT.md`, `SECURITY.md` and `DATABASE.md` in `CLAUDE.md`, so coding agents load the rules.
7. Replace the `projects` module with your first real feature. Write its story in `DATA_STORY.md` first, as `DATABASE.md` describes.

## 2. Folder structure

Organise by feature, not by type. Everything about projects lives in one folder, so a feature can be read, changed or deleted in one place.

```text
src/
  main.ts                    starts the server, nothing else
  app.setup.ts               app-wide HTTP settings, shared with the e2e tests
  app.module.ts              imports the modules
  config/env.ts              validated environment variables
  common/http/               response envelope, error filter, pagination
  database/                  TypeORM options, CLI data source, migrations
  modules/
    projects/
      projects.module.ts
      projects.controller.ts   HTTP only: input, one service call, message
      projects.service.ts      business rules
      projects.repository.ts   queries for this feature's tables
      projects.schemas.ts      Zod request schemas and the response type
      project.entity.ts        TypeORM entity
    auth/  users/  health/
test/                        e2e tests against a real PostgreSQL
```

**Dependency direction:** controller → service → repository. Never backwards, never skipping a layer.

- A module exports only its service, and only when another module needs it. Repositories stay private.
- Two modules that need each other share a missing concept. Move it into a third module; do not use `forwardRef()`.
- `common/` holds code with no business meaning. No `SharedModule`, no `utils.ts` that collects everything.
- Do not add interfaces, base repositories, CQRS or a domain layer until a second implementation or a real problem needs one.
- Start as one deployable app. Split out a service when it must scale or deploy on its own, not before.

Naming: files are `kebab-case.type.ts`, classes `PascalCase`, tables and columns `snake_case`. Relative imports end in `.js`.

## 3. App setup

```ts
// file: src/config/env.ts
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.url(),
  JWT_SECRET: z.string().min(32), // openssl rand -base64 32
  WEB_ORIGIN: z.url(), // https://example.com, or http://localhost:3000 in development
});
export type Env = z.infer<typeof envSchema>;
```

The app stops at boot when a variable is missing or wrong. Read values through `ConfigService<Env, true>`, never `process.env`.

```ts
// file: src/main.ts
import { ConsoleLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import type { Env } from './config/env.js';

const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  logger: new ConsoleLogger({
    json: process.env.NODE_ENV === 'production',
    redact: ['password', 'authorization', 'accessToken', 'refreshToken'],
  }),
});
configureApp(app);

// nginx reuses idle connections for 60 s. Node must keep them open longer, or requests fail with 502.
const server = app.getHttpServer();
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// Loopback only: nginx is the one public entry point.
await app.listen(app.get(ConfigService<Env, true>).get('PORT', { infer: true }), '127.0.0.1');
```

```ts
// file: src/app.setup.ts
import { randomUUID } from 'node:crypto';
import { StandardSchemaValidationPipe, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';
import { validationException } from './common/http/app.exception.js';

export function configureApp(app: NestExpressApplication) {
  app.set('trust proxy', 1); // exactly one proxy: nginx
  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: '1mb' });

  app.use((req: Request, res: Response, next: NextFunction) => {
    const incoming = req.get('x-request-id');
    const requestId = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('Cache-Control', 'no-store'); // answers are personal; a public route may override this
    next();
  });

  app.setGlobalPrefix('api', { exclude: ['health', 'ready'] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(new StandardSchemaValidationPipe({ exceptionFactory: validationException }));
  app.enableCsrfProtection(); // refuses writes that other sites send with a user's cookie
  app.enableShutdownHooks();

  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder().setTitle('API').setVersion('1').addBearerAuth().build();
    SwaggerModule.setup('docs', app, () => SwaggerModule.createDocument(app, config));
  }
}
```

```ts
// file: src/app.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AllExceptionsFilter } from './common/http/all-exceptions.filter.js';
import { ResponseInterceptor } from './common/http/response.interceptor.js';
import { type Env, envSchema } from './config/env.js';
import { databaseOptions } from './database/database.options.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { ProjectsModule } from './modules/projects/projects.module.js';
import { RateLimitModule } from './modules/rate-limit/rate-limit.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validationSchema: envSchema }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) =>
        databaseOptions(config.get('DATABASE_URL', { infer: true })),
    }),
    AuthModule,
    RateLimitModule, // after AuthModule, so limits count per user and not per IP
    HealthModule,
    ProjectsModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule {}
```

## 4. Response and error format

Controllers return plain data. The interceptor adds the envelope and the filter shapes every error, so no controller builds a response by hand.

```ts
// file: src/common/http/response.interceptor.ts
import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  SetMetadata,
  StreamableFile,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { map } from 'rxjs';
import { Paginated } from './pagination.js';

const MESSAGE = 'response:message';
const RAW = 'response:raw';

/** The text a client may show in a toast: `@ResponseMessage('Project created')`. */
export const ResponseMessage = (message: string) => SetMetadata(MESSAGE, message);

/** Sends the return value without the envelope: health checks, webhooks, event streams. */
export const RawResponse = () => SetMetadata(RAW, true);

@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(RAW, targets)) return next.handle();

    const message = this.reflector.getAllAndOverride<string>(MESSAGE, targets) ?? 'OK';
    const { statusCode } = context.switchToHttp().getResponse<Response>();

    return next.handle().pipe(
      map((result: unknown) => {
        if (result instanceof StreamableFile) return result;
        const base = { success: true, statusCode, message };
        return result instanceof Paginated
          ? { ...base, data: result.items, metadata: result.metadata }
          : { ...base, data: result ?? null };
      }),
    );
  }
}
```

```ts
// file: src/common/http/pagination.ts
import { z } from 'zod';

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
export type PageQuery = z.infer<typeof pageQuerySchema>;

export class Paginated<T> {
  readonly metadata: { page: number; limit: number; total: number; totalPages: number };

  constructor(
    readonly items: T[],
    total: number,
    { page, limit }: PageQuery,
  ) {
    this.metadata = { page, limit, total, totalPages: Math.ceil(total / limit) };
  }
}
```

```ts
// file: src/common/http/app.exception.ts
import { HttpException, HttpStatus } from '@nestjs/common';

export interface FieldError {
  field: string;
  message: string;
}

/** For errors a client must tell apart: `new AppException(409, 'PLAN_LIMIT_REACHED', '…')`. */
export class AppException extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: string,
    message: string,
    readonly errors: FieldError[] = [],
  ) {
    super(message, status);
  }
}

interface SchemaIssue {
  message: string;
  path?: ReadonlyArray<PropertyKey | { key: PropertyKey }>;
}

export function validationException(issues: readonly SchemaIssue[]) {
  return new AppException(
    HttpStatus.UNPROCESSABLE_ENTITY,
    'VALIDATION_FAILED',
    'Check the highlighted fields',
    issues.map(({ message, path = [] }) => ({
      field: path.map((part) => String(typeof part === 'object' ? part.key : part)).join('.'),
      message,
    })),
  );
}
```

```ts
// file: src/common/http/all-exceptions.filter.ts
import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { AppException } from './app.exception.js';

const UNIQUE_VIOLATION = '23505';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const error = toAppException(exception);
    const requestId: string | undefined = response.locals.requestId;

    if (error.getStatus() >= 500) {
      const { method, path } = http.getRequest<Request>();
      this.logger.error(
        `${method} ${path} failed`,
        exception instanceof Error ? (exception.stack ?? exception.message) : String(exception),
        { requestId },
      );
    }
    if (response.headersSent) return response.end();

    response.status(error.getStatus()).json({
      success: false,
      statusCode: error.getStatus(),
      code: error.code,
      message: error.message,
      errors: error.errors,
      requestId,
    });
  }
}

function toAppException(exception: unknown): AppException {
  if (exception instanceof AppException) return exception;
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    return new AppException(status, HttpStatus[status] ?? 'ERROR', exception.message);
  }
  if (isUniqueViolation(exception)) {
    return new AppException(HttpStatus.CONFLICT, 'CONFLICT', 'This already exists');
  }
  return new AppException(
    HttpStatus.INTERNAL_SERVER_ERROR,
    'INTERNAL_SERVER_ERROR',
    'Something went wrong on our side. Try again.',
  );
}

function isUniqueViolation(exception: unknown) {
  if (!(exception instanceof QueryFailedError)) return false;
  const driverError: { code?: string } = exception.driverError;
  return driverError.code === UNIQUE_VIOLATION;
}
```

- Throw Nest's exceptions (`NotFoundException`, `ForbiddenException`) from services. Use `AppException` when the client needs its own `code`.
- Do not check for duplicates before an insert: two requests can pass the check together. Add a unique constraint; the filter turns the violation into a 409.

## 5. Database

Design the tables first, from real data and a complete user story: see [DATABASE.md](../docs/DATABASE.md).

```ts
// file: src/database/database.options.ts
import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';
import { Project } from '../modules/projects/project.entity.js';
import { RefreshTokenEntity, SessionEntity } from '../modules/auth/auth.entities.js';
import { User } from '../modules/users/user.entity.js';

/** Used by the app and by the migration CLI, so the two can never disagree. */
export function databaseOptions(url: string): DataSourceOptions {
  return {
    type: 'postgres',
    url,
    entities: [Project, User, SessionEntity, RefreshTokenEntity], // add every new entity here
    migrations: [join(import.meta.dirname, 'migrations/*.js')],
    migrationsRun: false, // migrations are a release step
    synchronize: false, // never true: it can drop columns together with their data
    extra: { max: 10 }, // connections per process
  };
}
```

```ts
// file: src/database/data-source.ts
import { DataSource } from 'typeorm';
import { databaseOptions } from './database.options.js';

// Only for the TypeORM CLI. The app gets its connection from AppModule.
export default new DataSource(databaseOptions(process.env.DATABASE_URL!));
```

**Migrations**

- Change an entity, run `pnpm db:generate src/database/migrations/<what-changed>`, read the SQL, commit it. Never edit a migration that has already run.
- TypeORM turns a renamed column into a drop and an add, which **loses the data**. Replace those lines by hand with `ALTER TABLE … RENAME COLUMN`.
- Migrations run once per release, before the new code starts, so they **must** work with the old code still running. Rename a column in three releases: add, backfill and switch, then drop.

**Entities and queries**

- Every table has `id`, `createdAt`, `updatedAt` and `deletedAt`. Timestamps are `timestamptz`. Only the two sign-in tables have no `updatedAt`: they follow the record format of the package.
- **Delete with `softDelete()`, never `delete()`.** It fills in `deletedAt` and keeps the row. `find*`, `count` and select queries then skip the row by themselves.
- `update()`, `softDelete()` and raw SQL do **not** skip deleted rows. Always add `deletedAt: IsNull()`, or `deleted_at IS NULL` in SQL.
- Make unique rules a unique `@Index` with `where: '"deleted_at" IS NULL'`, not `@Unique`. Otherwise a deleted row blocks its name or email forever.
- A soft delete does not reach child rows, because `onDelete` only fires on a real delete. Soft-delete the children in the same transaction.
- Real deletes are only for expired rows and for erasing personal data: see section 12 of [SECURITY.md](../docs/SECURITY.md).
- Give every column an explicit snake_case `name`, and every constraint and index a name.
- Index every foreign key and every column that lists filter or sort by. PostgreSQL does not index foreign keys itself.
- **Do not load an entity, change it and `save()` it.** If the row was deleted meanwhile, `save()` inserts it again. Use `update(criteria, changes)` and check `affected`.
- No `eager` or lazy relations. Name the relations each query needs, or a list runs one extra query per row.
- `softDelete()` and `update()` skip entity listeners and `cascade` options.
- Two writes that must succeed together go in one `dataSource.transaction(async (manager) => …)`. Inside it use only `manager`; an injected repository runs outside the transaction. Do not call other services over HTTP inside it.
- `numeric` and `bigint` columns arrive as strings. Keep money as integer minor units.
- Never return an entity from a controller: map it to the response type.

## 6. A complete feature

Copy this shape for every feature.

```ts
// file: src/modules/projects/project.entity.ts
import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
  UpdateDateColumn,
} from 'typeorm';
import { User } from '../users/user.entity.js';

export const PROJECT_STATUSES = ['active', 'paused', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

@Entity('projects')
@Index('projects_owner_name_unique', ['ownerId', 'name'], { unique: true, where: '"deleted_at" IS NULL' })
@Index('projects_owner_created_index', ['ownerId', 'createdAt'])
export class Project {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'owner_id' })
  ownerId: string;

  /** `Relation<>` prevents import cycles between entities, which break ES modules. */
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_id', foreignKeyConstraintName: 'projects_owner_fk' })
  owner?: Relation<User>;

  @Column('text', { name: 'name' })
  name: string;

  @Column('enum', { name: 'status', enum: PROJECT_STATUSES, enumName: 'project_status', default: 'active' })
  status: ProjectStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt: Date | null;
}
```

```ts
// file: src/modules/projects/projects.schemas.ts
import { z } from 'zod';
import { pageQuerySchema } from '../../common/http/pagination.js';
import { type Project, PROJECT_STATUSES, type ProjectStatus } from './project.entity.js';

const status = z.enum(PROJECT_STATUSES);
const name = z.string().trim().min(1, 'Enter a project name').max(80, 'Use 80 characters or fewer');

export const projectIdSchema = z.uuid();

export const createProjectSchema = z.strictObject({ name });
export type CreateProject = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .strictObject({ name, status })
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'Send at least one field');
export type UpdateProject = z.infer<typeof updateProjectSchema>;

export const listProjectsSchema = pageQuerySchema.extend({
  q: z.string().trim().max(80).optional(),
  status: status.optional(),
  sort: z.enum(['createdAt', '-createdAt', 'name', '-name']).default('-createdAt'),
});
export type ListProjects = z.infer<typeof listProjectsSchema>;

/** What clients see. `ownerId` stays inside the server. */
export interface ProjectResponse {
  id: string;
  name: string;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
}

export function toProjectResponse(project: Project): ProjectResponse {
  return {
    id: project.id,
    name: project.name,
    status: project.status,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}
```

```ts
// file: src/modules/projects/projects.repository.ts
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, IsNull, Repository } from 'typeorm';
import { Project } from './project.entity.js';
import type { CreateProject, ListProjects, UpdateProject } from './projects.schemas.js';

const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&');

/** Every query is limited to the owner, so a guessed id finds nothing. */
@Injectable()
export class ProjectsRepository {
  constructor(@InjectRepository(Project) private readonly projects: Repository<Project>) {}

  list(ownerId: string, { page, limit, sort, status, q }: ListProjects): Promise<[Project[], number]> {
    const direction = sort.startsWith('-') ? 'DESC' : 'ASC';
    const column = sort.endsWith('name') ? 'name' : 'createdAt';

    return this.projects.findAndCount({
      where: {
        ownerId,
        ...(status && { status }),
        ...(q && { name: ILike(`%${escapeLike(q)}%`) }),
      },
      order: { [column]: direction, id: 'ASC' }, // the id keeps pages stable when values tie
      take: limit,
      skip: (page - 1) * limit,
    });
  }

  find(ownerId: string, id: string): Promise<Project | null> {
    return this.projects.findOneBy({ id, ownerId });
  }

  create(ownerId: string, body: CreateProject): Promise<Project> {
    return this.projects.save(this.projects.create({ ...body, ownerId }));
  }

  async update(ownerId: string, id: string, changes: UpdateProject): Promise<Project | null> {
    const { affected } = await this.projects.update({ id, ownerId, deletedAt: IsNull() }, changes);
    return affected ? this.find(ownerId, id) : null;
  }

  async delete(ownerId: string, id: string): Promise<boolean> {
    const { affected } = await this.projects.softDelete({ id, ownerId, deletedAt: IsNull() });
    return affected === 1;
  }
}
```

```ts
// file: src/modules/projects/projects.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { Paginated } from '../../common/http/pagination.js';
import { ProjectsRepository } from './projects.repository.js';
import {
  type CreateProject,
  type ListProjects,
  type UpdateProject,
  toProjectResponse,
} from './projects.schemas.js';

@Injectable()
export class ProjectsService {
  constructor(private readonly projects: ProjectsRepository) {}

  async list(userId: string, query: ListProjects) {
    const [projects, total] = await this.projects.list(userId, query);
    return new Paginated(projects.map(toProjectResponse), total, query);
  }

  async get(userId: string, id: string) {
    const project = await this.projects.find(userId, id);
    if (!project) throw new NotFoundException('Project not found');
    return toProjectResponse(project);
  }

  async create(userId: string, body: CreateProject) {
    return toProjectResponse(await this.projects.create(userId, body));
  }

  async update(userId: string, id: string, body: UpdateProject) {
    const project = await this.projects.update(userId, id, body);
    if (!project) throw new NotFoundException('Project not found');
    return toProjectResponse(project);
  }

  async delete(userId: string, id: string) {
    if (!(await this.projects.delete(userId, id))) throw new NotFoundException('Project not found');
  }
}
```

```ts
// file: src/modules/projects/projects.controller.ts
import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { ResponseMessage } from '../../common/http/response.interceptor.js';
import {
  type CreateProject,
  createProjectSchema,
  type ListProjects,
  listProjectsSchema,
  projectIdSchema,
  type UpdateProject,
  updateProjectSchema,
} from './projects.schemas.js';
import { ProjectsService } from './projects.service.js';

@Controller('projects')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get()
  list(@CurrentUser('id') userId: string, @Query({ schema: listProjectsSchema }) query: ListProjects) {
    return this.projects.list(userId, query);
  }

  @Get(':id')
  get(@CurrentUser('id') userId: string, @Param('id', { schema: projectIdSchema }) id: string) {
    return this.projects.get(userId, id);
  }

  @Post()
  @ResponseMessage('Project created')
  create(@CurrentUser('id') userId: string, @Body({ schema: createProjectSchema }) body: CreateProject) {
    return this.projects.create(userId, body);
  }

  @Patch(':id')
  @ResponseMessage('Project saved')
  update(
    @CurrentUser('id') userId: string,
    @Param('id', { schema: projectIdSchema }) id: string,
    @Body({ schema: updateProjectSchema }) body: UpdateProject,
  ) {
    return this.projects.update(userId, id, body);
  }

  @Delete(':id')
  @ResponseMessage('Project deleted')
  delete(@CurrentUser('id') userId: string, @Param('id', { schema: projectIdSchema }) id: string) {
    return this.projects.delete(userId, id);
  }
}
```

```ts
// file: src/modules/projects/projects.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Project } from './project.entity.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsRepository } from './projects.repository.js';
import { ProjectsService } from './projects.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Project])],
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectsRepository],
})
export class ProjectsModule {}
```

A parameter without `{ schema }` is **not validated**. Every `@Body`, `@Query` and `@Param` must have one.

## 7. Authentication

Use the official `@nestjs/authentication` package. Its global guard closes every route by default; `@Public()` opens one.

```ts
// file: src/modules/users/user.entity.ts
import { Column, CreateDateColumn, DeleteDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

@Entity('users')
@Index('users_email_unique', ['email'], { unique: true, where: '"deleted_at" IS NULL' })
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Lower-cased by the sign-up schema. */
  @Column('text', { name: 'email' })
  email: string;

  /** Never loaded by default, so it cannot reach a log or a response. Sign-in selects it by name. */
  @Column('text', { name: 'password_hash', select: false })
  passwordHash: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt: Date | null;
}
```

```ts
// file: src/modules/users/users.repository.ts
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './user.entity.js';

@Injectable()
export class UsersRepository {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  findById(id: string): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  /** The only query that reads the password hash. */
  findCredentials(email: string) {
    return this.users.findOne({ where: { email }, select: { id: true, passwordHash: true } });
  }

  async create(email: string, passwordHash: string): Promise<void> {
    await this.users.insert({ email, passwordHash });
  }
}
```

The package keeps sessions and refresh tokens in memory until the app gives it a store, and refuses to start in production without one. These two tables hold only SHA-256 hashes, so a leaked database cannot be used to sign in.

```ts
// file: src/modules/auth/auth.entities.ts
import { Column, DeleteDateColumn, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity('sessions')
export class SessionEntity {
  @PrimaryColumn('text', { name: 'id' })
  id: string;

  @Index('sessions_user_index')
  @Column('text', { name: 'user_id' })
  userId: string;

  @Column('timestamptz', { name: 'created_at' })
  createdAt: Date;

  @Index('sessions_expires_index')
  @Column('timestamptz', { name: 'expires_at' })
  expiresAt: Date;

  @Column('timestamptz', { name: 'last_active_at' })
  lastActiveAt: Date;

  @Column('text', { name: 'mfa', nullable: true })
  mfa: 'pending' | 'verified' | null;

  @Column('jsonb', { name: 'metadata', nullable: true })
  metadata: object | null;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt: Date | null;
}

@Entity('refresh_tokens')
export class RefreshTokenEntity {
  @PrimaryColumn('text', { name: 'id' })
  id: string;

  @Index('refresh_tokens_family_index')
  @Column('text', { name: 'family_id' })
  familyId: string;

  @Index('refresh_tokens_user_index')
  @Column('text', { name: 'user_id' })
  userId: string;

  @Column('timestamptz', { name: 'created_at' })
  createdAt: Date;

  @Column('timestamptz', { name: 'expires_at' })
  expiresAt: Date;

  @Index('refresh_tokens_family_expires_index')
  @Column('timestamptz', { name: 'family_expires_at' })
  familyExpiresAt: Date;

  @Column('timestamptz', { name: 'used_at', nullable: true })
  usedAt: Date | null;

  @Column('jsonb', { name: 'claims', nullable: true })
  claims: object | null;

  @Column('boolean', { name: 'revoked', default: false })
  revoked: boolean;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt: Date | null;
}
```

```ts
// file: src/modules/auth/auth.store.ts
import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type RefreshTokenRecord,
  type RefreshTokenStore,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { DataSource, IsNull, LessThan, LessThanOrEqual } from 'typeorm';
import { RefreshTokenEntity, SessionEntity } from './auth.entities.js';

/**
 * Follows the TypeORM store in the official NestJS authentication chapter. Every method that
 * decides whether something works once is a single statement, so two requests cannot both win.
 */
@Injectable()
export class AuthStore implements SessionStore, RefreshTokenStore {
  constructor(
    private readonly dataSource: DataSource,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this, refreshTokens: this });
  }

  private get manager() {
    return this.dataSource.manager;
  }

  async getSession(id: string): Promise<SessionRecord | undefined> {
    const row = await this.manager.findOneBy(SessionEntity, { id });
    return row ? toSession(row) : undefined;
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.manager.insert(SessionEntity, { ...record }); // a copy: insert() writes defaults into its argument
    await this.manager.delete(SessionEntity, { expiresAt: LessThanOrEqual(record.createdAt) });
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    await this.manager.update(SessionEntity, { id, lastActiveAt: LessThan(lastActiveAt), deletedAt: IsNull() }, { lastActiveAt });
  }

  async deleteSession(id: string): Promise<boolean> {
    const { affected } = await this.manager.softDelete(SessionEntity, { id, deletedAt: IsNull() });
    return affected === 1;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    return (await this.manager.findBy(SessionEntity, { userId })).map(toSession);
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.manager.softDelete(SessionEntity, { userId, deletedAt: IsNull() });
  }

  async getRefreshToken(id: string): Promise<RefreshTokenRecord | undefined> {
    const row = await this.manager.findOneBy(RefreshTokenEntity, { id });
    if (!row) return undefined;
    const { revoked: _, deletedAt: __, usedAt, claims, ...token } = row;
    return {
      ...token,
      ...(usedAt && { usedAt }),
      ...(claims && { claims: claims as Record<string, unknown> }),
    };
  }

  async saveRefreshToken(record: RefreshTokenRecord): Promise<void> {
    await this.manager.insert(RefreshTokenEntity, { ...record });
    const expired = this.lockTokens('token.familyExpiresAt <= :value', record.createdAt);
    await this.manager
      .createQueryBuilder()
      .delete()
      .from(RefreshTokenEntity)
      .where(`id IN (${expired.getQuery()})`, expired.getParameters())
      .execute();
  }

  async markRefreshTokenUsed(id: string, at: Date): Promise<boolean> {
    const { affected } = await this.manager.update(RefreshTokenEntity, { id, usedAt: IsNull() }, { usedAt: at });
    return affected === 1;
  }

  revokeRefreshTokenFamily(familyId: string): Promise<void> {
    return this.revoke('token.familyId = :value', familyId);
  }

  isRefreshTokenFamilyRevoked(familyId: string): Promise<boolean> {
    return this.manager.existsBy(RefreshTokenEntity, { familyId, revoked: true });
  }

  revokeUserRefreshTokens(userId: string): Promise<void> {
    return this.revoke('token.userId = :value', userId);
  }

  private async revoke(condition: string, value: string): Promise<void> {
    const tokens = this.lockTokens(condition, value);
    await this.manager
      .createQueryBuilder()
      .update(RefreshTokenEntity)
      .set({ revoked: true })
      .where(`id IN (${tokens.getQuery()})`, tokens.getParameters())
      .execute();
  }

  /** Locks rows in id order. Statements that lock the same rows in different orders deadlock. */
  private lockTokens(condition: string, value: string | Date) {
    return this.manager
      .createQueryBuilder(RefreshTokenEntity, 'token')
      .select('token.id')
      .where(condition, { value })
      .orderBy('token.id')
      .setLock('pessimistic_write');
  }
}

/** The package expects missing fields to be absent, not null. */
function toSession(row: SessionEntity): SessionRecord {
  const { mfa, metadata, deletedAt: _, ...session } = row;
  return {
    ...session,
    ...(mfa && { mfa }),
    ...(metadata && { metadata: metadata as Record<string, unknown> }),
  };
}
```

```ts
// file: src/modules/auth/auth.providers.ts
import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
  SessionCookieProvider,
  type SessionRecord,
} from '@nestjs/authentication';
import type { User } from '../users/user.entity.js';
import { UsersRepository } from '../users/users.repository.js';

declare module '@nestjs/authentication' {
  interface AuthenticationTypes {
    user: User;
  }
}

// Both load the user on every request, so a deleted user is locked out at once.

/** Web: the session cookie. */
@Injectable()
export class SessionAuthProvider extends SessionCookieProvider<User> {
  constructor(
    private readonly users: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this, { order: 0 });
  }

  validate({ userId }: SessionRecord) {
    return this.users.findById(userId);
  }
}

/** Mobile: the bearer token. */
@Injectable()
export class JwtAuthProvider extends JwtBearerProvider<User> {
  constructor(
    private readonly users: UsersRepository,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerProvider(this, { order: 1 });
  }

  validate({ sub }: JwtClaims) {
    return sub ? this.users.findById(sub) : null;
  }
}
```

```ts
// file: src/modules/auth/auth.schemas.ts
import { z } from 'zod';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address'));

export const signUpSchema = z.strictObject({
  email,
  password: z.string().min(12, 'Use at least 12 characters').max(200, 'Use 200 characters or fewer'),
});

/** No length rule here: it would lock out people whose password is older than the rule. */
export const signInSchema = z.strictObject({ email, password: z.string().min(1, 'Enter your password').max(200) });
export type Credentials = z.infer<typeof signInSchema>;

export const refreshSchema = z.strictObject({ refreshToken: z.string().min(1).max(500) });
export type RefreshBody = z.infer<typeof refreshSchema>;
```

```ts
// file: src/modules/auth/credentials.service.ts
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { UsersRepository } from '../users/users.repository.js';
import type { Credentials } from './auth.schemas.js';

@Injectable()
export class CredentialsService {
  constructor(
    private readonly users: UsersRepository,
    private readonly passwords: PasswordHasher,
  ) {}

  async register({ email, password }: Credentials) {
    await this.users.create(email, await this.passwords.hash(password));
  }

  /** Returns the user's id. */
  async verify({ email, password }: Credentials): Promise<string> {
    const user = await this.users.findCredentials(email);
    // Always hash, even for an unknown email. A faster answer would reveal who has an account.
    const isValid = await this.passwords.verify(password, user?.passwordHash);
    if (!user || !isValid) throw new UnauthorizedException('The email or password is wrong');
    return user.id;
  }
}
```

```ts
// file: src/modules/auth/auth.controller.ts
import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { CurrentUser, Public, SignInService, TokenService } from '@nestjs/authentication';
import { SkipThrottle } from '@nestjs/throttler';
import { ResponseMessage } from '../../common/http/response.interceptor.js';
import type { User } from '../users/user.entity.js';
import { type Credentials, type RefreshBody, refreshSchema, signInSchema, signUpSchema } from './auth.schemas.js';
import { CredentialsService } from './credentials.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly credentials: CredentialsService,
    private readonly signInService: SignInService,
    private readonly tokens: TokenService,
  ) {}

  @Get('me')
  me(@CurrentUser() user: User) {
    return { id: user.id, email: user.email };
  }

  @Public()
  @SkipThrottle({ account: true })
  @Post('sign-up')
  @ResponseMessage('Account created')
  async signUp(@Body({ schema: signUpSchema }) body: Credentials) {
    await this.credentials.register(body);
  }

  // Web

  @Public()
  @Post('sign-in')
  @HttpCode(200)
  @ResponseMessage('Signed in')
  async signIn(@Body({ schema: signInSchema }) body: Credentials) {
    const userId = await this.credentials.verify(body);
    await this.signInService.signIn(userId, { method: 'password' }); // sets the cookie
  }

  @Public()
  @Post('sign-out')
  @HttpCode(200)
  @ResponseMessage('Signed out')
  async signOut() {
    await this.signInService.signOut();
  }

  // Mobile

  @Public()
  @Post('token')
  @HttpCode(200)
  async issueTokens(@Body({ schema: signInSchema }) body: Credentials) {
    return this.tokens.issue(await this.credentials.verify(body), { method: 'password' });
  }

  /** Each refresh token works once. Using one again signs out every device that shares its sign-in. */
  @Public()
  @Post('token/refresh')
  @HttpCode(200)
  refresh(@Body({ schema: refreshSchema }) { refreshToken }: RefreshBody) {
    return this.tokens.refresh(refreshToken);
  }

  @Public()
  @Post('token/revoke')
  @HttpCode(200)
  @ResponseMessage('Signed out')
  async revoke(@Body({ schema: refreshSchema }) { refreshToken }: RefreshBody) {
    await this.tokens.revoke(refreshToken);
  }
}
```

```ts
// file: src/modules/auth/auth.module.ts
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { Env } from '../../config/env.js';
import { User } from '../users/user.entity.js';
import { UsersRepository } from '../users/users.repository.js';
import { AuthController } from './auth.controller.js';
import { JwtAuthProvider, SessionAuthProvider } from './auth.providers.js';
import { AuthStore } from './auth.store.js';
import { CredentialsService } from './credentials.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([User]),
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        accessToken: { key: config.get('JWT_SECRET', { infer: true }), ttl: '15m' },
        session: { trustedOrigins: [config.get('WEB_ORIGIN', { infer: true })] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [UsersRepository, AuthStore, SessionAuthProvider, JwtAuthProvider, CredentialsService],
})
export class AuthModule {}
```

- Unknown email and wrong password give the same answer.
- Someone else's resource is a 404, not a 403. A 403 confirms that it exists.
- For roles and permissions add `@nestjs/authorization`. Load roles from the database, not from the token.
- Password reset, email verification, two-factor codes, passkeys and Google sign-in are features of the same package. Follow the [official chapter](https://docs.nestjs.com/security/authentication.md) before writing your own. **Add password reset and email verification before launch.**
- The session cookie is `Secure`. Chrome and Firefox accept it on `http://localhost`; Safari does not.

## 8. Health and rate limits

```ts
// file: src/modules/health/health.module.ts
import { Controller, Get, Module, ServiceUnavailableException, VERSION_NEUTRAL } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { SkipThrottle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { RawResponse } from '../../common/http/response.interceptor.js';

@Public()
@SkipThrottle()
@RawResponse()
@Controller({ version: VERSION_NEUTRAL })
export class HealthController {
  constructor(private readonly dataSource: DataSource) {}

  /** The process is up. Never touches the database: a restart does not fix a database. */
  @Get('health')
  live() {
    return { status: 'ok' };
  }

  /** The app can serve requests. */
  @Get('ready')
  async ready() {
    try {
      await this.dataSource.query('select 1');
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
    return { status: 'ok' };
  }
}

@Module({ controllers: [HealthController] })
export class HealthModule {}
```

```ts
// file: src/modules/rate-limit/rate-limit.module.ts
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { minutes, normalizeIp, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

function accountEmail(req: { body?: { email?: unknown } }) {
  const email = req.body?.email;
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [
        {
          name: 'default',
          ttl: minutes(1),
          limit: 120,
          getTracker: (req) => (req.user ? `user:${req.user.id}` : `ip:${normalizeIp(req.ip)}`),
        },
        {
          // Password guessing: 5 tries per account and address on every route whose body has an email.
          name: 'account',
          ttl: minutes(15),
          limit: 5,
          skipIf: (context) => !accountEmail(context.switchToHttp().getRequest()),
          getTracker: (req) => `${accountEmail(req)}|${normalizeIp(req.ip)}`,
        },
      ],
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class RateLimitModule {}
```

Counts live in process memory. With several processes, add a Redis storage for the throttler. nginx also limits each IP before requests reach the app; see [DEPLOY.md](../deploy/DEPLOY.md).

## 9. Tests

Test through HTTP against a real PostgreSQL. Mocked databases hide the bugs that matter: constraints, ownership filters, wrong SQL. Add unit tests for services with real branching logic.

The `test:e2e` script builds the app and runs the migrations first, exactly like a release.

Give the tests their own database, or they write into your development data: `DATABASE_URL=postgres://localhost/app_test pnpm test:e2e`.

```ts
// file: test/projects.e2e-spec.ts
import type { NestExpressApplication } from '@nestjs/platform-express';
import { TokenService } from '@nestjs/authentication';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { Project } from '../src/modules/projects/project.entity.js';
import { User } from '../src/modules/users/user.entity.js';

describe('projects', () => {
  let app: NestExpressApplication;

  async function signIn() {
    const user = await app
      .get(DataSource)
      .getRepository(User)
      .save({ email: `${crypto.randomUUID()}@example.test`, passwordHash: 'unused' });
    const { accessToken } = await app.get(TokenService).issue(user.id);
    return { Authorization: `Bearer ${accessToken}` };
  }

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  it('creates, lists, changes and deletes a project', async () => {
    const auth = await signIn();
    const http = () => request(app.getHttpServer());

    const created = await http().post('/api/v1/projects').set(auth).send({ name: ' Website ' }).expect(201);
    expect(created.body).toEqual({
      success: true,
      statusCode: 201,
      message: 'Project created',
      data: {
        id: expect.any(String),
        name: 'Website',
        status: 'active',
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
    });
    const url = `/api/v1/projects/${created.body.data.id}`;

    const list = await http().get('/api/v1/projects?limit=1&q=web').set(auth).expect(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.metadata).toEqual({ page: 1, limit: 1, total: 1, totalPages: 1 });

    const saved = await http().patch(url).set(auth).send({ status: 'paused' }).expect(200);
    expect(saved.body.data).toMatchObject({ name: 'Website', status: 'paused' });

    const deleted = await http().delete(url).set(auth).expect(200);
    expect(deleted.body).toMatchObject({ message: 'Project deleted', data: null });
    await http().get(url).set(auth).expect(404);
    await http().patch(url).set(auth).send({ status: 'active' }).expect(404);
    await http().delete(url).set(auth).expect(404);
    expect((await http().get('/api/v1/projects').set(auth).expect(200)).body.metadata.total).toBe(0);

    // The row is kept, and its name is free again.
    const { id } = created.body.data;
    const kept = await app.get(DataSource).getRepository(Project).findOne({ where: { id }, withDeleted: true });
    expect(kept?.deletedAt).toBeInstanceOf(Date);
    await http().post('/api/v1/projects').set(auth).send({ name: 'Website' }).expect(201);
  });

  it('answers errors in the contract format', async () => {
    const auth = await signIn();
    const http = () => request(app.getHttpServer());

    const invalid = await http().post('/api/v1/projects').set(auth).send({ name: '' }).expect(422);
    expect(invalid.body).toEqual({
      success: false,
      statusCode: 422,
      code: 'VALIDATION_FAILED',
      message: 'Check the highlighted fields',
      errors: [{ field: 'name', message: 'Enter a project name' }],
      requestId: invalid.headers['x-request-id'],
    });

    await http().post('/api/v1/projects').set(auth).send({ name: 'Same' }).expect(201);
    const duplicate = await http().post('/api/v1/projects').set(auth).send({ name: 'Same' }).expect(409);
    expect(duplicate.body.code).toBe('CONFLICT');

    const anonymous = await http().get('/api/v1/projects').expect(401);
    expect(anonymous.body.code).toBe('UNAUTHORIZED');

    const malformed = await http()
      .post('/api/v1/projects')
      .set({ ...auth, 'Content-Type': 'application/json' })
      .send('{')
      .expect(400);
    expect(malformed.body.code).toBe('BAD_REQUEST');

    const tooLarge = await http()
      .post('/api/v1/projects')
      .set(auth)
      .send({ name: 'x'.repeat(1_100_000) })
      .expect(413);
    expect(tooLarge.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it("hides other people's projects", async () => {
    const http = () => request(app.getHttpServer());
    const created = await http().post('/api/v1/projects').set(await signIn()).send({ name: 'Private' });
    const url = `/api/v1/projects/${created.body.data.id}`;
    const stranger = await signIn();

    await http().get(url).set(stranger).expect(404);
    await http().patch(url).set(stranger).send({ name: 'Mine' }).expect(404);
    await http().delete(url).set(stranger).expect(404);
  });

  it('serves health checks without the envelope', async () => {
    const http = () => request(app.getHttpServer());
    await http().get('/health').expect(200, { status: 'ok' });
    await http().get('/ready').expect(200, { status: 'ok' });
  });
});
```

```ts
// file: test/auth.e2e-spec.ts
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AuthenticationStorage } from '@nestjs/authentication';
import { authenticationStoreContract } from '@nestjs/authentication/testing';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource, type DataSourceOptions } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { databaseOptions } from '../src/database/database.options.js';
import { AuthStore } from '../src/modules/auth/auth.store.js';

describe('auth', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());
  const newAccount = async () => {
    const account = { email: `${crypto.randomUUID()}@example.test`, password: 'correct horse battery' };
    await http().post('/api/v1/auth/sign-up').send(account).expect(201);
    return account;
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  it('signs the web app in with an HttpOnly cookie', async () => {
    const account = await newAccount();
    const signedIn = await http().post('/api/v1/auth/sign-in').send(account).expect(200);
    const [cookie] = signedIn.get('Set-Cookie')!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    const session = cookie!.split(';')[0]!;

    const me = await http().get('/api/v1/auth/me').set('Cookie', session).expect(200);
    expect(me.body.data).toEqual({ id: expect.any(String), email: account.email });

    await http().post('/api/v1/auth/sign-out').set('Cookie', session).expect(200);
    await http().get('/api/v1/auth/me').set('Cookie', session).expect(401);
  });

  it('rotates mobile refresh tokens and detects a stolen one', async () => {
    const issued = await http().post('/api/v1/auth/token').send(await newAccount()).expect(200);
    const first = issued.body.data;
    await http().get('/api/v1/auth/me').set('Authorization', `Bearer ${first.accessToken}`).expect(200);

    const refresh = (refreshToken: string) => http().post('/api/v1/auth/token/refresh').send({ refreshToken });
    const second = (await refresh(first.refreshToken).expect(200)).body.data;
    await refresh(first.refreshToken).expect(401);
    await refresh(second.refreshToken).expect(401);
  });

  it('gives one answer for a wrong password and an unknown email, then blocks guessing', async () => {
    const { email } = await newAccount();
    const attempt = (address: string) =>
      http().post('/api/v1/auth/sign-in').send({ email: address, password: 'wrong' });

    const wrong = await attempt(email).expect(401);
    const unknown = await attempt('nobody@example.test').expect(401);
    expect(unknown.body.message).toBe(wrong.body.message);

    for (let tries = 1; tries < 5; tries++) await attempt(email).expect(401);
    const blocked = await attempt(email).expect(429);
    expect(blocked.body.code).toBe('TOO_MANY_REQUESTS');
  });
});

/** The official test suite for stores, including races between parallel requests. */
describe('auth store contract', () => {
  let dataSource: DataSource;
  beforeAll(async () => {
    // A separate schema, because the suite empties the tables.
    const url = process.env.DATABASE_URL!;
    const admin = await new DataSource(databaseOptions(url)).initialize();
    await admin.query('DROP SCHEMA IF EXISTS auth_store_test CASCADE');
    await admin.query('CREATE SCHEMA auth_store_test');
    await admin.query('CREATE TABLE auth_store_test.sessions (LIKE public.sessions INCLUDING ALL)');
    await admin.query('CREATE TABLE auth_store_test.refresh_tokens (LIKE public.refresh_tokens INCLUDING ALL)');
    await admin.destroy();
    dataSource = new DataSource({ ...databaseOptions(url), schema: 'auth_store_test' } as DataSourceOptions);
    await dataSource.initialize();
  });
  afterAll(() => dataSource.destroy());

  const emptyStore = async () => {
    await dataSource.query('TRUNCATE auth_store_test.sessions, auth_store_test.refresh_tokens');
    const store = new AuthStore(dataSource, new AuthenticationStorage());
    return { sessions: store, refreshTokens: store };
  };
  const cases = authenticationStoreContract(emptyStore, {
    contracts: ['sessions', 'refreshTokens'],
    concurrent: true,
  });
  for (const test of cases) it(test.name, () => test.run());
});
```

Every feature **must** have a test for another user's data, for invalid input and for a missing sign-in.

## 10. Rules that prevent outages

- **Logs:** `private readonly logger = new Logger(ProjectsService.name)`. Log ids, never passwords, tokens or personal data. In production logs are JSON on stdout.
- **Slow or external work** (email, PDFs, webhooks) goes on a queue with `@nestjs/bullmq`. Set `attempts` and `backoff`; make jobs safe to run twice.
- **Calls to other services** always have a timeout. Retry only requests that are safe to repeat.
- **Payments** need `@nestjs/idempotency`, and webhooks need a signature check on the raw body.
- **Uploads** go straight from the client to object storage through a presigned URL. Check type and size when signing.
- **CORS** stays off: nginx serves web and API from one origin. If another origin must call the API, list it explicitly.
- **Security headers** come from nginx, so there is one place to change them. Do not expose the API without nginx.
- **Dependencies:** check for an official `@nestjs/*` package before adding a third-party one.

## 11. Before you finish

- [ ] `pnpm build`, `pnpm lint`, `pnpm test` and `pnpm test:e2e` pass
- [ ] Every `@Body`, `@Query` and `@Param` has a schema
- [ ] Every query on user data filters by owner or tenant
- [ ] Responses are mapped by hand, with no entities returned
- [ ] Lists are paginated and their filter and sort columns are indexed
- [ ] Every table has `deletedAt`, and every `update()` and raw query skips deleted rows
- [ ] The migration was read, and works with the old code still running
- [ ] `API_CONTRACT.md` still matches
