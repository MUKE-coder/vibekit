# The CRUD path, end to end

Read this when building the first list-and-detail feature in a project, or when
a second one is about to be written differently from the first.

Every rule needed for a cloud-synced CRUD feature already exists: Prisma v7,
Route Handlers, shared Zod, React Query, `withCache`, server-side pagination.
They are in five different places, so assembling them is a judgement call made
fresh each time, and two features in one codebase end up disagreeing. This is
the assembled version: one entity, every layer, in the order you build them.

The entity here is `Contact`, chosen because it exercises the whole data path
(search, filter, pagination, create, edit, delete, optimistic update) with no
domain complexity to explain. Substitute your own and the shape holds.

A note on names: the primitives are `withCache` and `invalidateCache`, from
`cache-redis`. There is no `getCachedOrFetch` or `invalidateTag`.

## What to install first

```bash
pnpm dlx shadcn@latest add MUKE-coder/vibekit/db
pnpm dlx shadcn@latest add MUKE-coder/vibekit/zod-schemas
pnpm dlx shadcn@latest add MUKE-coder/vibekit/parse-form-data
pnpm dlx shadcn@latest add MUKE-coder/vibekit/query-keys
pnpm dlx shadcn@latest add MUKE-coder/vibekit/cache-redis
pnpm dlx shadcn@latest add MUKE-coder/vibekit/api-client
pnpm dlx shadcn@latest add MUKE-coder/vibekit/use-paginated-query
pnpm dlx shadcn@latest add MUKE-coder/vibekit/use-optimistic-mutation
pnpm dlx shadcn@latest add MUKE-coder/vibekit/seed-factory
```

Nine commands, and they are the reason this document is short: none of the code
below is infrastructure.

## 1. The schema

```prisma
// prisma/schema.prisma
model Contact {
  id        String        @id @default(cuid())
  userId    String
  name      String
  email     String
  company   String?
  status    ContactStatus @default(ACTIVE)
  createdAt DateTime      @default(now())
  updatedAt DateTime      @updatedAt

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  // The index is not optional. Every list query below filters on userId and
  // orders by createdAt, so without this the database sorts the whole table
  // on every page of every request.
  @@index([userId, createdAt])
  // Search filters on name and email. Add a trigram or full-text index when
  // the table passes a few thousand rows: `contains` cannot use a b-tree.
  @@unique([userId, email])
}

enum ContactStatus {
  ACTIVE
  ARCHIVED
}
```

`@@unique([userId, email])` rather than `@unique` on email alone: two different
users may each know the same person. A global unique constraint here is a
cross-tenant bug that presents as a confusing validation error.

## 2. Shared validation

One file, imported by the route handler and the form. This is the piece that
most often gets duplicated, and then the client accepts what the server
rejects.

```ts
// lib/validations/contact.ts
import { z } from "zod";

export const contactStatus = z.enum(["ACTIVE", "ARCHIVED"]);

export const createContactSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  company: z.string().trim().max(120).optional().or(z.literal("")),
  status: contactStatus.default("ACTIVE"),
});

/** Every field optional, but at least one present: a PATCH of nothing is a bug. */
export const updateContactSchema = createContactSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: "Nothing to update",
  });

/**
 * The list query. Coerced because searchParams are always strings, and
 * capped because `limit` arrives from a URL: without the max, anyone can ask
 * for the entire table in one request.
 */
export const listContactsSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  status: contactStatus.optional(),
  sort: z.enum(["createdAt", "name"]).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
});

export type CreateContact = z.infer<typeof createContactSchema>;
export type UpdateContact = z.infer<typeof updateContactSchema>;
export type ListContacts = z.infer<typeof listContactsSchema>;

export type ContactDTO = {
  id: string;
  name: string;
  email: string;
  company: string | null;
  status: "ACTIVE" | "ARCHIVED";
  createdAt: string;
};

export type Paginated<T> = {
  data: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};
```

## 3. The list and create handler

