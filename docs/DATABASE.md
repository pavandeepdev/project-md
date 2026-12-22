# Database design guide

How we design a PostgreSQL database: start from real data, write the complete user story, and only then draw tables. The code side (TypeORM, migrations, transactions) is in section 5 of [BACKEND.md](../backend/BACKEND.md).

**Instructions for coding agents:** do not create a table or an entity until sections 1 and 2 are filled in for this project, in a file named `DATA_STORY.md`. If there is no real data, ask for it. Never make up sample data and present it as real. If the user has none yet, write down the assumptions, mark them as assumptions, and get them confirmed.

## 1. Collect real data

A schema designed from imagination fits imaginary data. Collect what the business uses today:

- Spreadsheets, paper forms, invoices, receipts, exports from the old system
- Messages in which people place orders, complain or ask for changes
- Reports that somebody makes every week or month

Get at least 20 real records, and ask explicitly for the awkward ones: the cancelled one, the corrected one, the largest one, the one nobody could enter properly.

**Protect the people in it.** Real records contain personal data. Keep the originals out of git, chat tools and AI prompts. Replace names, phone numbers, emails, addresses and ID numbers first, but keep the shape: the same length, the same spelling mistakes, the same gaps, the same duplicates. The shape is what the design needs.

Then fill in one row per column of the source:

| Question | Why it matters |
| --- | --- |
| What does it mean, in the user's words? | Becomes the column name |
| Is it ever empty? What does empty mean? | `NOT NULL` or not |
| Which values occur? What is the smallest, largest, longest? | Type and `CHECK` |
| Can two records have the same value? | `UNIQUE` |
| Can it change later? Must the old value stay visible? | Copy or history |
| Is it typed in, or calculated from something else? | Calculated values are not stored |
| Who may see it, and when must it be deleted? | Access and retention |

## 2. Write the complete user story

One story covers one piece of work from its first event to its last, including everything that goes wrong. "As a user I want to create an order" is not enough: it says nothing about price changes, part payments or cancellations, and those decide the tables.

Copy this into `DATA_STORY.md`, once per story:

```md
# Story: <what gets done, from first to last event>

**People:** who takes part, and what each may see and do
**Starts when:** ...
**Ends when:** ...

## Steps
1. <Person> does <action>. The system records <facts>. The person sees <result>.

## What goes wrong
- Entered wrong, noticed later:
- Cancelled halfway:
- Done twice, by a double tap or a repeated request:
- Two people act at the same time:
- Something referred to is changed or deleted later:

## Rules
- "<A sentence that must always be true>" (source: <record or person>)

## Questions the data must answer
- <Screen or report>: filtered by ..., sorted by ..., how often, how fast

## Volume
- <Thing>: how many now, how many per month, kept for how long

## Open questions
- ...
```

Read the story aloud to a person who does the work. They will correct it. That correction costs minutes now and a migration later.

## 3. From story to tables

1. **Nouns that are created, changed and looked up by themselves become tables.** An adjective is a column.
2. **Verbs with their own date, person or amount become tables too.** "Pays" is a `payments` table, not a `paid` column, as soon as somebody can pay in two parts.
3. **"Has many" is a foreign key on the many side. "Many to many" is a table in between**, named after what it means (`order_items`, `memberships`).
4. **Every rule becomes a constraint** where PostgreSQL can express it. Application checks give friendly messages; constraints stay true when two requests arrive together.
5. **Every question becomes a query**, and the queries decide the indexes.
6. **Walk each step and each thing that goes wrong through the tables.** If a step has nowhere to store its facts, the design is not finished.
7. **Insert the real records.** Any record that does not fit is either a mistake in the design or a rule nobody mentioned.

## 4. Worked example

The records below are invented for this guide. They show the kind of mess that real ones contain.

**The source:** the order sheet of a small wholesaler.

| Date | Customer | Phone | Items | Total | Paid | Taken by | Note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 3/11 | Green Leaf Cafe | 020 7946 0011 | 10 x rice 5kg, 2 x oil | 145.00 | 145.00 | Mina | |
| 4/11 | green leaf café | +44 20 7946 0011 | 4 x rice 5kg | 50.00 | 20 + 30 | Mina | rice now 12.50 |
| 5/11 | Corner Deli | 020 7946 0022 | 6 x oil | 60.00 | | Theo | pays end of month |
| 5/11 | Corner Deli | 020 7946 0022 | 6 x oil | 60.00 | | Mina | entered twice, cancel |

**What the sheet teaches**

