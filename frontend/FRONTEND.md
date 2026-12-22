# Frontend guide

How we build web apps with Next.js, TypeScript, Tailwind, shadcn/ui, TanStack Query, Zustand, React Hook Form and Zod. Read this file and [API_CONTRACT.md](../docs/API_CONTRACT.md) before writing code.

Code blocks that start with `// file:` are real files: copy them to that path. They were compiled together on Next.js 16.5, React 19.3, Tailwind 4.3, TanStack Query 5.108, Zustand 5.1 and Zod 4.6 in December 2026.

Next.js changes fast. The version-matched docs are in `node_modules/next/dist/docs`. Use them instead of memory.

## 1. Start a project

The whole setup, step by step, is in [HOW_TO_USE.md](../docs/HOW_TO_USE.md).

```bash
pnpm create next-app@latest web --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-pnpm --yes
cd web
pnpm dlx shadcn@latest init --template next --base base --preset nova -y
sed -i 's/"iconLibrary": "[a-z]*"/"iconLibrary": "phosphor"/' components.json
pnpm add @tanstack/react-query zustand zod react-hook-form @hookform/resolvers axios nuqs @phosphor-icons/react
pnpm add -D @tanstack/react-query-devtools
pnpm dlx shadcn@latest add button input field dialog alert-dialog skeleton sonner select -y
```

1. Fill in the design brief in section 2. **Do not write UI before it is filled in.**
2. Copy the shared client code from section 5 of the contract.
3. Copy the files from sections 5 to 8 of this guide.
4. Create a `CLAUDE.md` that imports `AGENTS.md`, this guide, `API_CONTRACT.md` and `SECURITY.md`, so coding agents load the rules.

## 2. Design brief

The default look of generated interfaces comes from skipping this step. Answer every line for this product. If an answer would fit any other product, it is not finished.

| Question | Answer |
| --- | --- |
| Who uses it, where, and on which device? | |
| The one job the main screen must do | |
| Three words for how it should feel, and one it must not | |
| Something real from the user's world to draw from: a tool, place, document or material | |
| Three existing products or objects to learn from, and what to take from each | |
| Colours: background, text, one accent. Where does the accent come from? | |
| Typefaces: one for headings, one for text | |
| Density: spacious (reading, marketing) or compact (daily work tool) | |
| Corners: square, slightly rounded or round. One choice. | |
| The one element people will remember | |
| Real images available: photos, screenshots, maps, product shots | |

Then sketch two layouts that differ in structure, not in colour. Choose one and say why.

## 3. Interface rules

### Do not ship these

Each one marks a page as generated. Replace it with the alternative.

| Avoid | Do this |
| --- | --- |
| Purple-to-blue gradients, gradient text, glowing blobs | Flat colour from the brief. One accent, used only for the main action and the current state. |
| Cream background with a serif headline and terracotta accent, or near-black with neon green | These are the current defaults too. Start from the brief. |
| Pill badge, large centred headline, two buttons, three icon cards | Show the product doing its job on the first screen |
| Every section in a card with a border, a shadow and the same radius | Separate with space and alignment first, then a line. Use a card only for an object people can open, move or select. |
| An icon in a tinted rounded square above each heading | A real image, a number, a small chart, or only the heading |
| Small uppercase labels above headings | Delete them. The heading is enough. |
| Emoji as icons, sparkle icons for AI features | The icon set in this section |
| Everything fades in on scroll, cards rise on hover | One planned moment of motion. Hover changes colour only. |
| Text such as "Unlock the power of seamless workflows" | Say what it does: "Send invoices and see who has paid" |
| Invented statistics, logos or testimonials | Real ones, or leave the section out |

### Make it visual

- Every main screen has one dominant visual that carries information: a photo, a map, a chart, a timeline, a real preview. Not decoration.
- Show data as its natural shape. Status over time is a timeline, location is a map, progress is a bar. A table is for comparing rows.
- Use real content while designing: the longest name, a missing photo, 0 items, 10,000 items.
- Images use `next/image` with a real `alt`, a fixed aspect ratio and `sizes`. Never let an image shift the layout.
- For charts, use shadcn `chart`. Colours come from the `--chart-*` tokens. Label lines directly where possible.

### Type, space and colour