```ts
// app/api/contacts/route.ts
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { withCache, invalidateCache } from "@/lib/cache-redis";
import {
  createContactSchema,
  listContactsSchema,
  type ContactDTO,
  type Paginated,
} from "@/lib/validations/contact";

const SELECT = {
  id: true,
  name: true,
  email: true,
  company: true,
  status: true,
  createdAt: true,
} as const;

const toDTO = (row: {
  id: string;
  name: string;
  email: string;
  company: string | null;
  status: "ACTIVE" | "ARCHIVED";
  createdAt: Date;
}): ContactDTO => ({ ...row, createdAt: row.createdAt.toISOString() });

export async function GET(request: Request) {
  const user = await requireAuth();

  const url = new URL(request.url);
  const parsed = listContactsSchema.safeParse(
    Object.fromEntries(url.searchParams),
  );
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid query", issues: parsed.error.flatten().fieldErrors },
      { status: 422 },
    );
  }

  const { page, limit, search, status, sort, order } = parsed.data;

  // The cache key carries the user AND every parameter that changes the
  // result. Leave one out and a filtered page is served to an unfiltered
  // request, or worse, one user's rows to another. The userId is first so a
  // single user's lists can be invalidated with one wildcard.
  const key = `contacts:list:${user.id}:${page}:${limit}:${search ?? ""}:${status ?? ""}:${sort}:${order}`;

  const result = await withCache<Paginated<ContactDTO>>(key, 30, async () => {
    const where = {
      userId: user.id,
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { email: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    // One round trip for both. Two awaits here would be two round trips, and
    // the count can disagree with the page if a write lands between them.
    const [rows, total] = await db.$transaction([
      db.contact.findMany({
        where,
        select: SELECT,
        orderBy: { [sort]: order },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.contact.count({ where }),
    ]);

    return {
      data: rows.map(toDTO),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  });

  return NextResponse.json(result);
}

export async function POST(request: Request) {
  const user = await requireAuth();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected JSON" }, { status: 400 });
  }

  const parsed = createContactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid contact", issues: parsed.error.flatten().fieldErrors },
      { status: 422 },
    );
  }

  try {
    const created = await db.contact.create({
      // userId comes from the session, never from the body. Spreading the
      // parsed body over a userId would let a caller set it themselves.
      data: { ...parsed.data, company: parsed.data.company || null, userId: user.id },
      select: SELECT,
    });

    await invalidateCache(`contacts:list:${user.id}:*`);
    return NextResponse.json(toDTO(created), { status: 201 });
  } catch (err) {
    // P2002 is the unique constraint. Reported as a field error so the form
    // can point at the email box instead of showing a toast.
    if ((err as { code?: string }).code === "P2002") {
      return NextResponse.json(
        { error: "Invalid contact", issues: { email: ["You already have a contact with this email"] } },
        { status: 409 },
      );
    }
    throw err;
  }
}
```

## 4. The detail handler

```ts
// app/api/contacts/[id]/route.ts
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { invalidateCache, withCache } from "@/lib/cache-redis";
import { updateContactSchema } from "@/lib/validations/contact";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const user = await requireAuth();
  const { id } = await params;          // Next 15+ : params is a promise

  const contact = await withCache(`contacts:detail:${user.id}:${id}`, 60, () =>
    // userId in the WHERE, not checked after the read. `findFirst` with both
    // means another user's id returns nothing, rather than returning a row
    // this code then has to remember to compare.
    db.contact.findFirst({ where: { id, userId: user.id } }),
  );

  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(contact);
}

export async function PATCH(request: Request, { params }: Ctx) {
  const user = await requireAuth();
  const { id } = await params;

  const parsed = updateContactSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update", issues: parsed.error.flatten().fieldErrors },
      { status: 422 },
    );
  }

  // updateMany, not update: it takes a full WHERE, so the ownership check and
  // the write are one statement. `update` only accepts a unique field, which
  // forces a read-then-write with a window between them.
  const { count } = await db.contact.updateMany({
    where: { id, userId: user.id },
    data: parsed.data,
  });

  if (count === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await invalidateCache(
    `contacts:detail:${user.id}:${id}`,
    `contacts:list:${user.id}:*`,
  );

  const updated = await db.contact.findFirst({ where: { id, userId: user.id } });
  return NextResponse.json(updated);
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const user = await requireAuth();
  const { id } = await params;

  const { count } = await db.contact.deleteMany({ where: { id, userId: user.id } });
  if (count === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await invalidateCache(
    `contacts:detail:${user.id}:${id}`,
    `contacts:list:${user.id}:*`,
  );
  return new NextResponse(null, { status: 204 });
}
```