| Seen in the data | Decision |
| --- | --- |
| One customer, two spellings, one phone number | `customers.phone` in international format, unique |
| "rice now 12.50" | The order line keeps the price it was sold at |
| "20 + 30" | `payments` is a table |
| Empty "Paid" with "pays end of month" | `due_on` on the order; unpaid is calculated |
| Order entered twice | An idempotency key, plus cancelling with a reason |
| `3/11` could be 3 November or 11 March | Real date types; ask, never guess |
| "Taken by" | `created_by` points to a user |

**The story**

> Mina takes a phone order. She finds the customer by phone number or adds them. She picks products; the system shows today's price and what is in stock, and gives the order a number to read out. Stock goes down at once, so Theo cannot sell the same bags. The customer pays now, later or in parts. If the order was a mistake, Mina cancels it with a reason and the stock comes back; the order stays visible. On Monday Theo calls everyone whose payment is overdue.

**The tables**

```mermaid
erDiagram
  users ||--o{ orders : takes
  customers ||--o{ orders : places
  orders ||--|{ order_items : contains
  products ||--o{ order_items : "is sold as"
  orders ||--o{ payments : "is paid by"
```

```sql
-- file: schema.sql
-- The design. In a project, TypeORM entities produce this through a migration.
-- "users" already exists: see BACKEND.md.
CREATE TABLE customers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL CONSTRAINT customers_name_check CHECK (length(trim(name)) BETWEEN 1 AND 200),
  phone      text NOT NULL CONSTRAINT customers_phone_check CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE UNIQUE INDEX customers_phone_unique ON customers (phone) WHERE deleted_at IS NULL;

CREATE TABLE products (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku         text NOT NULL,
  name        text NOT NULL,
  price_minor bigint NOT NULL CONSTRAINT products_price_check CHECK (price_minor >= 0), -- pence, cents
  stock       integer NOT NULL DEFAULT 0 CONSTRAINT products_stock_check CHECK (stock >= 0),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz -- no longer sold; old orders still point here
);
CREATE UNIQUE INDEX products_sku_unique ON products (sku) WHERE deleted_at IS NULL;

CREATE TABLE orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number          bigint GENERATED ALWAYS AS IDENTITY CONSTRAINT orders_number_unique UNIQUE, -- may have gaps
  customer_id     uuid NOT NULL CONSTRAINT orders_customer_fk REFERENCES customers ON DELETE RESTRICT,
  created_by      uuid NOT NULL CONSTRAINT orders_created_by_fk REFERENCES users ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL, -- made by the client, once per filled-in form
  currency        char(3) NOT NULL CONSTRAINT orders_currency_check CHECK (currency ~ '^[A-Z]{3}$'),
  due_on          date NOT NULL,
  cancelled_at    timestamptz,
  cancel_reason   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  CONSTRAINT orders_idempotency_unique UNIQUE (created_by, idempotency_key),
  CONSTRAINT orders_cancel_check CHECK ((cancelled_at IS NULL) = (cancel_reason IS NULL))
);
CREATE INDEX orders_customer_created_index ON orders (customer_id, created_at DESC);
CREATE INDEX orders_due_index ON orders (due_on) WHERE cancelled_at IS NULL AND deleted_at IS NULL;

CREATE TABLE order_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id         uuid NOT NULL CONSTRAINT order_items_order_fk REFERENCES orders ON DELETE CASCADE,
  product_id       uuid NOT NULL CONSTRAINT order_items_product_fk REFERENCES products ON DELETE RESTRICT,
  product_name     text NOT NULL,   -- as sold
  unit_price_minor bigint NOT NULL CONSTRAINT order_items_price_check CHECK (unit_price_minor >= 0), -- as sold
  quantity         integer NOT NULL CONSTRAINT order_items_quantity_check CHECK (quantity > 0),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
CREATE UNIQUE INDEX order_items_order_product_unique ON order_items (order_id, product_id) WHERE deleted_at IS NULL;
CREATE INDEX order_items_product_index ON order_items (product_id);

CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL CONSTRAINT payments_order_fk REFERENCES orders ON DELETE RESTRICT,
  amount_minor    bigint NOT NULL CONSTRAINT payments_amount_check CHECK (amount_minor <> 0), -- negative is a refund
  idempotency_key uuid NOT NULL CONSTRAINT payments_idempotency_unique UNIQUE,
  paid_at         timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);
CREATE INDEX payments_order_index ON payments (order_id);
```

**Step: take the order.** One transaction, written here for `psql`; in the app it is a `dataSource.transaction`. The `UPDATE` checks and takes the stock in one statement, so two people cannot both sell the last bag. If it changes no row, roll back and answer 409. With several products, always update them in the same order (by `id`), or two orders can block each other.