- Set all colours, fonts and the radius as tokens in `src/app/globals.css`. Components use `bg-background`, `text-muted-foreground` and so on. **No hex values or `text-gray-500` in components.**
- Replace shadcn's default grey tokens with the colours from the brief, for light and dark. Tint the greys slightly towards the accent.
- Load fonts with `next/font` under the variable name `--font-sans`. The generated layout uses `--font-geist-sans`, which shadcn's stylesheet does not read, so text silently falls back to the browser font.
- Use at most five text sizes per screen, with clear jumps between them. Body text is at least 16 px on reading pages and 14 px in work tools. Lines stay under 70 characters.
- Numbers in tables and counters use `tabular-nums`, right-aligned.
- Space inside a group is clearly smaller than space between groups. Uneven spacing is what makes a page look designed.
- Left-align by default. Centre only short, single messages.

### Icons

We use [Phosphor](https://phosphoricons.com): one family, six weights, so icons can match the weight of the text.

- Client components import from `@phosphor-icons/react`. Server components import from `@phosphor-icons/react/ssr`.
- `regular` by default, `fill` for the selected state, `duotone` only for large empty-state art. One weight per context.
- Sizes: 16 px beside small text, 20 px in buttons and navigation, 32 px and up for empty states.
- An icon must add meaning. If the label alone is as clear, remove the icon.
- Buttons with only an icon need `aria-label`. Decorative icons need `aria-hidden`.
- `shadcn init` also installs `lucide-react`. Do not import it.
- Brand logos come from the brand's own press kit, never from an icon set.

### Motion

- 150 to 200 ms for small changes, up to 300 ms for panels. Ease out when entering.
- Animate only `transform` and `opacity`.
- Motion explains where something came from or went. Respect `prefers-reduced-motion` with Tailwind's `motion-safe:`.

### Words

- Buttons say what happens: "Save project", not "Submit". The dialog title, button and toast use the same verb.
- Errors say what happened and what to do next. No "Oops".
- Sentence case everywhere.

### Accessibility and devices

- Text contrast is at least 4.5:1, and 3:1 for large text and control borders. Check both themes.
- Everything works by keyboard with a visible focus ring. Touch targets are at least 44 px on touch screens. shadcn's buttons and inputs are 32 px high, so add `pointer-coarse:min-h-11` to their base classes in `components/ui`.
- Every input has a visible label. A placeholder is not a label.
- Never show state by colour alone.
- Design at 360 px wide first, then check 768 and 1440. No sideways scrolling.

## 4. Folder structure

```text
src/
  app/                      routes only: page, layout, loading, error, not-found
    (auth)/sign-in/page.tsx
    (app)/projects/page.tsx
  features/
    projects/
      project.schemas.ts      Zod schemas and the types inferred from them
      project.service.ts      query and mutation hooks
      components/             UI used only by this feature
  components/
    ui/                     shadcn files. Do not edit for one page.
    shared/                 our reusable components
  hooks/api/                use-fetch, use-post, use-put, use-patch, use-delete
  lib/api/                  API client and contract types
  config/                   api-endpoints, navigation
  stores/                   Zustand stores
  providers/                app-wide providers
```

- A `page.tsx` renders one feature component. No fetching hooks, no layout markup, no state.
- Imports go one way: `app` → `features` → `components`, `hooks`, `lib`. A feature does not import from another feature's `components`. If two features need it, move it to `components/shared`.
- Files are `kebab-case`. Components are named exports in `PascalCase`. No barrel `index.ts` files: they slow builds and hide cycles.
- Server components are the default. Add `"use client"` to the smallest component that needs state, effects or browser events.

## 5. Where state lives

Pick the first row that fits.

| State | Lives in |
| --- | --- |
| Data from the API | TanStack Query, through the hooks in `hooks/api`. Never copy it into Zustand or `useState`. |
| Filters, search, page, selected tab | The URL, with `nuqs`. Refresh, back and sharing then work. |
| Form input | React Hook Form with a Zod schema |
| Used by one component | `useState` |
| Client state shared across distant components: sidebar, theme choice, multi-step draft | Zustand |

Public pages that need SEO fetch in server components instead of hooks.

```ts
// file: src/stores/ui-store.ts
import { create } from "zustand";

interface UiState {
  isSidebarOpen: boolean;
  toggleSidebar: () => void;
}

export const useUiStore = create<UiState>()((set) => ({
  isSidebarOpen: true,
  toggleSidebar: () => set((state) => ({ isSidebarOpen: !state.isSidebarOpen })),
}));
```

- One small store per concern. Read with a selector, `useUiStore((state) => state.isSidebarOpen)`, so a component re-renders only for what it uses.
- With `persist`, list the saved fields in `partialize`. Never persist tokens or API data.

## 6. App files

```ts
// file: next.config.ts
import type { NextConfig } from "next";

// Local development only. In production nginx sends /api to the backend, so the variable is unset.
const apiOrigin = process.env.API_ORIGIN;

const nextConfig: NextConfig = {
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  compress: false, // nginx compresses
  experimental: { optimizePackageImports: ["@phosphor-icons/react"] },
  turbopack: {
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
  rewrites: async () => (apiOrigin ? [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }] : []),
};

export default nextConfig;
```

Put `API_ORIGIN=http://localhost:4000` in `.env.local`. The browser always calls `/api` on its own origin, so cookies work and CORS is not needed.

```ts
// file: src/lib/api/client.ts
import axios from "axios";

import { createApiRequest } from "./contract";

const http = axios.create({
  baseURL: "/api/v1",
  timeout: 15_000,
  paramsSerializer: { indexes: null }, // status=active&status=paused
});

http.interceptors.response.use(undefined, (error: unknown) => {
  const isExpired = axios.isAxiosError(error) && error.response?.status === 401;
  if (isExpired && !window.location.pathname.startsWith("/sign-in")) {
    // A full page load also clears every cached query of the previous user.
    const next = window.location.pathname + window.location.search;
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/sign-in?next=${encodeURIComponent(next)}`);
  }
  return Promise.reject(error);
});