## 5. The client hooks

```ts
// hooks/use-contacts.ts
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type {
  ContactDTO,
  CreateContact,
  ListContacts,
  Paginated,
  UpdateContact,
} from "@/lib/validations/contact";

/**
 * The key factory. Every hook below derives its key from here, which is what
 * makes invalidation reliable: a hand-written key in one hook and a different
 * hand-written key in another is the usual reason a list does not refresh.
 */
export const contactKeys = {
  all: ["contacts"] as const,
  list: (params: Partial<ListContacts>) => ["contacts", "list", params] as const,
  detail: (id: string) => ["contacts", "detail", id] as const,
};

export function useContacts(params: Partial<ListContacts>) {
  return useQuery({
    queryKey: contactKeys.list(params),
    queryFn: () =>
      api.get<Paginated<ContactDTO>>(
        `/api/contacts?${new URLSearchParams(
          Object.entries(params)
            .filter(([, v]) => v !== undefined && v !== "")
            .map(([k, v]) => [k, String(v)]),
        )}`,
      ),
    // The previous page stays on screen while the next one loads, instead of
    // the table collapsing to a skeleton on every page change.
    placeholderData: (previous) => previous,
  });
}

export function useContact(id: string) {
  return useQuery({
    queryKey: contactKeys.detail(id),
    queryFn: () => api.get<ContactDTO>(`/api/contacts/${id}`),
    enabled: Boolean(id),
  });
}

export function useCreateContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateContact) => api.post<ContactDTO>("/api/contacts", input),
    // No optimistic insert: the server assigns the id and the row's position
    // depends on the active sort, so a guess here would jump when it settles.
    onSuccess: () => qc.invalidateQueries({ queryKey: contactKeys.all }),
  });
}

export function useUpdateContact(id: string) {
  const qc = useQueryClient();

  return useMutation({
    mutationFn: (input: UpdateContact) =>
      api.patch<ContactDTO>(`/api/contacts/${id}`, input),

    // This is the Doherty threshold in practice: the edit shows instantly
    // rather than after a round trip.
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: contactKeys.detail(id) });
      const previous = qc.getQueryData<ContactDTO>(contactKeys.detail(id));
      if (previous) {
        qc.setQueryData<ContactDTO>(contactKeys.detail(id), { ...previous, ...input });
      }
      // Returned, not stored in a ref: the rollback needs the value that was
      // current when THIS mutation started, and two edits can overlap.
      return { previous };
    },

    onError: (_err, _input, context) => {
      if (context?.previous) {
        qc.setQueryData(contactKeys.detail(id), context.previous);
      }
    },

    // onSettled, not onSuccess: after a failure the optimistic value has been
    // rolled back to something that may also be stale, so both paths refetch.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: contactKeys.detail(id) });
      void qc.invalidateQueries({ queryKey: ["contacts", "list"] });
    },
  });
}

export function useDeleteContact() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del(`/api/contacts/${id}`),
    onSettled: () => qc.invalidateQueries({ queryKey: contactKeys.all }),
  });
}
```

## 6. The eight states

A list has more states than "has rows", and the ones that get skipped are the
ones users hit first. All of them, in one component:

```tsx
// app/(dashboard)/contacts/contacts-table.tsx
"use client";

import { useState } from "react";
import { useContacts } from "@/hooks/use-contacts";
import { useDebouncedValue } from "@/hooks/use-debounced-query";

export function ContactsTable() {
  const [page, setPage] = useState(1);
  const [rawSearch, setRawSearch] = useState("");
  const search = useDebouncedValue(rawSearch, 300);

  const { data, isPending, isError, error, refetch, isFetching } = useContacts({
    page,
    search,
  });

  // 1. First load. A skeleton shaped like the table, not a spinner: the layout
  //    does not move when the rows arrive.
  if (isPending) return <ContactsSkeleton rows={10} />;

  // 2. Failed. Says what broke and offers the retry, rather than an empty table
  //    that reads as "you have no contacts".
  if (isError) {
    return (
      <ErrorState
        title="Could not load contacts"
        detail={error instanceof Error ? error.message : undefined}
        onRetry={() => refetch()}
      />
    );
  }

  // 3. Genuinely empty, versus 4. filtered to nothing. Different problems and
  //    different fixes, so never the same screen.
  if (data.total === 0 && !search) {
    return (
      <EmptyState
        title="No contacts yet"
        body="Add your first contact and it will show up here."
        action={{ label: "Add contact", href: "/contacts/new" }}
      />
    );
  }

  if (data.data.length === 0) {
    return (
      <NoResultsState query={search} onClear={() => { setRawSearch(""); setPage(1); }} />
    );
  }

  return (
    <div>
      <SearchInput
        value={rawSearch}
        onChange={(v) => { setRawSearch(v); setPage(1); }}
      />

      {/* 5. Refetching with rows on screen: a quiet indicator, never a
          skeleton. placeholderData keeps the old page visible. */}
      <table data-busy={isFetching}>{/* rows */}</table>

      {/* 6. Paginated server-side, so the control reflects the server's count. */}
      <Pagination
        page={data.page}
        totalPages={data.totalPages}
        onChange={setPage}
      />
    </div>
  );
}
```

The remaining two states live on the row and the form: **7. saving**, where the
optimistic value is on screen and the row is marked pending, and **8. failed to
save**, where the rollback has happened and the user is told, because a silent
revert looks like the app ate the edit.

Resetting `page` to 1 on every search change is not a detail. Without it,
searching while on page 4 asks for page 4 of a shorter result set and renders
an empty table, which reads as "no matches" for a query that has plenty.

## 7. The seed

```ts
// prisma/seed.ts
import { db } from "@/lib/db";

async function main() {
  const userId = process.env.SEED_USER_ID;
  if (!userId) throw new Error("Set SEED_USER_ID to an existing user's id");

  await db.contact.deleteMany({ where: { userId } });

  await db.contact.createMany({
    data: [
      // The ordinary one, so the happy path is visible.
      { userId, name: "Amina Nakato", email: "amina@example.com", company: "Bright Lane" },
      // No company: every column that can be null should be null in the seed.
      { userId, name: "Tom Okello", email: "tom@example.com", company: null },
      // Long enough to wrap or truncate. This is the record that finds a
      // broken table layout.
      {
        userId,
        name: "Dr. Christabel Nankunda-Byaruhanga the Third",
        email: "christabel.nankunda.byaruhanga@a-very-long-domain-name.example.com",
        company: "Nankunda, Byaruhanga & Partners Consulting Group Limited",
      },
      // Archived, so the status filter has something to filter.
      { userId, name: "Grace Atim", email: "grace@example.com", status: "ARCHIVED" },
      // Leading punctuation and casing, which sorts differently than expected.
      { userId, name: "'t Hooft, Jan", email: "jan@example.com", company: "ijk" },
      // Enough rows to force a second page at limit 20.
      ...Array.from({ length: 24 }, (_, i) => ({
        userId,
        name: `Contact ${String(i + 1).padStart(2, "0")}`,
        email: `contact${i + 1}@example.com`,
        company: i % 3 === 0 ? null : `Company ${i + 1}`,
      })),
    ],
  });

  console.log(`seeded ${await db.contact.count({ where: { userId } })} contacts`);
}

main().finally(() => db.$disconnect());
```

Five deliberate records and then bulk. The five are the ones worth having: they
are the states a layout breaks on, and seeding thirty tidy rows proves only
that tidy rows work.

## What to check before calling it done

- [ ] `pnpm build` passes
- [ ] The list renders with rows, with none, and with a search that matches none
- [ ] A second page loads and the page resets to 1 when the search changes
- [ ] An edit appears instantly, and reverts visibly when the server rejects it
- [ ] Another user's id in the URL returns 404, not someone else's row
- [ ] The cache key changes when any filter changes: change one, confirm the result does
- [ ] `limit=100000` is refused