```sql
-- file: take-order.sql
BEGIN;
INSERT INTO orders (customer_id, created_by, idempotency_key, currency, due_on)
VALUES (:'customer', :'user', :'key', 'GBP', :'due') RETURNING id AS order_id \gset

WITH taken AS (
  UPDATE products SET stock = stock - :quantity, updated_at = now()
  WHERE id = :'product' AND stock >= :quantity AND deleted_at IS NULL
  RETURNING id, name, price_minor
), line AS (
  INSERT INTO order_items (order_id, product_id, product_name, unit_price_minor, quantity)
  SELECT :'order_id', id, name, price_minor, :quantity FROM taken
  RETURNING 1
)
SELECT count(*) = 1 AS in_stock FROM line \gset
\if :in_stock
  COMMIT;
\else
  ROLLBACK;
\endif
```

A repeated request breaks `orders_idempotency_unique`. Answer it with the order that already exists, not with an error.

**Step: cancel it.** The condition `cancelled_at IS NULL` returns the stock only once, even if two people cancel at the same moment. Money already received is paid back with a negative payment.

```sql
-- file: cancel-order.sql
WITH cancelled AS (
  UPDATE orders SET cancelled_at = now(), cancel_reason = :'reason', updated_at = now()
  WHERE id = :'order' AND cancelled_at IS NULL AND deleted_at IS NULL
  RETURNING id
)
UPDATE products p SET stock = p.stock + i.quantity, updated_at = now()
FROM order_items i JOIN cancelled ON cancelled.id = i.order_id
WHERE p.id = i.product_id AND i.deleted_at IS NULL;
```

**Question: who do we call on Monday?** Total, paid and overdue are calculated, so they can never disagree with the lines and payments.

```sql
-- file: overdue.sql
SELECT o.number, c.name, c.phone, o.due_on, t.total - p.paid AS open_minor, o.currency
FROM orders o
JOIN customers c ON c.id = o.customer_id
CROSS JOIN LATERAL (
  SELECT coalesce(sum(quantity * unit_price_minor), 0) AS total FROM order_items WHERE order_id = o.id AND deleted_at IS NULL
) t
CROSS JOIN LATERAL (
  SELECT coalesce(sum(amount_minor), 0) AS paid FROM payments WHERE order_id = o.id AND deleted_at IS NULL
) p
WHERE o.cancelled_at IS NULL AND o.deleted_at IS NULL AND o.due_on < current_date AND t.total > p.paid
ORDER BY o.due_on, o.number
LIMIT 50;
```

Each sum has its own subquery. Joining items and payments in one query multiplies the rows and gives wrong totals.

## 5. Rules for tables and columns

**Names:** tables are plural, columns singular, all `snake_case`, in the user's own words. A date is `due_on`, a moment `paid_at`, a yes/no `is_public`. Put the unit in the name: `weight_grams`, `price_minor`.

| Data | Type | Not |
| --- | --- | --- |
| ID | `uuid`. For large tables on PostgreSQL 18 or later, default `uuidv7()`: it sorts by time and keeps the index compact | A counter in a URL, which reveals your volume |
| Text | `text` plus a `CHECK` on length | `varchar(255)` out of habit |
| Money | `bigint` in minor units, plus a currency column | `float`, which cannot hold 0.10 exactly |
| Measured decimals | `numeric` | `float`, if amounts must add up |
| Moment | `timestamptz` | `timestamp`, which loses the time zone |
| Calendar day (birthday, due date) | `date` | `timestamptz`, which shifts by a day |
| Future appointment | Local time plus a zone name such as `Europe/London` | Only UTC: it is wrong once the clock rules change |
| Phone, postcode, account number | `text` | A number, which drops the leading zero |
| Fixed set of values | Enum | Free text |
| Set of values that users edit | Its own table | Enum |
| Data whose shape you do not control | `jsonb` | `jsonb` for fields you filter, sort or validate |
| Files | Object storage; the key in the database | `bytea` |

**Rules**