export const apiRequest = createApiRequest(http);
```

The sign-in page **must** pass `next` through `safeNextPath` from [SECURITY.md](../docs/SECURITY.md) before redirecting. Otherwise a link can send users to another site.

```ts
// file: src/lib/notify.ts
import { toast } from "sonner";

export const notify = {
  success: (message: string) => void toast.success(message),
  error: (message: string) => void toast.error(message),
};
```

```tsx
// file: src/providers/app-providers.tsx
"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { type ReactNode, useState } from "react";

import { Toaster } from "@/components/ui/sonner";
import { ApiError } from "@/lib/api/contract";

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            // A 404 or 403 will not fix itself. Only network and server errors are worth repeating.
            retry: (failures, error) => failures < 2 && error instanceof ApiError && error.isRetryable,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <NuqsAdapter>{children}</NuqsAdapter>
      <Toaster position="bottom-right" />
      <ReactQueryDevtools />
    </QueryClientProvider>
  );
}
```

Wrap `children` with `<AppProviders>` in `src/app/layout.tsx`. The devtools are left out of production builds automatically.

## 7. Reusable components

Search `components/shared` and `components/ui` before writing UI. The second time you need something, move it to `shared`.

| Need | Component |
| --- | --- |
| Button, dialog, select and other primitives | `components/ui`, added with `pnpm dlx shadcn@latest add <name>` |
| Save button with a pending state | `SubmitButton` |
| Text input in a form | `TextField`. Build `SelectField`, `DateField` and others the same way. |
| Nothing to show, or loading failed | `EmptyState`, `ErrorState` |
| Previous and next page | `Pagination` |
| Table with sorting or selection | One shared `DataTable` on `@tanstack/react-table`. Never a second one. |

A shared component takes data and callbacks. It does not fetch, does not know a feature, and accepts `className` only for outer spacing. When it needs a fourth boolean prop, split it.

```tsx
// file: src/components/shared/submit-button.tsx
import { SpinnerGapIcon } from "@phosphor-icons/react";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SubmitButtonProps extends ComponentProps<typeof Button> {
  isPending: boolean;
}

/** Keeps its label and width while saving, so nothing jumps. */
export function SubmitButton({ isPending, disabled, className, children, ...props }: SubmitButtonProps) {
  return (
    <Button
      type="submit"
      disabled={disabled || isPending}
      aria-busy={isPending}
      className={cn("relative", className)}
      {...props}
    >
      <span className={isPending ? "opacity-0" : undefined}>{children}</span>
      {isPending && <SpinnerGapIcon aria-hidden className="absolute animate-spin" />}
    </Button>
  );
}
```

```tsx
// file: src/components/shared/text-field.tsx
"use client";

import type { ComponentProps } from "react";
import { type Control, type FieldPath, type FieldValues, useController } from "react-hook-form";

import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

interface TextFieldProps<TValues extends FieldValues>
  extends Omit<ComponentProps<typeof Input>, "name" | "defaultValue" | "value"> {
  control: Control<TValues>;
  name: FieldPath<TValues>;
  label: string;
  description?: string;
}

export function TextField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  ...props
}: TextFieldProps<TValues>) {
  const { field, fieldState } = useController({ control, name });
  const errorId = `${name}-error`;

  return (
    <Field data-invalid={fieldState.invalid}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Input
        id={name}
        aria-invalid={fieldState.invalid}
        aria-describedby={fieldState.invalid ? errorId : undefined}
        {...props}
        {...field}
      />
      {description && <FieldDescription>{description}</FieldDescription>}
      <FieldError id={errorId} errors={[fieldState.error]} />
    </Field>
  );
}
```

```tsx
// file: src/components/shared/states.tsx
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { ApiError } from "@/lib/api/contract";

interface EmptyStateProps {
  title: string;
  description: string;
  /** Drawn for this product: a small illustration, not a generic icon. */
  art?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, description, art, action }: EmptyStateProps) {
  return (
    <div className="flex max-w-md flex-col items-start gap-2 py-12">
      {art}
      <h2 className="text-lg font-medium">{title}</h2>
      <p className="text-muted-foreground">{description}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  return (
    <div role="alert" className="flex max-w-md flex-col items-start gap-2 py-12">
      <h2 className="text-lg font-medium">This didn&apos;t load</h2>
      <p className="text-muted-foreground">{error.message}</p>
      {error.requestId && <p className="text-sm text-muted-foreground">Reference: {error.requestId}</p>}
      <Button variant="outline" className="mt-3" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
```

```tsx
// file: src/components/shared/pagination.tsx
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";

import { Button } from "@/components/ui/button";
import type { PageMetadata } from "@/lib/api/contract";

interface PaginationProps {
  metadata: PageMetadata;
  onPageChange: (page: number) => void;
}

export function Pagination({ metadata: { page, totalPages, total }, onPageChange }: PaginationProps) {
  if (totalPages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center gap-2 pt-4 text-sm tabular-nums">
      <p className="mr-auto text-muted-foreground">
        Page {page} of {totalPages} ({total} in total)
      </p>
      <Button variant="outline" size="icon" aria-label="Previous page" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
        <CaretLeftIcon />
      </Button>
      <Button variant="outline" size="icon" aria-label="Next page" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
        <CaretRightIcon />
      </Button>
    </nav>
  );
}
```

## 8. A complete feature

The schemas and the service are in section 5 of the contract. This is the UI on top of them. It shows structure and behaviour; its look comes from your brief.

```tsx
// file: src/app/projects/page.tsx
import type { Metadata } from "next";
import { Suspense } from "react";

import { ProjectList, ProjectListSkeleton } from "@/features/projects/components/project-list";

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage() {
  // Reading the URL in a client component needs a Suspense boundary.
  return (
    <Suspense fallback={<ProjectListSkeleton />}>
      <ProjectList />
    </Suspense>
  );
}
```

```tsx
// file: src/features/projects/components/project-list.tsx
"use client";

import { debounce, parseAsInteger, parseAsString, useQueryStates } from "nuqs";

import { Pagination } from "@/components/shared/pagination";
import { EmptyState, ErrorState } from "@/components/shared/states";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";

import { useGetProjects } from "../project.service";
import { ProjectFormDialog } from "./project-form-dialog";

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

export function ProjectList() {
  const [filters, setFilters] = useQueryStates({
    page: parseAsInteger.withDefault(1),
    q: parseAsString.withDefault(""),
  });
  const { data, error, isPending, isPlaceholderData, refetch } = useGetProjects(filters);

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-4 pb-6">
        <h1 className="mr-auto text-2xl font-semibold tracking-tight">Projects</h1>
        <Input
          type="search"
          aria-label="Search projects"
          placeholder="Search by name"
          className="order-last w-full sm:order-none sm:w-56"
          value={filters.q}
          onChange={(event) =>
            void setFilters({ q: event.target.value, page: 1 }, { limitUrlUpdates: debounce(300) })
          }
        />
        <ProjectFormDialog />
      </header>

      {isPending ? (
        <ProjectRowsSkeleton />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : data.data.length === 0 ? (
        filters.q ? (
          <EmptyState title={`Nothing matches “${filters.q}”`} description="Check the spelling or search for part of the name." />
        ) : (
          <EmptyState title="No projects yet" description="A project groups the work, files and people for one client." />
        )
      ) : (
        <>
          <ul className={isPlaceholderData ? "divide-y opacity-60" : "divide-y"}>
            {data.data.map((project) => (
              <li key={project.id} className="flex items-baseline gap-4 py-3">
                <span className="min-w-0 flex-1 truncate font-medium">{project.name}</span>
                <span className="text-sm text-muted-foreground capitalize">{project.status}</span>
                <time dateTime={project.createdAt} className="text-sm text-muted-foreground tabular-nums">
                  {dateFormat.format(new Date(project.createdAt))}
                </time>
              </li>
            ))}
          </ul>
          {data.metadata && <Pagination metadata={data.metadata} onPageChange={(page) => void setFilters({ page })} />}
        </>
      )}
    </main>
  );
}

/** Same heights as the real rows, so nothing moves when they arrive. */
function ProjectRowsSkeleton() {
  return (
    <div role="status" aria-label="Loading projects" className="divide-y">
      {Array.from({ length: 8 }, (_, row) => (
        <div key={row} className="py-3">
          <Skeleton className="h-6 w-full" />
        </div>
      ))}
    </div>
  );
}

export function ProjectListSkeleton() {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8">
      <Skeleton className="mb-6 h-8 w-40" />
      <ProjectRowsSkeleton />
    </main>
  );
}
```

```tsx
// file: src/features/projects/components/project-form-dialog.tsx
"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { PlusIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { useForm } from "react-hook-form";

import { SubmitButton } from "@/components/shared/submit-button";
import { TextField } from "@/components/shared/text-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { applyFieldErrors } from "@/lib/api/apply-field-errors";

import { type ProjectFormValues, projectFormSchema } from "../project.schemas";
import { useCreateProject } from "../project.service";

export function ProjectFormDialog() {
  const [isOpen, setIsOpen] = useState(false);
  const createProject = useCreateProject();
  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: { name: "" },
  });

  const handleSubmit = form.handleSubmit((values) =>
    createProject.mutate(values, {
      onSuccess: () => {
        setIsOpen(false);
        form.reset();
      },
      onError: (error) => applyFieldErrors(form, error),
    }),
  );

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogTrigger render={<Button />}>
        <PlusIcon aria-hidden /> New project
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New project</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="grid gap-6">
          <TextField control={form.control} name="name" label="Name" autoComplete="off" />
          <DialogFooter>
            <SubmitButton isPending={createProject.isPending}>Create project</SubmitButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

Every screen that loads data handles all five states: **loading, error, empty, no search results, and content.**

Forms:

- The Zod schema is the only source of the type: `z.infer`. Its messages tell the user what to do.
- The server validates again. `applyFieldErrors` puts its messages under the inputs.
- Disable the submit button only while saving, not while the form is invalid. People need to press it to see what is wrong.
- Destructive actions use `AlertDialog` and name the thing: "Delete Website?" with the button "Delete project".

## 9. Security and speed

- Only `NEXT_PUBLIC_` variables reach the browser. Everything with that prefix is public.
- Never use `dangerouslySetInnerHTML` with content from users.
- Hiding a button is not access control. The API checks every request.
- Budgets on a mid-range phone: largest content visible under 2.5 s, response to input under 200 ms, layout shift under 0.1.
- Load heavy client-only parts such as editors, maps and charts with `next/dynamic`.
- Do not write `useMemo` or `useCallback` by habit. Measure first, or turn on the React Compiler.

## 10. Before you finish

- [ ] `pnpm lint` and `pnpm build` pass
- [ ] Looked at in a browser at 360, 768 and 1440 px, in light and dark
- [ ] All five states seen, not only the happy one
- [ ] Used once with the keyboard only
- [ ] Compared with the "do not ship these" table
- [ ] Would someone recognise this product with the logo covered? If not, return to the brief.
- [ ] No duplicate of an existing shared component
- [ ] No `any`, no hex colours, no URLs outside `api-endpoints.ts`