- Every column is `NOT NULL` unless empty has a meaning you can say aloud.
- Every reference has a foreign key. Choose `ON DELETE` on purpose: `CASCADE` for parts of a whole, `RESTRICT` for anything with money or history.
- Store each fact once. Copy it only when the copy means something different, such as the price at the time of sale.
- Store a calculated value only after measuring that calculating it is too slow, and write down what keeps it correct.
- No comma-separated lists, no `phone1`/`phone2`, no `type` plus `target_id` pair that a foreign key cannot check.
- Prefer a moment to a flag: `cancelled_at` also answers "since when".
- Records of money or law are never changed or deleted, not even softly. Correct them with a new row.
- **Every table has `created_at`, `updated_at` and `deleted_at`.** Deleting fills in `deleted_at`; the row stays.
- Every query filters on `deleted_at IS NULL`. TypeORM adds this to reads, but not to updates or raw SQL: see section 5 of [BACKEND.md](../backend/BACKEND.md).
- Unique rules are partial, so a deleted row does not block its phone number or SKU: `CREATE UNIQUE INDEX ... WHERE deleted_at IS NULL`. Idempotency keys stay unique for good, or a repeated request could create a deleted order again.
- Foreign keys do not notice a soft delete. The code decides what happens to the children, in the same transaction.
- `deleted_at` is not a business state. A cancelled order has `cancelled_at` and stays visible.
- If several customers' companies share the database, every table holds `organization_id`, it comes first in the indexes, and every query filters by it. Refer to `(organization_id, id)` in foreign keys, so a row cannot point into another company.
- Personal data: store only what a step in the story uses, and decide when it is deleted. See section 12 of [SECURITY.md](SECURITY.md).

**In TypeORM** most of these rules have a decorator, and the names stay yours. Write the rest, such as a `DESC` index, by hand in the migration. `bigint` arrives in JavaScript as a string, so convert it in one place:

```ts
// file: src/modules/products/product.entity.ts
import {
  Check,
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Safe up to 90 trillion in major units. */
const minorUnits = { to: (value: unknown) => value, from: (value: string | null) => (value === null ? null : Number(value)) };

@Entity('products')
@Index('products_sku_unique', ['sku'], { unique: true, where: '"deleted_at" IS NULL' })
@Check('products_price_check', '"price_minor" >= 0')
@Check('products_stock_check', '"stock" >= 0')
export class Product {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('text', { name: 'sku' })
  sku: string;

  @Column('text', { name: 'name' })
  name: string;

  @Column('bigint', { name: 'price_minor', transformer: minorUnits })
  priceMinor: number;

  @Column('integer', { name: 'stock', default: 0 })
  stock: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deletedAt: Date | null;
}
```

## 6. Indexes

- Start from the questions in the story, not from the columns. An index that no query uses only slows down writes.
- Index every foreign key, unless another index already starts with that column.
- Column order: first the columns compared with `=`, then the one for the range or sort order.
- A partial index (`WHERE cancelled_at IS NULL`) stays small when most queries want only part of the table.
- Search inside text needs `pg_trgm` or full-text search. A normal index does not help with `ILIKE '%word%'`.
- Test with the volume from the story. On ten rows PostgreSQL ignores every index, and everything is fast.

```sql
-- file: volume.sql
-- Only in a local database: 200,000 orders, then look at the plan.
INSERT INTO orders (customer_id, created_by, idempotency_key, currency, due_on, created_at)
SELECT c.id, u.id, gen_random_uuid(), 'GBP', current_date + (n % 60), now() - n * interval '1 minute'
FROM generate_series(1, 200000) n
CROSS JOIN (SELECT id FROM users LIMIT 1) u
JOIN (SELECT id, row_number() OVER () AS r, count(*) OVER () AS total FROM customers) c ON c.r = n % c.total + 1;
ANALYZE orders;

EXPLAIN (ANALYZE, BUFFERS)
SELECT id, number, due_on FROM orders WHERE due_on < current_date AND cancelled_at IS NULL AND deleted_at IS NULL ORDER BY due_on LIMIT 50;
```

Look for `Seq Scan` on a large table, and for `Rows Removed by Filter` far above the rows returned.

## 7. Prove the design

Before building screens, load the masked real records as seed data and run the whole story against them:

1. Every record goes in without changing its meaning.
2. Every step can be stored, and every question answered with one query.
3. Every rule is tested by trying to break it: the database **must** refuse.
4. Two people doing the same step at the same moment leave correct data.
5. The totals equal those on the source documents.

Keep these as e2e tests, as in section 9 of [BACKEND.md](../backend/BACKEND.md). Keep the seed script out of production.

## 8. Before you finish

- [ ] `DATA_STORY.md` exists, comes from real records, and was confirmed by someone who does the work
- [ ] Assumptions and open questions are written down, not hidden in the schema
- [ ] No real personal data in git, tests or prompts
- [ ] Every rule in the story is a constraint, or a note says why it cannot be
- [ ] Every "what goes wrong" has a tested answer
- [ ] Foreign keys, `ON DELETE`, `NOT NULL` and types were chosen on purpose
- [ ] Every question was run with realistic volume and its plan was read
- [ ] Every table has `deleted_at`, and unique rules ignore deleted rows
- [ ] The diagram matches the tables
